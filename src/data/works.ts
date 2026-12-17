/**
 * 施術事例（Works）とコラム（Journal）が共有する分類。
 * 事例そのものは src/content/works/*.md（1ファイル = 1事例、正規URLは /works/<slug> の1つだけ）。
 *
 * 分類は3軸:
 *   施術（treatments） … 複数選択。最初の1つが主施術。URL /works/category/<id> の受け皿。
 *   髪型（hairstyle）   … 長さ・デザイン。/styles（髪型から探す）で使う。
 *   悩み（concerns）    … 来店前の相談に近い言葉。/works の絞り込みで使う。
 *
 * このファイルは astro:content に依存しない（content.config.ts から読むため）。
 * 施術の一覧は実メニューに合わせて編集可能（LINE 投稿の選択肢もここから作る）。
 */

export const treatmentIds = ['cut', 'color', 'bleach', 'straight', 'perm', 'treatment', 'spa', 'other'] as const;
export type TreatmentId = (typeof treatmentIds)[number];

export interface Treatment {
  id: TreatmentId;
  en: string;
  label: string;
  /** 一覧ページの見出し直下の一文 */
  lead: string;
  /** 一覧ページの meta description。地名は自然な範囲で */
  description: string;
  /** /menu の該当カテゴリ */
  menuId: string;
}

export const treatments: Treatment[] = [
  { id: 'cut', en: 'Cut', label: 'カット', lead: '骨格と髪質、毎朝の手間に合わせて切ります。', description: '草津の美容室 TRUNK のカット。ショート・ボブ・ミディアム・ロング・メンズまで、乾かすだけで形になるカットの考え方を写真とともに紹介します。', menuId: 'cut' },
  { id: 'color', en: 'Color', label: 'カラー', lead: '肌と服と光の三つで、色を決めます。', description: '草津の美容室 TRUNK のヘアカラー。伸びても気になりにくい色の設計と、色選びの判断を紹介します。', menuId: 'color' },
  { id: 'bleach', en: 'Bleach', label: 'ブリーチ', lead: '明るさは、範囲と回数で決まります。', description: '草津の美容室 TRUNK のブリーチ・ハイライト。範囲と回数をどう決めるかを紹介します。', menuId: 'color' },
  { id: 'straight', en: 'Straight', label: '縮毛矯正・ストレート', lead: 'うねりと広がりを、自然なまっすぐに。', description: '草津の美容室 TRUNK の縮毛矯正・ストレート。根元だけ・前髪だけなど、部分ごとの扱い分けを紹介します。', menuId: 'perm' },
  { id: 'perm', en: 'Perm', label: 'パーマ', lead: 'スタイリング剤に頼らない、質感のある動き。', description: '草津の美容室 TRUNK のパーマ。乾かすだけで決まる動きのつくり方と、家での乾かし方を紹介します。', menuId: 'perm' },
  { id: 'treatment', en: 'Treatment', label: 'トリートメント', lead: '手触りとまとまり、どちらを優先するか。', description: '草津の美容室 TRUNK のトリートメント。髪の状態に合わせた選び方を紹介します。', menuId: 'treatment' },
  { id: 'spa', en: 'Head spa', label: 'ヘッドスパ', lead: '頭皮から整える時間。', description: '草津の美容室 TRUNK のヘッドスパ。', menuId: 'treatment' },
  { id: 'other', en: 'Other', label: 'その他', lead: 'セットやブローなど。', description: '草津の美容室 TRUNK のその他のメニュー。', menuId: 'other' },
];
export const getTreatment = (id: TreatmentId) => treatments.find((c) => c.id === id)!;

/** 髪型の軸（長さ・デザイン）。/styles の章立て */
export const hairstyleIds = ['short', 'bob', 'medium', 'long', 'mens', 'kids'] as const;
export type HairstyleId = (typeof hairstyleIds)[number];
export const hairstyles: { id: HairstyleId; en: string; label: string; lead: string }[] = [
  { id: 'short', en: 'Short', label: 'ショート', lead: '耳まわりと襟足の長さで、印象が決まります。' },
  { id: 'bob', en: 'Bob', label: 'ボブ', lead: 'あご〜肩の間で、面と軽さの釣り合いを。' },
  { id: 'medium', en: 'Medium', label: 'ミディアム', lead: '結べる長さを残して、下ろしても形になるように。' },
  { id: 'long', en: 'Long', label: 'ロング', lead: '重さを残すか、動かすか。' },
  { id: 'mens', en: "Men's", label: 'メンズ', lead: '清潔感と、朝の手間の少なさ。' },
  { id: 'kids', en: 'Kids', label: 'キッズ', lead: '座っていられる時間で、きれいに。' },
];
export const getHairstyle = (id: HairstyleId) => hairstyles.find((h) => h.id === id)!;

/** 悩みの軸。来店前の相談に近い言葉で */
export const concernIds = ['frizz', 'damage', 'time', 'length', 'volume', 'tone', 'gray'] as const;
export type ConcernId = (typeof concernIds)[number];
export const concerns: { id: ConcernId; label: string; short: string }[] = [
  { id: 'frizz', label: 'うねり・広がりが気になる', short: 'うねり・広がり' },
  { id: 'damage', label: 'パサつき・傷みが気になる', short: 'パサつき・傷み' },
  { id: 'time', label: '朝の手間を減らしたい', short: '朝の手間' },
  { id: 'length', label: '似合う長さがわからない', short: '似合う長さ' },
  { id: 'volume', label: '毛量・ボリュームを整えたい', short: '毛量・ボリューム' },
  { id: 'tone', label: '赤み・色落ちが気になる', short: '赤み・色落ち' },
  { id: 'gray', label: '白髪をなじませたい', short: '白髪' },
];
export const getConcern = (id: ConcernId) => concerns.find((c) => c.id === id)!;

/** コラムのカテゴリ = 施術 + 悩み・季節・ホームケア */
export const journalTopicIds = [...treatmentIds, 'concern', 'season', 'homecare'] as const;
export type JournalTopicId = (typeof journalTopicIds)[number];
export const journalTopicLabel = (id: JournalTopicId): string =>
  ({ concern: '悩み', season: '季節', homecare: 'ホームケア' } as Record<string, string>)[id] ?? getTreatment(id as TreatmentId).label;

export const worksPath = (page = 1) => (page > 1 ? `/works/${page}` : '/works');
export const treatmentPath = (id: TreatmentId, page = 1) => (page > 1 ? `/works/category/${id}/${page}` : `/works/category/${id}`);
export const workPath = (slug: string) => `/works/${slug}`;
export const journalPath = (slug?: string) => (slug ? `/journal/${slug}` : '/journal');

/** 一覧の 1 ページあたりの件数 */
export const WORKS_PER_PAGE = 12;

/** 事例の種類。sample は素材写真による「スタイルイメージ」で、実際の施術例ではない */
export const SAMPLE_LABEL = 'スタイルイメージ／実際の施術例ではありません';
