/**
 * スタッフの相談メモ（R4-C）。LINE の「相談メモ」から、お客様に聞かれたこと・相談されたことを話題（チップ）＋短い文で記録する。
 *
 * - お客様の個人情報は残さない: 保存の前に、名前（〜さん／様 など）・電話番号・メール・URL・LINE ID・郵便番号・住所・生年月日・
 *   年齢（何歳）を伏せる（redactPersonal）。伏せた種類と件数だけを記録し、元の文は保存しない
 * - 保存先は非公開の SQLite（.private/line.sqlite の consult_memos）。入力者は userId のハッシュ
 * - 話題・期間（直近28日／その前の28日）ごとに集計。同じ意図の問い（intent.mjs）はまとめて数える
 * - コラムの候補の根拠（相談メモ）として使う。答え・条件は持たないので、記事にするときは担当に聞く（followup.mjs）
 */
import { randomBytes } from 'node:crypto';
import { cleanText } from '../markdown.mjs';
import { compareIntent } from './intent.mjs';
import { journalTopicIds, journalTopicLabel } from '../../site-data.mjs';
import { hashUser } from '../../db.mjs';

export const MEMO_MAX = 140;

/**
 * 呼び名（さん・様 など）の前に来ても名前ではない語（完全一致）。「お客様」「娘さん」「保護者の方」など。
 * 前に「の」などの助詞があれば、その語より前（「高橋のお母さん」の「高橋」）は名前として伏せる。
 */
const RELATION_WORDS = ['お客', '客', 'お子', '子ども', '子供', 'お子ども', '娘', 'お嬢', '息子', '旦那', 'ご主人', '主人', '奥', 'お母', '母', 'お父', '父', 'お姉', '姉', 'お兄', '兄', '妹', '弟',
  'お孫', '孫', '皆', 'みな', 'みんな', '美容師', 'スタッフ', '担当', '保護者', '学生', '高校生', '中学生', '小学生', '大学生', '相談者', '店長', '彼女', '彼氏', '友達', 'お友達', '友人', 'ご家族', '家族', '先輩', '後輩', '同僚', '上司', 'ご新規', '常連'];
const REL_SORTED = [...RELATION_WORDS].sort((a, b) => b.length - a.length);
/** @returns {{ keep: string, name: string | null }} name = 伏せる部分（無ければ null） */
function splitName(word) {
  if (RELATION_WORDS.includes(word)) return { keep: word, name: null };
  // 指示語・助詞だけが前にある（「このお客」「うちの娘」）
  for (const r of REL_SORTED) {
    if (!word.endsWith(r)) continue;
    const head = word.slice(0, -r.length);
    // 前が指示語だけ（決まった語のみ。ひらがなの名前「あいの」などを通さない）
    if (/^(この|その|あの|どの|うちの|お隣の|隣の|ご近所の)?$/.test(head)) return { keep: word, name: null };
    // 「高橋のお母」→「〇〇のお母」（の の前は名前として伏せる）
    const m = /^(.+?)(の|は|が|も|と)$/.exec(head);
    if (m) {
      // 「お客様の娘」のように、前も一般の呼び方なら名前ではない
      const base = m[1].replace(/^(この|その|あの|うちの)/, '').replace(/(様|さま|さん|ちゃん|くん)$/, '');
      if (RELATION_WORDS.includes(base)) return { keep: word, name: null };
      return { keep: `〇〇${m[2]}${r}`, name: m[1] };
    }
  }
  return { keep: '〇〇', name: word };
}

