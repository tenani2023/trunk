/**
 * 会話エンジン（Webhook と模擬画面で共通の1本）。
 *
 * - 1対1・1回1問。選択肢（クイックリプライ）中心で、どの質問でも「戻る／あとで／中止」を出す
 * - 質問ごとに seq を進め、postback に q=seq を載せる。古いボタン・二重押しは seq の不一致で無害に断る
 * - 確認画面のボタンは投稿ID＋版（p, r）を持ち、最新の版でなければ断る
 * - 投稿は楽観ロック（posts.version）。別端末の同時更新は ConflictError で検出して最新から続ける
 * - 「あとで」は途中の質問位置を投稿に保存し、「下書き・修正」から再開できる
 *
 * 1つのイベントの処理は3段（R3-F1: 中断時の二重適用をなくす）:
 *   prepare（非同期・DB を書かない）: 画像の取得・検査・派生画像づくりなど、外部の処理。何度やり直しても同じ結果
 *   apply  （同期・1つのトランザクションの中）: 入力の反映・会話の状態・送信予定・後続処理の記録
 *   task   （コミット後・非同期）: AI の下書きなど。結果は別のトランザクションで反映（runTask）
 * 質問の処理（ask / pick / text / image）はすべて同期関数。await を挟まないので、トランザクションの途中に
 * 別の処理（ほかの人のイベント・反映ジョブ・HTTP の受付）が割り込まない。
 */
import { decodeData, encodeData, text as textMsg } from './msg.mjs';
import { ConflictError, STATUS } from './posts.mjs';
import { audit, now, tx } from '../db.mjs';
import { staffShort } from '../site-data.mjs';
import { caseSteps, caseTasks } from './flows/case.mjs';
import { columnSteps, columnTasks } from './flows/column.mjs';
import { manageSteps, manageTasks, handleCommand, notifyPublished, afterPublished } from './flows/manage.mjs';
import { memoSteps } from './flows/memo.mjs';

export const MENU = [
  { v: 'case', label: '事例を投稿' },
  { v: 'column', label: 'コラムを書く' },
  { v: 'memo', label: '相談メモ' },
  { v: 'drafts', label: '下書き・修正' },
  { v: 'manage', label: '公開済みを管理' },
];

const NAV_LABEL = { back: '戻る', later: 'あとで', cancel: '中止' };
const NAV_TEXT = { 戻る: 'back', あとで: 'later', 中止: 'cancel' };

/** @type {Record<string, any>} */
const STEPS = { ...caseSteps, ...columnSteps, ...manageSteps, ...memoSteps };
/** @type {Record<string, {compute: Function, apply: Function}>} */
const TASKS = { ...caseTasks, ...columnTasks, ...manageTasks };

export class Engine {
  /**
   * @param {object} o
   * @param {import('node:sqlite').DatabaseSync} o.db
   * @param {import('../line-client.mjs').LineClient} o.client
   * @param {import('../outbox.mjs').Outbox} o.outbox
   * @param {import('./posts.mjs').Posts} o.posts
   * @param {import('./images.mjs').ImageStore} o.images
   * @param {import('./ai.mjs').MockAiWriter} o.ai
   * @param {import('./publish.mjs').Publisher} o.publisher
   * @param {import('./topics.mjs').TopicPlanner} o.topics
   * @param {import('./content/index.mjs').ContentServices} o.content
   * @param {import('../config.mjs').LineConfig} o.config
   * @param {(id: string, variant?: string, file?: string, o?: {focus?: string}) => string} o.mediaUrl
   * @param {(postId: string, rev: number) => string} o.previewUrl
   * @param {(userId: string) => {ok: boolean, staff?: any}} o.staffFor
   */
  constructor(o) {
    Object.assign(this, o);
    // 反映ジョブの結果: 状態の更新と同じトランザクションで通知を記録し、コミット後に送る
    this.publisher.onDone = (job, result) => notifyPublished(this, job, result);
    this.publisher.onSettled = (job, result) => afterPublished(this, job, result);
    this.outbox.runTask = (task) => this.runTask(task);
  }

