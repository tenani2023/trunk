/**
 * 日本語の問い（検索意図）の正規化（R4-C）。
 *
 * - NFKC・小文字・カタカナ→ひらがな（「パサつく」「ぱさつく」を同じに）
 * - 髪の用語の同義語表で「概念」に寄せる（ストパー → 縮毛矯正、髪を洗う → シャンプー など）
 * - 問いの型（いつ／どう／どちら／どこまで／なぜ／できるか）と、肯定・否定（ブリーチなし／あり）を取り出す
 * - 言い回しの残り（概念の語と問いの決まり文句を除いた文字列）の文字 n-gram
 *
 * どれも決定的（乱数・外部の辞書なし）。判定の理由を説明できるように、取り出した概念・型をそのまま返す。
 */

/** カタカナ → ひらがな */
export const toHiragana = (s) => String(s).replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

/** 比較用の基本の正規化（NFKC・小文字・ひらがな・空白と記号を除く） */
export function baseNorm(s) {
  return toHiragana(String(s ?? '').normalize('NFKC').toLowerCase())
    .replace(/[\s、。，．,.？?！!「」『』（）()【】［］\[\]・／/〜~－\-…:：;；"'`]/g, '');
}

/**
 * 髪の用語の同義語表（概念 → 言い回し）。言い回しは baseNorm 後の形で照合する（カタカナはひらがなになる）。
 * 長い言い回しから先に当てる。ここに無い語は「残りの言い回し」として n-gram で比べる。
 */
export const SYNONYMS = {
  縮毛矯正: ['縮毛矯正', 'しゅくもうきょうせい', 'すとぱー', 'すとれーとぱーま', 'すとれーと', '矯正'],
  ブリーチ: ['ぶりーち', '脱色'],
  カラー: ['へあからー', 'からー', '髪色', '髪を染め', '染め'],
  白髪: ['白髪', 'しらが', 'ぐれいへあ'],
  ハイライト: ['はいらいと', 'めっしゅ', 'ぐらでーしょん'],
  パーマ: ['でじたるぱーま', 'ぱーま', 'でじぱー'],
  カット: ['かっと', '切る', '切り'],
  前髪: ['前髪', 'ばんぐ'],
  ボブ: ['ぼぶ'],
  ショート: ['しょーとへあ', 'しょーと'],
  ロング: ['ろんぐ'],
  ミディアム: ['みでぃあむ'],
  メンズ: ['めんず', '男性'],
  パサつき: ['ぱさつ', 'ぱさぱさ', '乾燥'],
  くせ: ['くせ毛', '癖毛', 'うねり', 'うねる', '広がり', '広がる', 'くせ', '癖'],
  ダメージ: ['だめーじ', '傷み', '傷ん', '痛み', '切れ毛', '枝毛'],
  色持ち: ['色持ち', '色落ち', '退色', '色が抜け'],
  赤み: ['赤み', '赤味'],
  シャンプー: ['しゃんぷー', '髪を洗', '洗髪', '洗う', '洗っ'],
  乾かす: ['乾かし', '乾かす', 'どらいやー', 'ぶろー'],
  トリートメント: ['洗い流さないとりーとめんと', 'とりーとめんと', 'へあおいる', 'おいる'],
  ヘッドスパ: ['へっどすぱ', '頭皮', '地肌'],
  ホームケア: ['ほーむけあ', '家で', '自宅で', '家での', 'お手入れ', '手入れ', 'せるふけあ'],
  朝: ['朝', 'せっと', 'すたいりんぐ'],
  長さ: ['長さ', '短く', '伸ばし', '結べる', '結ぶ'],
  毛量: ['毛量', 'ぼりゅーむ', '量が多', 'すく'],
  冬: ['冬'],
  夏: ['夏', '紫外線'],
  部分: ['だけ', '部分'],
  全体: ['全体'],
  耳: ['耳'],
  メガネ: ['めがね', '眼鏡'],
};

/** 言い回し → 概念（長い順） */
const PHRASES = Object.entries(SYNONYMS)
  .flatMap(([c, ws]) => ws.map((w) => [baseNorm(w), c]))
  .sort((a, b) => b[0].length - a[0].length);

/** 問いの型（同じ概念でも、型が違えば別の問い）。上から順に当てる */
const QTYPES = [
  ['when', /いつから|いつまで|何日|なんにち|何週間|何か月|何ヶ月|どのくらいの頻度|頻度|間隔|当日/],
  ['which', /どちら|どっち|選ぶ|選び|違い|ちがい|比べ|か[、,]?それとも|かどうか|どう決め/],
  ['extent', /どこまで|どのくらい|どれくらい|何回|何センチ|何cm/],
  ['why', /なぜ|なんで|どうして|理由|原因/],
  ['how', /どう|やり方|方法|こつ|コツ|仕方|かた$|方は/],
  ['can', /できる|できます|していい|してもいい|大丈夫|可能|かけられ|向いて/],
];

/** 否定・肯定の手がかり（「ブリーチなしで」と「ブリーチして」を同じ問いにしない） */
const NEGATIVE = /なしで|無しで|なし[のに]|せずに|しないで|しない|使わず|使わない|なくても/;

/** 問いの決まり文句（残りの言い回しから除く） */
const FILLERS = ['ですか', 'ますか', 'でしょうか', 'って', 'とは', 'ことは', 'には', 'のは', 'したい', 'けど', 'たい', 'ある', 'いい', 'ほう'];

/**
 * 問いを分析する
 * @param {string} q
 * @returns {{ raw: string, norm: string, concepts: string[], qtype: string|null, negative: boolean, rest: string }}
 */
export function analyzeQuestion(q) {
  const norm = baseNorm(q);
  const concepts = new Set();
  let rest = norm;
  for (const [w, c] of PHRASES) {
    if (w && rest.includes(w)) {
      concepts.add(c);
      rest = rest.split(w).join('|');
    }
  }
  const qt = QTYPES.find(([, re]) => re.test(norm) || re.test(String(q)));
  for (const f of FILLERS.map(baseNorm)) rest = rest.split(f).join('|');
  rest = rest.replace(/[|]+/g, '|').replace(/^\||\|$/g, '');
  return { raw: String(q ?? ''), norm, concepts: [...concepts].sort(), qtype: qt ? qt[0] : null, negative: NEGATIVE.test(norm), rest };
}

/** 文字 n-gram（区切り | をまたがない） */
export function ngrams(s, n = 2) {
  const out = new Set();
  for (const part of String(s).split('|')) {
    if (part.length < n) {
      if (part) out.add(part);
      continue;
    }
    for (let i = 0; i <= part.length - n; i++) out.add(part.slice(i, i + n));
  }
  return out;
}

/** Dice 係数 */
export function dice(A, B) {
  if (!A.size || !B.size) return 0;
  let k = 0;
  for (const x of A) if (B.has(x)) k++;
  return (2 * k) / (A.size + B.size);
}

/** Jaccard */
export function jaccard(A, B) {
  const a = A instanceof Set ? A : new Set(A);
  const b = B instanceof Set ? B : new Set(B);
  if (!a.size && !b.size) return 0;
  let k = 0;
  for (const x of a) if (b.has(x)) k++;
  return k / (a.size + b.size - k);
}

/** 文に分ける（。！？改行） */
export function splitSentences(s) {
  return String(s ?? '')
    .split(/(?<=[。！？!?])|\n+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

/** 概念 → コラムのカテゴリ（journalTopicIds）。外部情報・相談メモの話題の推定に使う（当てはまらなければ空） */
export const CONCEPT_TOPIC = {
  縮毛矯正: 'straight', ブリーチ: 'bleach', カラー: 'color', 白髪: 'color', ハイライト: 'bleach', パーマ: 'perm', カット: 'cut', 前髪: 'cut',
  ボブ: 'cut', ショート: 'cut', ロング: 'cut', ミディアム: 'cut', トリートメント: 'treatment', ヘッドスパ: 'spa',
  ホームケア: 'homecare', シャンプー: 'homecare', 乾かす: 'homecare', 冬: 'season', 夏: 'season',
  くせ: 'concern', パサつき: 'concern', ダメージ: 'concern', 赤み: 'concern', 色持ち: 'concern', 毛量: 'concern',
};

/** 文の話題（カテゴリ）を概念から推定する */
export function topicsOf(s) {
  return [...new Set(analyzeQuestion(s).concepts.map((c) => CONCEPT_TOPIC[c]).filter(Boolean))];
}