/** @type {[string, RegExp, string | ((m: string, ...g: string[]) => string)][]} */
const RULES = [
  ['メール', /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '（メールは伏せました）'],
  ['URL', /https?:\/\/\S+/g, '（URLは伏せました）'],
  ['LINE ID', /(?:LINE\s*ID|ライン\s*ID|ID)\s*[:：]?\s*@?[A-Za-z0-9._-]{3,}|@[A-Za-z0-9._-]{4,}/gi, '（IDは伏せました）'],
  ['生年月日', /(?:19|20)\d{2}\s*[年/.-]\s*\d{1,2}\s*[月/.-]\s*\d{1,2}\s*日?(?:生まれ|生)?/g, '（日付は伏せました）'],
  // 090-1234-5678・090 1234 5678・090(1234)5678・(090)1234-5678・+81 90-1234-5678・09012345678（全角は先に半角へ）
  ['電話番号', /(?:\+81[-‐−ー\s()（）]{0,2}|[(（]?0)\d{1,4}[-‐−ー\s()（）]{0,2}\d{1,4}[-‐−ー\s()（）]{0,2}\d{3,4}|\d{10,11}/g, '（電話番号は伏せました）'],
  ['郵便番号', /〒?\s?\d{3}[-‐−]\d{4}/g, '（郵便番号は伏せました）'],
  ['住所', /(?:[一-龥]{2,3}[都道府県])?[一-龥]{1,6}[市区町村][一-龥ぁ-んァ-ヶ]{0,8}\d{1,4}(?:丁目|番地?|[-‐−])(?:\d{1,4}(?:番地?|号)?(?:[-‐−]\d{1,4}号?)?)?/g, '（住所は伏せました）'],
  ['年齢', /\d{1,3}\s*(?:歳|才)/g, '（年齢は伏せました）'],
];
const HONORIFIC = /([一-龥ァ-ヶーぁ-んA-Za-z]{1,8})(さん|様|さま|ちゃん|くん|君|氏)/g;
/** 空白で区切った姓名（「山田 太郎さん」「ヤマダ　タロウ様」）。姓らしい語（漢字1〜4字・カタカナ）も一緒に伏せる */
const SPACED_NAME = /([一-龥]{1,4}|[ァ-ヶー]{2,8}|[A-Za-z]{2,12})[ \u3000]+([一-龥ァ-ヶーぁ-んA-Za-z]{1,8})(さん|様|さま|ちゃん|くん|君|氏)/g;
/** 伏せたあとの目印 → 種類（集計は最後の文から数える。伏せ済みの文をもう一度通しても件数を失わない） */
const PLACEHOLDER = { 'メール': /（メールは伏せました）/g, URL: /（URLは伏せました）/g, 'LINE ID': /（IDは伏せました）/g, '生年月日': /（日付は伏せました）/g, '電話番号': /（電話番号は伏せました）/g, '郵便番号': /（郵便番号は伏せました）/g, '住所': /（住所は伏せました）/g, '年齢': /（年齢は伏せました）/g, '名前': /〇〇/g };

/**
 * 個人情報らしき部分を伏せる
 * @param {string} s
 * @returns {{ text: string, redactions: Record<string, number> }}
 */
export function redactPersonal(s) {
  // 全角の英数字・記号（０-９ Ａ-Ｚ ＠ － ＋ ． ＿）だけを半角にして照合する（句読点・かなは変えない）
  let text = String(s ?? '').replace(/[０-９Ａ-Ｚａ-ｚ＠－＋．＿]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
  for (const [, re, rep] of RULES) text = text.replace(re, rep);
  text = text.replace(SPACED_NAME, (m, first, word, hon) => {
    const { name } = splitName(word);
    if (!name) return /^[一-龥]{1,4}$|^[ァ-ヶー]{2,8}$/.test(first) ? `〇〇 ${word}${hon}` : m;
    return `〇〇${hon}`;
  });
  text = text.replace(HONORIFIC, (m, word, hon) => {
    // 「お客様」「娘さん」などは名前ではない。名前らしいものだけ伏せる（迷うものは伏せる側に倒す）
    const { keep, name } = splitName(word);
    return name ? `${keep}${hon}` : m;
  });
  /** @type {Record<string, number>} */
  const redactions = {};
  for (const [kind, re] of Object.entries(PLACEHOLDER)) {
    const n = (text.match(re) ?? []).length;
    if (n) redactions[kind] = n;
  }
  return { text, redactions };
}

const DAY = 24 * 3600 * 1000;
const isoDay = (ms) => new Date(ms).toISOString().slice(0, 10);

export class MemoStore {
  /** @param {import('node:sqlite').DatabaseSync} db */
  constructor(db) {
    this.db = db;
  }

  /**
   * @param {{ staffId: string, userId?: string, topics: string[], text: string, at?: string }} o
   * @returns {{ ok: true, id: string, text: string, redactions: Record<string, number> } | { ok: false, reason: string }}
   */
  add({ staffId, userId, topics, text, at }) {
    const tps = [...new Set(topics ?? [])].filter((x) => journalTopicIds.includes(x));
    if (!tps.length) return { ok: false, reason: '話題を選んでください。' };
    const { text: red, redactions } = redactPersonal(cleanText(text, 400));
    const body = cleanText(red, MEMO_MAX);
    // 伏せた語を除いて4文字未満なら、内容が無いとみなす
    if (body.replace(/（[^）]*伏せました）|〇〇/g, '').replace(/[\s、。？?！!]/g, '').length < 4) {
      return { ok: false, reason: '相談の内容がわかるように、もう少し書いてください（名前・連絡先は書かないでください）。' };
    }
    const id = 'M' + randomBytes(5).toString('hex');
    this.db.prepare('INSERT INTO consult_memos (id, staff_id, input_user, topics, text, redactions, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(id, staffId, userId ? hashUser(userId) : null, JSON.stringify(tps), body, JSON.stringify(redactions), at ?? new Date().toISOString());
    return { ok: true, id, text: body, redactions };
  }

  /** @param {{ from?: string, to?: string, topic?: string }} [q] */
  list({ from, to, topic } = {}) {
    const rows = this.db.prepare('SELECT * FROM consult_memos ORDER BY created_at, id').all()
      .map((r) => ({ id: r.id, staffId: r.staff_id, topics: JSON.parse(r.topics), text: r.text, redactions: JSON.parse(r.redactions ?? '{}'), at: r.created_at }));
    return rows.filter((r) => (!from || r.at >= from) && (!to || r.at < to) && (!topic || r.topics.includes(topic)));
  }

  /**
   * 話題・期間ごとの集計。同じ意図の問いは1つにまとめて数える。
   * @param {{ now?: Date|number, days?: number }} [o]
   */
  aggregate({ now = Date.now(), days = 28 } = {}) {
    const end = typeof now === 'number' ? now : now.getTime();
    const curFrom = new Date(end - days * DAY).toISOString();
    const prevFrom = new Date(end - 2 * days * DAY).toISOString();
    const endIso = new Date(end + 1).toISOString();
    const all = this.list({ from: prevFrom, to: endIso });
    const cur = all.filter((m) => m.at >= curFrom);
    const prev = all.filter((m) => m.at < curFrom);
    const clusters = clusterByIntent(all);
    const topics = journalTopicIds.map((topic) => {
      const c = cur.filter((m) => m.topics.includes(topic));
      const p = prev.filter((m) => m.topics.includes(topic));
      const staff = {};
      for (const m of c) staff[m.staffId] = (staff[m.staffId] ?? 0) + 1;
      const questions = clusters
        .map((k) => ({ k, members: k.members.filter((m) => m.topics.includes(topic)) })) // この話題のメモだけを数える
        .filter((x) => x.members.length)
        .map(({ k, members }) => ({ text: k.text, current: members.filter((m) => m.at >= curFrom).length, previous: members.filter((m) => m.at < curFrom).length, ids: members.map((m) => m.id) }))
        .filter((q) => q.current + q.previous > 0)
        .sort((a, b) => b.current - a.current || b.previous - a.previous);
      return { topic, label: journalTopicLabel(topic), current: c.length, previous: p.length, staff, questions };
    }).filter((x) => x.current + x.previous > 0);
    return {
      period: { current: { start: isoDay(end - days * DAY), end: isoDay(end) }, previous: { start: isoDay(end - 2 * days * DAY), end: isoDay(end - days * DAY - 1) } },
      total: { current: cur.length, previous: prev.length },
      topics,
      clusters: clusters.map((k) => ({ text: k.text, topics: k.topics, staffId: k.staffId, current: k.members.filter((m) => m.at >= curFrom).length, previous: k.members.filter((m) => m.at < curFrom).length, ids: k.members.map((m) => m.id) })),
    };
  }

  /**
   * コラム候補の根拠（相談メモ）の形にする。topics.mjs の notes と同じ項目（question・topics・count28・count28prev・staffId）。
   * 答え・条件は無い（担当に聞いてから書く）。
   */
  asNotes({ now = Date.now(), days = 28 } = {}) {
    const agg = this.aggregate({ now, days });
    return agg.clusters
      .filter((k) => k.current > 0)
      .map((k) => ({ id: `memo:${k.ids[0]}`, staffId: k.staffId, count28: k.current, count28prev: k.previous, topics: k.topics, question: k.text, worry: k.text, memoIds: k.ids, source: 'memo' }));
  }
}

/** 同じ意図の問いをまとめる（最初に出た言い回しを代表にする。担当は最も多く記録した人） */
export function clusterByIntent(memos) {
  /** @type {{text: string, topics: string[], members: any[], staffId: string}[]} */
  const out = [];
  for (const m of memos) {
    const k = out.find((c) => compareIntent(m.text, c.text).verdict === 'same' && c.topics.some((t) => m.topics.includes(t)));
    if (k) {
      k.members.push(m);
      k.topics = [...new Set([...k.topics, ...m.topics])];
    } else out.push({ text: m.text, topics: [...m.topics], members: [m], staffId: m.staffId });
  }
  for (const k of out) {
    const n = {};
    for (const m of k.members) n[m.staffId] = (n[m.staffId] ?? 0) + 1;
    k.staffId = Object.entries(n).sort((a, b) => b[1] - a[1])[0][0];
  }
  return out;
}

/** 集計の読みやすい文（LINE の「集計を見る」） */
export function aggregateText(agg) {
  if (!agg.topics.length) return `相談メモはまだありません（${agg.period.current.start}〜${agg.period.current.end}）。`;
  const lines = [`相談メモの集計（直近28日 ${agg.period.current.start}〜${agg.period.current.end}・前の28日と比べて）`, `合計 ${agg.total.current}件（前 ${agg.total.previous}件）`];
  for (const t of agg.topics.sort((a, b) => b.current - a.current)) {
    lines.push('', `■ ${t.label}：${t.current}件（前 ${t.previous}件）`);
    for (const q of t.questions.slice(0, 3)) lines.push(`・${q.text}（${q.current}件${q.previous ? `／前 ${q.previous}件` : ''}）`);
  }
  lines.push('', '※お客様の名前・連絡先は記録していません。件数は記録したメモの数で、来店数ではありません。');
  return lines.join('\n');
}