  getSession(userId) {
    const r = this.db.prepare('SELECT * FROM sessions WHERE line_user_id = ?').get(userId);
    return r
      ? { userId, flow: r.flow, step: r.step, postId: r.post_id, ctx: JSON.parse(r.ctx), seq: r.seq, lastTs: r.last_ts ?? 0, stepTs: r.step_ts ?? 0 }
      : { userId, flow: null, step: null, postId: null, ctx: {}, seq: 0, lastTs: 0, stepTs: 0 };
  }
  saveSession(s) {
    this.db.prepare(
      `INSERT INTO sessions (line_user_id, flow, step, post_id, ctx, seq, last_ts, step_ts, updated_at) VALUES (?,?,?,?,?,?,?,?,?)
       ON CONFLICT(line_user_id) DO UPDATE SET flow=excluded.flow, step=excluded.step, post_id=excluded.post_id, ctx=excluded.ctx, seq=excluded.seq,
         last_ts=excluded.last_ts, step_ts=excluded.step_ts, updated_at=excluded.updated_at`,
    ).run(s.userId, s.flow, s.step, s.postId, JSON.stringify(s.ctx), s.seq, s.lastTs ?? 0, s.stepTs ?? 0, now());
  }

  /** いま写真を受け付ける段階か（写真の質問中で、許可の記録が条件を満たす）。Webhook が本体を取得するか決めるのに使う */
  acceptsImage(userId) {
    const s = this.getSession(userId);
    return !!(STEPS[s.step]?.image && s.postId && this.posts.consentOk(s.postId));
  }

  /**
   * 1段目: 外部の処理（DB は読むだけ）。画像の取得と検査・派生画像、「顔を隠す」加工など。
   * 結果のファイル名はイベントIDから決まるので、落ちてやり直しても同じ画像IDになる。
   * @param {any} ev
   * @param {any} staff
   * @param {() => Promise<{buf: Buffer}>} [fetch]
   */
  async prepare(ev, staff, fetch) {
    const s = this.getSession(staff.userId);
    const step = STEPS[s.step];
    const post = s.postId ? this.posts.get(s.postId) : null;
    const ctx = { e: this, staff, session: s, post, eventId: ev.webhookEventId };
    if (ev.type === 'message' && ev.message?.type === 'image') {
      const late = (ev.timestamp ?? 0) < (s.stepTs ?? 0);
      if (late || !step?.image || !post || !this.posts.consentOk(post.id)) return {};
      let content;
      try {
        content = ev._content ? await ev._content : await fetch();
      } catch {
        return { fetchFailed: true };
      }
      return { image: step.prepareImage ? await step.prepareImage(ctx, content) : { content } };
    }
    if (ev.type === 'postback') {
      const d = decodeData(ev.postback?.data);
      if (d.a === 'ans' && Number(d.q) === s.seq && step?.preparePick) return { pick: await step.preparePick(ctx, d.v) };
    }
    return {};
  }

