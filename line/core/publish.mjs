/**
 * デモ反映（実公開は無効のまま）。
 *
 * 1. 隔離した stage を作る: src/content/** と src/assets/works/** のコピー + 公開する LINE 投稿
 *    （Markdown は stage/content/works|journal/<slug>.md、画像は stage/assets/works/line/<slug>/）
 * 2. TRUNK_CONTENT_ROOT=stage で astro build（出力は demo-dist。リポジトリの dist/ と src/content には触れない）
 * 3. 出力 HTML を読んで、タイトルと版のしるし（画像名 or HTML コメント）を確認できたら「反映確認済み」
 * 4. 失敗したら前回の stage/dist を残し「失敗」。再実行できる
 * ビルドは同時に走らせない（ジョブを1本の列で順に処理）。
 * ジョブの結果（状態・反映済みの版・通知の送信予定）は1つのトランザクションで記録し、通知はコミット後に送る。
 * 許可の撤回: ビルド開始時の撤回の世代を覚え、入れ替えの直前に世代が変わっていたら作り直す。
 * 入れ替える出力に撤回済みの事例の URL・画像名が1つでも残っていたら入れ替えない（revocation.mjs）。
 */
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { audit, now, tx, kvSet } from '../db.mjs';
import { currentEpoch, DIST_EPOCH, revokedItems, findStructural, walkText } from './revocation.mjs';
import { journalMarkdown, workMarkdown } from './markdown.mjs';
import { hairstyleLabel, treatmentLabel } from '../site-data.mjs';
import { pairValid, sha256File, FOCUS } from './case-images.mjs';

/** 反映の直前に状況が変わった（許可の撤回など）。同じジョブを作り直してやり直す */
class Requeue extends Error {}

const require = createRequire(import.meta.url);

