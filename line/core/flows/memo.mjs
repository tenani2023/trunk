/**
 * 相談メモ（R4-C）。お客様に聞かれたこと・相談されたことを、話題（チップ）＋短い文ですばやく記録する。
 * メニュー「相談メモ」→ 話題を1つ押す → 一言で送る → 記録（2タップ＋1入力）。
 * 名前・電話番号・メール・住所などは保存の前に伏せる（memos.mjs）。投稿（posts）は作らない。
 * 記録はコラムの候補の根拠（相談メモ）になる。「集計を見る」で話題・期間ごとの件数を確認できる。
 */
import { text as textMsg } from '../msg.mjs';
import { journalTopicIds, journalTopicLabel } from '../../site-data.mjs';
import { audit } from '../../db.mjs';
import { aggregateText, MEMO_MAX, redactPersonal } from '../content/memos.mjs';

/** 話題のチップの並び（相談に出やすい順） */
const ORDER = ['concern', 'homecare', 'color', 'cut', 'straight', 'perm', 'bleach', 'treatment', 'season', 'spa', 'other'];
const topicOrder = () => [...ORDER.filter((x) => journalTopicIds.includes(x)), ...journalTopicIds.filter((x) => !ORDER.includes(x))];

/** @type {Record<string, any>} */
export const memoSteps = {
  'n.topic': {
    ask(t) {
      t.q('相談メモ：お客様から聞かれたこと・相談されたことの話題を選んでください。\n（お客様の名前・連絡先は書かないでください。書いても自動で伏せます）', [
        ...topicOrder().slice(0, 11).map((id) => t.choice(journalTopicLabel(id), `t:${id}`)),
        t.choice('集計を見る', 'summary'),
      ], ['cancel']);
    },
    pick(t, v) {
      if (v === 'summary') return t.goto('n.summary');
      const id = String(v).startsWith('t:') ? String(v).slice(2) : null;
      if (!id || !journalTopicIds.includes(id)) return t.ask();
      t.session.ctx.memoTopic = id;
      return t.goto('n.text');
    },
  },

  'n.text': {
    ask(t) {
      t.q(`「${journalTopicLabel(t.session.ctx.memoTopic)}」の相談を、一言で送ってください（${MEMO_MAX}文字まで）。\n例：ブリーチなしで、どこまで明るくできる？`, [], ['back', 'cancel']);
    },
    text(t, s) {
      // 模擬画面の会話の記録（mock_transcript）にも元の文を残さない（伏せた文に置き換える。実LINE には無い記録）
      t.e.db.prepare(`UPDATE mock_transcript SET payload = ? WHERE id = (SELECT MAX(id) FROM mock_transcript WHERE user_id = ? AND kind = 'text')`)
        .run(JSON.stringify({ text: redactPersonal(s).text }), t.userId);
      const r = t.e.content.memos.add({ staffId: t.staff.staffId, userId: t.userId, topics: [t.session.ctx.memoTopic], text: s });
      if (!r.ok) {
        t.say(textMsg(r.reason));
        return t.ask();
      }
      audit(t.e.db, { actor: t.userId, staffId: t.staff.staffId, action: 'memo.add', detail: { id: r.id, redactions: r.redactions } });
      const red = Object.entries(r.redactions).map(([k, n]) => `${k}${n > 1 ? `${n}件` : ''}`).join('・');
      t.session.ctx.lastMemo = { text: r.text, redacted: red };
      return t.goto('n.done');
    },
  },

  'n.done': {
    noHistory: true,
    ask(t) {
      const m = t.session.ctx.lastMemo ?? {};
      t.q(`記録しました（${journalTopicLabel(t.session.ctx.memoTopic)}）：\n「${m.text ?? ''}」${m.redacted ? `\n※${m.redacted}を伏せました。` : ''}\nコラムの候補の根拠に使います（お客様の名前・連絡先は残しません）。`, [
        t.choice('続けて記録', 'again'), t.choice('集計を見る', 'summary'), t.choice('終わる', 'end'),
      ], false);
    },
    pick(t, v) {
      if (v === 'again') return t.goto('n.topic', { history: false });
      if (v === 'summary') return t.goto('n.summary', { history: false });
      if (v === 'end') {
        t.end();
        t.say(textMsg('またいつでも記録してください。'));
        return;
      }
      return t.ask();
    },
  },

  'n.summary': {
    noHistory: true,
    ask(t) {
      const agg = t.e.content.memos.aggregate();
      t.q(aggregateText(agg), [t.choice('記録する', 'again'), t.choice('終わる', 'end')], false);
    },
    pick(t, v) {
      return memoSteps['n.done'].pick(t, v);
    },
  },
};