  /**
   * 2段目（同期・呼び出し側のトランザクションの中）: 入力を反映し、会話の状態を保存する。
   * 返信は t.out、後続処理は t.tasks、コミット後の処理は t.after に集める（ここでは送らない）。
   * @returns {Turn}
   */
  apply(ev, staff, prepared = {}) {
    const t = new Turn(this, staff, ev, this.getSession(staff.userId));
    const ts = ev.timestamp ?? 0;
    // いまの質問を出したイベントより前に送られたもの = 前の段階への返事が遅れて届いた
    const late = ts < (t.session.stepTs ?? 0);
    ev._late = late;
    t.prepared = prepared;
    t.appliedTo = { postId: t.session.postId, step: t.session.step, seq: t.session.seq };
    try {
      // 同時更新の衝突なら、この手の途中までの書き込みを戻してから最新の状態で出し直す
      tx(this.db, () => sync(this.#dispatch(t, ev, late)));
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      const fresh = this.getSession(staff.userId);
      t.session = fresh;
      t.out = [];
      t.tasks = [];
      t.after = [];
      t._post = null;
      t.say(textMsg('別の端末で同じ投稿が更新されました。最新の内容で続けます。'));
      if (t.session.step && STEPS[t.session.step]) sync(t.refresh());
    }
    t.session.lastTs = Math.max(t.session.lastTs ?? 0, ts);
    this.saveSession(t.session);
    return t;
  }

  /**
   * 3段目: 後続処理（コミット後）。外部の処理（AI）を行い、結果を1つのトランザクションで反映して送信予定に足す。
   * その間に会話が先に進んでいたら（質問番号が違う）結果は使わない。何度呼んでも1回だけ反映される。
   */
  async runTask(task) {
    const p = JSON.parse(task.payload);
    const def = TASKS[p.type];
    let result;
    let error;
    try {
      result = def ? await def.compute(this, p) : undefined;
    } catch (e) {
      error = e;
    }
    tx(this.db, () => {
      const cur = this.db.prepare('SELECT status FROM tasks WHERE id = ?').get(task.id);
      if (cur?.status !== 'pending') return;
      const auth = this.staffFor(task.user_id);
      const session = this.getSession(task.user_id);
      const relevant = def && auth.ok && session.seq === p.seq && session.step === p.step;
      let out = [];
      if (relevant) {
        const t = new Turn(this, auth.staff, { timestamp: 0, replyToken: null }, session);
        try {
          tx(this.db, () => sync(def.apply(t, p, result, error)));
        } catch (e) {
          if (!(e instanceof ConflictError)) throw e;
          t.out = [textMsg('別の端末で同じ投稿が更新されました。「下書き・修正」から最新の内容を確認してください。')];
        }
        this.saveSession(t.session);
        out = t.out;
        // 作り直しなど、結果の反映から続く後続処理（同じ送信を保持したまま）
        for (const next of t.tasks) this.outbox.addTask(task.user_id, task.outbound_id, next);
      }
      // 使われなかった下書きの生成の確保（生成数の上限。R4-C）は戻す
      if (!relevant && p.reservation != null) this.content?.limiter.release(p.reservation);
      this.db.prepare('UPDATE tasks SET status = ?, finished_at = ? WHERE id = ?').run(relevant ? 'done' : 'dropped', now(), task.id);
      this.outbox.release(task.outbound_id, out);
    });
  }

  #dispatch(t, ev, late) {
    if (ev.type === 'follow') {
      t.say(menuMessage(`${staffShort(t.staff.staffId)}さん、スタッフ投稿へようこそ。下のメニューから始めてください。`));
      return;
    }
    if (ev.type === 'postback') return this.#postback(t, decodeData(ev.postback?.data));
    if (ev.type !== 'message') return;
    const m = ev.message;
    if (m.type === 'image') {
      const step = STEPS[t.session.step];
      if (late && step?.image) {
        // 例: 仕上がりの写真が、施術前の段階に入ったあとで届いた → 施術前として保存しない
        t.say(textMsg('前の段階で送られた写真が遅れて届いたため、受け付けていません。必要なら、いまの段階でもう一度送ってください。'));
        audit(this.db, { actor: t.userId, staffId: t.staff.staffId, action: 'image.rejected.late', detail: { step: t.session.step } });
        return t.ask();
      }
      if (!step?.image || !t.session.postId || !this.posts.consentOk(t.session.postId)) {
        t.say(textMsg('今は写真を受け付けていません。写真は、事例の投稿で許可を確認したあとに送ってください。'));
        audit(this.db, { actor: t.userId, staffId: t.staff.staffId, action: 'image.rejected.step', detail: { step: t.session.step, late } });
        return;
      }
      if (t.prepared.fetchFailed || !t.prepared.image) {
        t.say(textMsg('写真を受け取れませんでした。もう一度送ってください。'));
        return t.ask();
      }
      return step.image(t, t.prepared.image);
    }
    if (m.type !== 'text') {
      t.say(textMsg('文字か写真で送ってください。'));
      return;
    }
    const s = String(m.text ?? '').trim();
    const menu = MENU.find((x) => x.label === s);
    if (menu) return this.startFlow(t, menu.v);
    if (NAV_TEXT[s] && t.session.step) return this.#nav(t, NAV_TEXT[s]);
    const step = STEPS[t.session.step];
    if (late && (step?.text || step?.pick)) {
      t.say(textMsg('前の質問への返事が遅れて届いたため、反映していません。いまの質問にお答えください。'));
      audit(this.db, { actor: t.userId, staffId: t.staff.staffId, action: 'text.rejected.late', detail: { step: t.session.step } });
      return t.ask();
    }
    if (step?.text) return step.text(t, s);
    // 確認画面での文字コマンド（「掲載」「短く」など）。このユーザーに最後に見せた版が対象（ボタンと同じ版の確認）
    const cmd = { 掲載: 'publish', 掲載する: 'publish', 短く: 'short', 説明を補う: 'supplement', この段落を直す: 'para', タイトル変更: 'title', プレビュー: 'preview', 保存: 'save', 一部修正: 'edit' }[s];
    const shown = t.session.ctx.shown;
    if (cmd && ['c.confirm', 'j.confirm'].includes(t.session.step) && shown?.postId) {
      return handleCommand(t, this.posts.get(shown.postId), shown.revision, cmd);
    }
    if (step) {
      t.say(textMsg('下のボタンから選んでください。'));
      return t.ask();
    }
    t.say(menuMessage('下のメニューから選んでください。'));
  }

  #postback(t, d) {
    switch (d.a) {
      case 'menu':
        return this.startFlow(t, d.v);
      case 'nav':
        if (Number(d.q) !== t.session.seq) return this.#stale(t);
        return this.#nav(t, d.v);
      case 'ans': {
        if (Number(d.q) !== t.session.seq || !STEPS[t.session.step]?.pick) return this.#stale(t);
        return STEPS[t.session.step].pick(t, d.v, t.prepared.pick);
      }
      case 'cmd': {
        const post = this.posts.get(d.p);
        if (!post) return t.say(textMsg('この投稿は見つかりませんでした。'));
        return handleCommand(t, post, Number(d.r), d.v);
      }
      case 'retry':
      case 'colfrom':
        return handleCommand(t, this.posts.get(d.p), Number(d.r), d.a === 'retry' ? 'retry' : 'colfrom');
      default:
        t.say(textMsg('このボタンは使えません。'));
    }
  }