/** Windows でファイルが一瞬つかまれていても消せるように */
const rm = (p) => rmSync(p, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
const rel = (from, to) => {
  const r = path.relative(from, to).split(path.sep).join('/');
  return r.startsWith('.') ? r : `./${r}`;
};
const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export class Publisher {
  /**
   * @param {object} o
   * @param {import('node:sqlite').DatabaseSync} o.db
   * @param {import('./posts.mjs').Posts} o.posts
   * @param {import('../config.mjs').LineConfig} o.config
   */
  constructor({ db, posts, config, life = { dead: false } }) {
    this.db = db;
    this.posts = posts;
    this.config = config;
    this.life = life;
    this.chain = Promise.resolve();
    /** 列に載せたジョブID（同じジョブを二重に走らせない） */
    this.scheduled = new Set();
    /** テスト用: ビルドが終わって入れ替える前に呼ぶ（撤回がビルドの途中に起きた状況を作る） */
    this.hooks = {};
    /** @type {(job: any, result: any) => void} コミット後の処理（通知の送信・原本の削除） */
    this.onSettled = () => {};
    /** 模擬画面・テストの「反映失敗」スイッチ。true の間、stage に不正な Markdown を混ぜて本当にビルドを失敗させる */
    this.forceBuildFailure = false;
    /** @type {(job: any, result: {ok: boolean, url?: string, error?: string}) => Promise<void>} */
    this.onDone = async () => {};
    this.running = null;
    /**
     * 作業環境の安全（R4）: このプロセスが起動したビルドの子プロセス（ハンドル）。停止はこの記録した子だけを PID で行う。
     * @type {Set<import('node:child_process').ChildProcess>}
     */
    this.children = new Set();
    /** 停止中（新しいジョブを始めない。実行中のビルドは中断して、次の起動でやり直す） */
    this.closing = false;
  }

  /** いま動いているビルドの子プロセスの PID（試験・停止の確認用） */
  childPids() {
    return [...this.children].map((c) => c.pid).filter(Boolean);
  }

  /**
   * 停止: 新しいジョブを始めず、このプロセスが起動したビルドの子プロセスだけを止める（名前・パターンでは止めない）。
   * 中断したジョブは「待機中」に戻し、次の起動で最初からやり直す。
   */
  abort() {
    this.closing = true;
    for (const c of this.children) killChildTree(c);
  }

  /** 同じ投稿・同じ版・同じ種類のジョブが待機中/実行中なら、それを返す（二重押し対策） */
  #pending(type, postId, revision) {
    return this.db.prepare(`SELECT * FROM jobs WHERE type = ? AND post_id = ? AND IFNULL(revision, -1) = IFNULL(?, -1) AND status IN ('queued','running')`).get(type, postId, revision ?? null);
  }

  isPending(type, postId, revision) {
    return !!this.#pending(type, postId, revision);
  }

  /**
   * ジョブを記録して列に載せる。会話のトランザクションの中で呼んでもよい: 列の処理は非同期で始まり、
   * その時点でジョブの行が無い（取り消された）・待機中でなければ何もしない。
   * @param {'publish'|'takedown'} type
   */
  enqueue(type, postId, revision, by) {
    const dup = this.#pending(type, postId, revision);
    if (dup) return { job: dup, duplicate: true };
    const r = this.db.prepare('INSERT INTO jobs (type, post_id, revision, requested_by, status, created_at) VALUES (?,?,?,?,?,?)').run(type, postId, revision ?? null, by, 'queued', now());
    const job = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(r.lastInsertRowid);
    this.kick();
    return { job, duplicate: false };
  }

  /** 待機中で、まだ列に載せていないジョブを列に載せる */
  kick() {
    const rows = this.db.prepare(`SELECT id FROM jobs WHERE status = 'queued' ORDER BY id`).all();
    for (const { id } of rows) {
      if (this.scheduled.has(id)) continue;
      this.scheduled.add(id);
      this.chain = this.chain.then(() => this.#run(id)).catch((e) => console.error('[publish] job crashed', e));
    }
  }

  /**
   * 起動時: 前回の終了時に待機中・実行中だったジョブを列に戻す（作りかけの stage/dist は捨てる）。
   * ビルドは毎回ゼロから作り、版の控えは変わらないので、やり直しても結果は同じ。
   */
  recover() {
    rm(`${this.config.stageDir}.next`);
    rm(`${this.config.distDir}.next`);
    const rows = this.db.prepare(`SELECT * FROM jobs WHERE status IN ('queued','running') ORDER BY id`).all();
    for (const job of rows) {
      this.db.prepare(`UPDATE jobs SET status = 'queued', log = ? WHERE id = ?`).run(job.status === 'running' ? '再起動のため最初からやり直し' : job.log, job.id);
      audit(this.db, { action: 'job.recovered', postId: job.post_id, detail: { id: job.id, type: job.type, was: job.status } });
    }
    this.kick();
    return rows.length;
  }

  /** 掲載を依頼したスタッフが、いまも有効で掲載権限を持っているか（取り下げは安全側なので問わない） */
  #authProblem(job) {
    if (job.type !== 'publish') return null;
    const u = this.db.prepare('SELECT * FROM staff_users WHERE line_user_id = ?').get(job.requested_by);
    if (!u || u.status !== 'active' || !u.can_publish) return '掲載を依頼したスタッフの権限を確認できません（失効または権限の変更）。';
    return null;
  }

  /** テスト用: 列が空になるまで待つ */
  async idle() {
    let c;
    do {
      c = this.chain;
      await c;
    } while (c !== this.chain);
  }

  async #run(jobId) {
    const job = this.db.prepare('SELECT * FROM jobs WHERE id = ?').get(jobId);
    this.scheduled.delete(jobId);
    if (!job || job.status !== 'queued' || this.life.dead || this.closing) return; // 取り消された・処理済み・停止中
    const setJob = (status, log) =>
      this.db.prepare(`UPDATE jobs SET status = ?, log = ?, ${status === 'running' ? 'started_at' : 'finished_at'} = ? WHERE id = ?`).run(status, log ?? null, now(), job.id);
    setJob('running');
    this.running = job;
    const post = this.posts.get(job.post_id);
    let result;
    try {
      if (!post) throw new Error('投稿が見つかりません（削除済み）');
      const denied = this.#authProblem(job);
      if (denied) throw new Error(denied);
      const built = await this.#buildAndVerify(job, post);
      result = { ok: true, url: built.url };
      // 結果・状態・通知の予定を1つのトランザクションで
      tx(this.db, () => {
        setJob('done', built.log);
        const fresh = this.posts.get(post.id);
        if (job.type === 'publish') {
          this.posts.update(fresh, {
            live_revision: job.revision, verified_at: now(), last_error: null,
            status: fresh.revision > job.revision ? fresh.status : 'live',
          });
        } else {
          this.posts.update(fresh, { live_revision: null, status: 'withdrawn', last_error: null });
        }
        audit(this.db, { action: `${job.type}.verified`, postId: post.id, detail: { revision: job.revision } });
        this.onDone(job, result);
      });
    } catch (e) {
      if (this.closing && !this.life.dead) {
        // 停止のための中断: 失敗にせず待機中に戻す（次の起動でやり直す）
        this.db.prepare(`UPDATE jobs SET status = 'queued', log = ? WHERE id = ?`).run('停止のため中断（次の起動で最初からやり直し）', job.id);
        this.running = null;
        return;
      }
      if (e instanceof Requeue && (job.requeues ?? 0) < 3) {
        // 例: ビルド中に許可が撤回された → 反映せず、最新の状態で作り直す
        this.db.prepare(`UPDATE jobs SET status = 'queued', log = ?, requeues = requeues + 1 WHERE id = ?`).run(e.message, job.id);
        audit(this.db, { action: `${job.type}.requeued`, postId: job.post_id, detail: { reason: e.message } });
        this.running = null;
        this.kick();
        return;
      }
      const msg = String(e?.message ?? e).slice(0, 2000);
      result = { ok: false, error: msg };
      tx(this.db, () => {
        setJob('failed', msg);
        const fresh = this.posts.get(job.post_id);
        if (fresh) this.posts.update(fresh, { status: 'failed', last_error: msg.slice(0, 300) });
        audit(this.db, { action: `${job.type}.failed`, postId: job.post_id, detail: { revision: job.revision, error: msg.slice(0, 300) } });
        if (fresh) this.onDone(job, result);
      });
    } finally {
      this.running = null;
    }
    try {
      await this.onSettled(job, result);
    } catch (e) {
      console.error('[publish] after-commit failed', e);
    }
  }

  /** 公開対象の一覧（このジョブの結果として stage に載せるもの） */
  #entries(job) {
    const live = this.posts.live().filter((p) => p.id !== job.post_id).map((p) => ({ post: p, revision: p.live_revision }));
    if (job.type === 'publish') live.push({ post: this.posts.get(job.post_id), revision: job.revision });
    return live
      .map((e) => ({ ...e, snap: this.posts.snapshot(e.post.id, e.revision) }))
      .filter((e) => e.snap && !this.#withdrawn(e.post));
  }

  #withdrawn(post) {
    if (post.kind !== 'case') return false;
    const c = this.posts.consent(post.id);
    return !c || c.withdrawn_at != null || c.scope === 'unconfirmed';
  }

  async #buildAndVerify(job, post) {
    const { config } = this;
    // ビルドを始める前の撤回の世代（入れ替えの直前に比べる）
    const epoch0 = currentEpoch(this.db);
    const next = `${config.stageDir}.next`;
    const distNext = `${config.distDir}.next`;
    rm(next);
    rm(distNext);
    try {
      // 1) stage（既存の公開データのコピー）
      mkdirSync(path.join(next, 'content'), { recursive: true });
      mkdirSync(path.join(next, 'assets'), { recursive: true });
      copyDir(path.join(config.root, 'src/content/works'), path.join(next, 'content/works'));
      copyDir(path.join(config.root, 'src/content/journal'), path.join(next, 'content/journal'));
      copyDir(path.join(config.root, 'src/assets/works'), path.join(next, 'assets/works'));

      // 2) LINE 投稿（事例を先に書き、コラムの関連事例は実在するものだけ残す）
      this.copied = new Map(); // stage に置いた画像名 → SHA-256（反映の確認に使う）
      const entries = this.#entries(job);
      const workSlugs = new Set(readdirSync(path.join(next, 'content/works')).map((f) => f.replace(/\.md$/, '')));
      for (const e of entries.filter((x) => x.post.kind === 'case')) {
        this.#writeCase(next, e);
        workSlugs.add(e.post.slug);
      }
      for (const e of entries.filter((x) => x.post.kind === 'column')) {
        const md = journalMarkdown({ post: e.post, snap: e.snap, revision: e.revision, isDemo: config.markDemo, liveSlugs: workSlugs });
        writeFileSync(path.join(next, 'content/journal', `${e.post.slug}.md`), md);
      }
      if (this.forceBuildFailure) {
        // 反映失敗の検証用: スキーマに合わない Markdown を混ぜて、実際のビルドを失敗させる
        writeFileSync(path.join(next, 'content/works', 'zz-forced-failure.md'), '---\ntitle: 反映失敗の検証\nkind: unknown\n---\n');
      }

      // 3) ビルド
      const log = await this.#astroBuild(next, distNext);

      // 4) 出力の確認（成功通知はこの確認のあと）
      const url = this.#verify(job, post, distNext);

      await this.hooks.beforeSwap?.(job);
      // 5) 入れ替えの直前に、権限と許可の撤回をもう一度確かめる（ここから入れ替えまで await を挟まない）
      const denied = this.#authProblem(job);
      if (denied) throw new Error(denied);
      const epoch = currentEpoch(this.db);
      if (epoch !== epoch0) throw new Requeue(`ビルド中に許可の撤回がありました（世代 ${epoch0}→${epoch}）`);
      const withdrawn = entries.filter((x) => x.post.kind === 'case' && this.#withdrawn(this.posts.get(x.post.id)));
      if (withdrawn.length) throw new Requeue(`ビルド中に許可が撤回されました（${withdrawn.map((x) => x.post.id).join(', ')}）`);
      // 出力のどこにも撤回済みの事例（URL・画像名）が無いこと（一覧・関連・sitemap・JSON など）
      const items = revokedItems(this.db);
      if (items.length) {
        for (const f of walkText(distNext)) {
          const hit = findStructural(readFileSync(f, 'utf8'), items);
          if (hit) throw new Error(`撤回済みの事例が出力に残っています（${path.relative(distNext, f)}: ${hit}）`);
        }
        for (const it of items) {
          if (existsSync(path.join(distNext, '_astro')) && readdirSync(path.join(distNext, '_astro')).some((f) => f.toLowerCase().startsWith(it.structural[1].slice(8)))) {
            throw new Error(`撤回済みの事例の画像が出力に残っています（${it.postId}）`);
          }
        }
      }
      // 入れ替え（前回の成功版は確認できるまで残しておく）
      swap(next, config.stageDir);
      swap(distNext, config.distDir);
      kvSet(this.db, DIST_EPOCH, epoch); // この出力は世代 epoch までの撤回を反映している
      return { url, log: log.slice(-1500) };
    } catch (e) {
      rm(next);
      rm(distNext);
      throw e;
    }
  }

  /**
   * 版に固定した公開用ファイル（存在とハッシュを確かめる）。いまの images 表ではなく、確認画面の版の控えだけを見る。
   * @returns {{ after: {id: string, path: string}[], before: {id: string, path: string} | null }}
   */
  filesFor(snap) {
    const data = snap.data;
    const pinned = (id) => {
      const p = data.pins?.[id];
      if (!p || !existsSync(p.path)) throw new Error(`版${snap.revision}に固定した画像がありません（${id}）`);
      if (sha256File(p.path) !== p.sha256) throw new Error(`版${snap.revision}に固定した画像が変わっています（${id}）`);
      return { id, path: p.path };
    };
    const after = (data.afterOrder ?? []).map(pinned);
    if (!after.length) throw new Error('仕上がりの写真がありません');
    return { after, before: pairValid(data) ? pinned(data.pair.beforeId) : null };
  }

  #writeCase(stage, { post, revision, snap }) {
    const data = snap.data;
    const exposure = data.consent?.scope;
    const files = this.filesFor(snap);
    const dir = path.join(stage, 'assets/works/line', post.slug);
    mkdirSync(dir, { recursive: true });
    const prefix = `${post.id.toLowerCase()}-r${revision}`;
    const hiddenNote = exposure === 'face-hidden' ? '（顔は隠しています）' : exposure === 'back-only' ? '（後ろ姿）' : '';
    const after = files.after.map((f, n) => {
      const name = `${prefix}-a${n + 1}.jpg`;
      copyFileSync(f.path, path.join(dir, name));
      this.copied.set(name.replace(/\.jpg$/, ''), data.pins[f.id].sha256);
      const focus = data.focus?.[f.id] ? FOCUS[data.focus[f.id]] : undefined;
      return { rel: `../../assets/works/line/${post.slug}/${name}`, alt: `${hairstyleLabel(data.hairstyle)}、${data.treatments.map(treatmentLabel).join('＋')}の仕上がり${n ? `（${n + 1}枚目）` : ''}${hiddenNote}`, focus, source: data.pins[f.id].source };
    });
    let before;
    if (files.before) {
      const name = `${prefix}-b1.jpg`;
      copyFileSync(files.before.path, path.join(dir, name));
      this.copied.set(name.replace(/\.jpg$/, ''), data.pins[files.before.id].sha256);
      before = { rel: `../../assets/works/line/${post.slug}/${name}`, alt: `同じ方の施術前${hiddenNote}`, source: data.pins[files.before.id].source };
    }
    const md = workMarkdown({ post, snap, revision, images: { after, before }, isDemo: this.config.markDemo });
    writeFileSync(path.join(stage, 'content/works', `${post.slug}.md`), md);
  }

  #astroBuild(stage, outDir) {
    const { config } = this;
    const pkg = require(path.join(config.root, 'node_modules/astro/package.json'));
    const bin = path.join(config.root, 'node_modules/astro', pkg.bin.astro);
    // 専用の root（.private/stage-root）でビルドし、リポジトリの .astro/ を書き換えない
    const stageRoot = path.join(config.dataDir, 'stage-root');
    mkdirSync(stageRoot, { recursive: true });
    writeFileSync(path.join(stageRoot, 'tsconfig.json'), JSON.stringify({ extends: rel(stageRoot, path.join(config.root, 'tsconfig.json')) }, null, 2));
    // コンテンツのデータストアは毎回作り直す（stage の場所が変わっても古い画像パスを引きずらない。画像キャッシュは残す）
    rm(path.join(config.astroCacheDir, 'data-store.json'));
    let args = [bin, 'build', '--root', stageRoot, '--config', rel(stageRoot, path.join(config.root, 'line/astro.stage.config.mjs')), '--outDir', outDir];
    // 試験用: ビルドの代わりに別の Node のコマンドを走らせる（停止時の後片付けの試験）
    if (this.hooks.buildArgs) args = this.hooks.buildArgs(args);
    return new Promise((resolve, reject) => {
      if (this.closing) return reject(new Error('停止中のためビルドしません'));
      const child = spawn(process.execPath, args, {
        cwd: config.root,
        env: {
          ...process.env,
          TRUNK_CONTENT_ROOT: rel(stageRoot, stage),
          TRUNK_STAGE_CACHE_DIR: config.astroCacheDir + path.sep,
          ASTRO_TELEMETRY_DISABLED: '1',
          NODE_OPTIONS: '',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        // POSIX では自分のプロセスグループにして、停止のときにそのグループ（このビルドとその子）だけを止める
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
      this.children.add(child);
      this.hooks.onSpawn?.(child.pid);
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      // 時間切れ（10分）: この子プロセス（と、その子）だけを PID で止める
      const timer = setTimeout(() => { if (this.children.has(child)) killChildTree(child); }, 10 * 60 * 1000);
      child.on('error', (e) => { clearTimeout(timer); this.children.delete(child); reject(e); });
      child.on('close', (code) => {
        clearTimeout(timer);
        this.children.delete(child);
        if (code === 0) resolve(out);
        else reject(new Error(`astro build が失敗しました（終了コード ${code}）\n${out.replace(/\x1b\[[0-9;]*m/g, '').slice(-1200)}`));
      });
    });
  }

  /**
   * 表紙がこの版の写真か。出力の画像名（<投稿ID>-r<版>-a1）で確かめる。
   * まったく同じ内容の画像を複数の投稿で使うと、ビルドが1つにまとめて先の名前を使うことがあるため、
   * そのときは「同じ SHA-256 の画像」が載っていれば、この版の写真が表示されているとみなす。
   */
  #coverShown(html, name) {
    if (html.includes(`/_astro/${name}.`)) return true;
    const want = this.copied.get(name);
    if (!want) return false;
    const shown = [...html.matchAll(/\/_astro\/(p[0-9a-f]{10}-r\d+-[ab]\d+)\./g)].map((m) => m[1]);
    return shown.some((n) => this.copied.get(n) === want);
  }

  /** 出力 HTML の確認。publish はタイトルと版、takedown はページと一覧・関連からの消失 */
  #verify(job, post, dist) {
    const section = post.kind === 'case' ? 'works' : 'journal';
    const file = path.join(dist, section, post.slug, 'index.html');
    const url = `${this.config.demoBase}/${section}/${post.slug}`;
    if (job.type === 'publish') {
      if (!existsSync(file)) throw new Error(`反映を確認できません: ${section}/${post.slug} が生成されていません`);
      const html = readFileSync(file, 'utf8');
      const snap = this.posts.snapshot(post.id, job.revision);
      const checks = [
        [`<h1`, 'h1'],
        [escHtml(snap.draft.title), 'タイトル'],
        ...(post.kind === 'case'
          ? [[escHtml(snap.draft.lead), '要約'], [escHtml(snap.draft.judgment), '担当の判断'], ...(snap.draft.request ? [[escHtml(snap.draft.request), 'ご希望']] : []), ...(snap.draft.care ? [[escHtml(snap.draft.care), 'お手入れ']] : [])]
          : [[`trunk-line post=${post.id} rev=${job.revision} `, `版${job.revision}のしるし`], [escHtml(snap.draft.answer.slice(0, 20)), '冒頭の答え']]),
      ];
      for (const [needle, label] of checks) if (!html.includes(needle)) throw new Error(`反映を確認できません（${label}が見つかりません）`);
      if (post.kind === 'case' && !this.#coverShown(html, `${post.id.toLowerCase()}-r${job.revision}-a1`)) {
        throw new Error(`反映を確認できません（版${job.revision}の写真が見つかりません）`);
      }
      return url;
    }
    // takedown: ページが無いこと、他のページ（一覧・関連・サムネイル）から消えていること
    // ただし手書き記事を LINE で改善していた場合は、元の手書き記事に戻ることを確認する
    if (existsSync(file)) {
      const html = readFileSync(file, 'utf8');
      if (html.includes(`trunk-line post=${post.id} `)) throw new Error('取り下げを確認できません（ページが残っています）');
    }
    const needles = [`/_astro/${post.id.toLowerCase()}-`];
    if (post.kind === 'case') needles.push(`href="/${section}/${post.slug}"`);
    for (const f of walkHtml(dist)) {
      const html = readFileSync(f, 'utf8');
      for (const n of needles) if (html.includes(n)) throw new Error(`取り下げを確認できません（${path.relative(dist, f)} に残っています）`);
    }
    return url;
  }
}

