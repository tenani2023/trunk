/**
 * D案の「時刻」と「章」。色・時計・ナビの元になる表（CSS の [data-tone] と同じ値）。
 */
export type Tone = 'dawn' | 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night';

/** bg / fg / mute / line / tint。JS が場面の境目でこの値を補間する */
export const palette: Record<Tone, [string, string, string, string, string]> = {
  dawn: ['#0e1317', '#dfe4e6', '#9aa4aa', 'rgba(223,228,230,.22)', 'rgba(60,100,150,.12)'],
  morning: ['#e2e6e6', '#182026', '#4b565e', 'rgba(24,32,38,.18)', 'rgba(140,175,200,.08)'],
  noon: ['#ebe8e2', '#1c1d1d', '#55514b', 'rgba(28,29,29,.16)', 'rgba(255,250,240,0)'],
  afternoon: ['#e8dccb', '#2a1f17', '#5e4f3f', 'rgba(42,31,23,.18)', 'rgba(225,160,90,.08)'],
  dusk: ['#2a1b13', '#f1e3d1', '#c6ac92', 'rgba(241,227,209,.2)', 'rgba(235,135,55,.08)'],
  night: ['#0b0d14', '#dcdee6', '#9ba0b3', 'rgba(220,222,230,.18)', 'rgba(35,45,110,.08)'],
};

export const toneWord: Record<Tone, string> = {
  dawn: '夜明け', morning: '朝', noon: '昼', afternoon: '午後', dusk: '夕方', night: '夜',
};

export const rootStyle = (t: Tone) => {
  const [bg, fg, mute, line, tint] = palette[t];
  return `--bg:${bg};--fg:${fg};--g-mute:${mute};--g-line:${line};--g-tint:${tint}`;
};

/** 章（メニュー・ヘッダー・フッター）。作っていないページへはリンクしない */
export const chapters = [
  { n: '01', href: '/works', label: '施術事例', short: '事例', en: 'Scenes', inHeader: true },
  { n: '02', href: '/staff', label: 'スタッフ', short: 'スタッフ', en: 'Cast', inHeader: true },
  { n: '03', href: '/menu', label: 'メニュー・料金', short: '料金', en: 'Price', inHeader: true },
  { n: '04', href: '/journal', label: 'コラム', short: 'コラム', en: 'Notes', inHeader: true },
  { n: '05', href: '/salon', label: 'サロン・アクセス', short: 'サロン', en: 'Location', inHeader: true },
  { n: '06', href: '/reserve', label: '予約について', short: '予約', en: 'Reserve', inHeader: false },
] as const;

/** 事例の場面番号（新しい順の通し番号、2 桁） */
export const sceneNo = (i: number) => String(i + 1).padStart(2, '0');