  #stale(t) {
    audit(this.db, { actor: t.userId, staffId: t.staff.staffId, action: 'postback.stale' });
    if (!t.session.step) {
      t.say(menuMessage('このボタンは前の質問のものです。メニューから選び直してください。'));
      return;
    }
    t.say(textMsg('このボタンは前の質問のものです。いまの質問にお答えください。'));
    return t.ask();
  }

  #nav(t, v) {
    const s = t.session;
    if (v === 'back') {
      const prev = s.ctx.history?.pop();
      if (!prev) {
        t.say(textMsg('最初の質問です。'));
        return t.ask();
      }
      s.step = prev;
      return t.refresh();
    }
    if (v === 'later') {
      if (t.post) {
        t.save({ resume: { flow: s.flow, step: s.step, ctx: s.ctx } });
        t.end();
        t.say(menuMessage('ここまでの入力を保存しました。「下書き・修正」からいつでも続きができます。'));
      } else {
        t.end();
        t.say(menuMessage('またいつでもどうぞ。'));
      }
      return;
    }
    if (v === 'cancel') return t.goto('x.cancel');
  }

  /** メニューから流れを始める。入力途中なら自動で「あとで」扱いにして保存 */
  startFlow(t, flow) {
    const s = t.session;
    if (s.flow && s.postId && s.step && !s.step.startsWith('x.')) {
      const p = this.posts.get(s.postId);
      if (p && !['live', 'withdrawn'].includes(p.status)) {
        t.save({ resume: { flow: s.flow, step: s.step, ctx: s.ctx } });
        t.say(textMsg('入力中の内容は下書きに保存しました。'));
      }
    }
    t.end();
    if (flow === 'case') {
      // 担当（ページに載る名前）は送った本人を初期値にする。最後の確認で変えられる
      const post = this.posts.create({ kind: 'case', staff: t.staff, data: { treatments: [], staffId: t.staff.staffId, answers: {} } });
      t.begin('case', post.id);
      return t.goto('c.treat', { history: false });
    }
    if (flow === 'column') {
      t.begin('column', null);
      return t.goto('j.entry', { history: false });
    }
    if (flow === 'memo') {
      t.begin('memo', null);
      return t.goto('n.topic', { history: false });
    }
    if (flow === 'drafts') {
      t.begin('drafts', null);
      return t.goto('d.list', { history: false });
    }
    if (flow === 'manage') {
      t.begin('manage', null);
      return t.goto('m.list', { history: false });
    }
    t.say(menuMessage('下のメニューから選んでください。'));
  }

  /** 下書きの続きから */
  resume(t, post) {
    const r = post.resume;
    t.end();
    t.begin(r.flow, post.id);
    t.session.ctx = r.ctx ?? {};
    t.session.step = r.step;
    this.posts.update(post, { resume: null });
    t._post = null;
    t.say(textMsg('続きから始めます。'));
    return t.refresh();
  }
}

/** 質問の処理は同期でなければならない（トランザクションの途中に await を挟まない） */
function sync(r) {
  if (r && typeof r.then === 'function') throw new Error('step handlers must be synchronous (use prepare / task for async work)');
  return r;
}