function* walkHtml(dir) {
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* walkHtml(p);
    else if (name.endsWith('.html')) yield p;
  }
}

/**
 * ディレクトリの再帰コピー。fs.cpSync は Node 22 + Windows + 非ASCIIのパス（このリポジトリは「お客さん」配下）で
 * プロセスごと落ちるため使わない。
 */
function copyDir(from, to) {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    const a = path.join(from, name);
    const b = path.join(to, name);
    if (statSync(a).isDirectory()) copyDir(a, b);
    else copyFileSync(a, b);
  }
}

/** next → cur に入れ替え（cur は .prev に退避してから消す） */
function swap(next, cur) {
  const prev = `${cur}.prev`;
  rm(prev);
  if (existsSync(cur)) renameSync(cur, prev);
  renameSync(next, cur);
  rm(prev);
}

/**
 * このプロセスが spawn した子（ハンドルを持っているもの）だけを、その PID で止める。
 * Windows では子の子（ビルドが起動したもの）も含めて taskkill /PID <pid> /T /F（PID 指定。イメージ名では止めない）。
 * POSIX では spawn 時に作ったこの子のプロセスグループ（-pid）だけに送る。
 * @param {import('node:child_process').ChildProcess} child
 */
export function killChildTree(child) {
  if (!child?.pid) return;
  const exited = child.exitCode !== null || child.signalCode !== null;
  if (process.platform === 'win32') {
    if (exited) return; // 終わった PID は別のプロセスに再利用されうるので触らない
    spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10_000 });
  } else {
    // spawn 時に detached で作った、このビルドのプロセスグループだけ。親が先に終わっても、出力の管を持つ子孫が残っていれば
    // グループは残っている（呼び出し側は 'close' 前の子だけを渡す）ので、グループごと止める
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      if (!exited) {
        try {
          child.kill('SIGKILL');
        } catch { /* 既に終わっている */ }
      }
    }
  }
}
