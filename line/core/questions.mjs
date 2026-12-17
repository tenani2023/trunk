/**
 * 施術事例の質問。共通の2問と、施術ごとの追加質問（指示書の表）。
 * 追加質問は施術の選択順（主施術が先頭）に1問ずつ、最大2施術 + 家での仕上げの1問 = 通常1〜3問。
 * 既に答えが分かっている部分（例: ブリーチを選んだのに「ブリーチの有無は？」）は聞かない。
 * 答えは記事のどの欄の材料になるか（field）だけを決め、空欄を AI に推測させない。
 */

/** @typedef {{ id: string, text: string, field: 'request'|'judgment'|'finish'|'care', optional?: boolean }} Question */

export const COMMON = {
  request: { id: 'request', text: '一番のご希望は何でしたか？\n（例：結べる長さを残したい、赤みが気になる）', field: 'request', optional: true },
  judgment: { id: 'judgment', text: '今回いちばん工夫したことは？', field: 'judgment' },
};

/** @type {Record<string, (data: any) => Question>} */
const BY_TREATMENT = {
  cut: () => ({ id: 'cut', text: 'どこまで切り、どこを残しましたか？\n（顔まわりの工夫も）', field: 'judgment' }),
  color: (d) => ({
    id: 'color',
    text: d.treatments.includes('bleach') || /ブリーチ/.test(d.request ?? '')
      ? '選んだ色と、避けたかった色味は？'
      : '選んだ色と、ブリーチの有無は？\n（避けたかった色味もあれば）',
    field: 'judgment',
  }),
  bleach: () => ({ id: 'bleach', text: '今回のブリーチの範囲と回数は？\n何を見て範囲を決めましたか？', field: 'judgment' }),
  straight: () => ({ id: 'straight', text: '気になっていた場所は？\n根元と毛先をどう扱い分けましたか？', field: 'judgment' }),
  perm: () => ({ id: 'perm', text: 'どこに、どんな動きをつけましたか？', field: 'judgment' }),
  treatment: () => ({ id: 'treatment', text: '手触り・まとまりなど、何を優先しましたか？', field: 'judgment' }),
  spa: () => ({ id: 'spa', text: '今回の目的と、普段との違いを教えてください。', field: 'judgment' }),
  other: () => ({ id: 'other', text: '今回の目的と、普段との違いを教えてください。', field: 'judgment' }),
};

/** 家での仕上げ（施術に合わせて聞き方を変える） */
const CARE = {
  perm: { id: 'care', text: '家ではどう乾かすとよいですか？', field: 'care', optional: true },
  cut: { id: 'care', text: '朝のセットで大事なことは？', field: 'care', optional: true },
  default: { id: 'care', text: '家での仕上げのコツは？', field: 'care', optional: true },
};

/**
 * 追加質問（1〜3問）
 * @param {{treatments: string[], request?: string}} data
 * @returns {Question[]}
 */
export function extraQuestions(data) {
  const qs = [];
  const seen = new Set();
  for (const t of data.treatments) {
    const q = BY_TREATMENT[t]?.(data);
    if (!q) continue;
    if (t === 'spa' && seen.has('other')) continue;
    if (t === 'other' && seen.has('spa')) continue;
    seen.add(t);
    qs.push(q);
    if (qs.length >= 2) break;
  }
  const care = data.treatments.includes('perm') ? CARE.perm : data.treatments.length === 1 && data.treatments[0] === 'cut' ? CARE.cut : CARE.default;
  qs.push(care);
  return qs.slice(0, 3);
}

/** 共通の「工夫」質問を省いてよいか（追加質問で判断の材料が十分にある） */
export function judgmentIsEnough(answers) {
  const j = Object.entries(answers ?? {})
    .filter(([k]) => k in BY_TREATMENT)
    .map(([, v]) => v)
    .join('');
  return j.length >= 24;
}

export const fieldOf = (qid) => (qid === 'request' ? 'request' : qid === 'care' ? 'care' : qid === 'judgment' ? 'judgment' : 'judgment');

/**
 * スタッフが入力した文（ご希望・追加質問の答え）に出てきた悩みを、悩みの選択の初期値にする。
 * 文にその言葉があるときだけ（推測で足さない）。最後の確認でスタッフが切り替えられる。
 * 「軽く」のように意味の広い言葉だけでは拾わない（「毛先は軽く内に入れる」などを毛量の悩みにしない）。
 */
const CONCERN_WORDS = {
  frizz: /うねり|広がり|広がる|くせ毛|クセ毛|まとまらな/,
  damage: /パサつ|パサパサ|傷み|ダメージ|切れ毛|枝毛/,
  time: /朝の手間|朝の支度|時短|乾かすだけで|手間を減ら|セットが楽/,
  length: /長さ|短くし|伸ばし|結べる/,
  volume: /毛量|ボリューム|量が多|重たく見え|膨らみ|ぺたんこ/,
  tone: /赤み|色落ち|退色|黄ばみ/,
  gray: /白髪/,
};

/** @param {string[]} texts @returns {string[]} 悩みID（表示順） */
export function suggestConcerns(texts) {
  const all = texts.filter(Boolean).join('\n');
  return Object.entries(CONCERN_WORDS).filter(([, re]) => re.test(all)).map(([id]) => id);
}