/** 1つのイベントの処理中の状態 */
export class Turn {
  constructor(engine, staff, ev, session) {
    this.e = engine;
    this.staff = staff;
    this.userId = staff.userId;
    this.ev = ev;
    this.session = session;
    /** @type {any[]} */
    this.out = [];
    /** @type {any[]} コミット後に行う後続処理（AI など） */
    this.tasks = [];
    /** @type {Function[]} コミット後に行うローカルの処理（反映ジョブの開始・配信中の出力の掃除など） */
    this.after = [];
    this.prepared = {};
    this._post = null;
  }
  /** 後続処理を予約する。結果を使うのは、会話がこの質問（step と seq）のままのときだけ */
  task(type, payload = {}) {
    this.tasks.push({ type, step: this.session.step, seq: this.session.seq, userId: this.userId, ...payload });
  }
  afterCommit(fn) {
    this.after.push(fn);
  }
  get post() {
    if (!this._post && this.session.postId) this._post = this.e.posts.get(this.session.postId);
    return this._post;
  }
  get data() {
    return this.post.data;
  }
  say(...m) {
    this.out.push(...m);
  }
  /** 投稿の data を保存（楽観ロック） */
  saveData() {
    this.e.posts.update(this.post, { data: this.post.data });
  }
  save(patch) {
    this.e.posts.update(this.post, patch);
  }
  begin(flow, postId) {
    Object.assign(this.session, { flow, postId, step: null, ctx: { history: [] } });
    this._post = null;
  }
  end() {
    Object.assign(this.session, { flow: null, step: null, postId: null, ctx: {} });
    this._post = null;
  }
  /** 次の質問へ（seq を進める） */
  goto(step, { history = true } = {}) {
    const s = this.session;
    if (history && s.step && s.step !== step && !STEPS[s.step]?.noHistory) (s.ctx.history ??= []).push(s.step);
    s.step = step;
    s.seq += 1;
    s.stepTs = Math.max(s.stepTs ?? 0, this.ev.timestamp ?? 0);
    return STEPS[step].ask(this);
  }
  /** 同じ質問を最新の状態で出し直す（seq を進め、前のボタンを無効にする） */
  refresh() {
    this.session.seq += 1;
    this.session.stepTs = Math.max(this.session.stepTs ?? 0, this.ev.timestamp ?? 0);
    return STEPS[this.session.step].ask(this);
  }
  /** いまの質問を（seq を変えずに）出し直す */
  ask() {
    return STEPS[this.session.step]?.ask(this);
  }
  /** postback（a=ans）用の選択肢 */
  choice(label, v, display) {
    return { label, data: encodeData({ a: 'ans', q: this.session.seq, v }), display };
  }
  nav(...keys) {
    return (keys.length ? keys : ['back', 'later', 'cancel']).map((k) => ({ label: NAV_LABEL[k], data: encodeData({ a: 'nav', q: this.session.seq, v: k }) }));
  }
  /** 質問を送る（選択肢 + 戻る/あとで/中止） */
  q(text, choices = [], nav) {
    this.say(textMsg(text, [...choices, ...(nav === false ? [] : this.nav(...(nav ?? [])))]));
  }
}

export function menuMessage(text) {
  return textMsg(text, MENU.map((m) => ({ label: m.label, data: encodeData({ a: 'menu', v: m.v }) })));
}

/** 中止の確認（全フロー共通） */
STEPS['x.cancel'] = {
  noHistory: true,
  ask(t) {
    t.q('入力を中止しますか？', [t.choice('中止して破棄する', 'discard'), t.choice('続ける', 'continue')], false);
  },
  pick(t, v) {
    if (v === 'continue') {
      t.session.step = t.session.ctx.history?.pop() ?? t.session.step;
      return t.refresh();
    }
    const post = t.post;
    if (post && post.live_revision == null && post.status !== 'queued') {
      const id = post.id;
      t.afterCommit(() => t.e.images.purge(id)); // ファイルの削除はコミット後（取り消されたら消さない）
      t.e.db.prepare('DELETE FROM posts WHERE id = ?').run(post.id);
      audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'post.discard', postId: post.id });
    }
    // 公開中・掲載待ちの投稿は消さない（修正の途中で中止しても公開中の版はそのまま）
    t.end();
    t.say(menuMessage('中止しました。'));
  },
};

export { STEPS, STATUS };
