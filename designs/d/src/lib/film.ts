/**
 * D案の「時刻」と「章」。色・時計・ナビの元になる表（CSS の [data-tone] と同じ値）。
 */
export type Tone = 'dawn' | 'morning' | 'noon' | 'afternoon' | 'dusk' | 'night' | 'credits';

/**
 * bg / fg / mute / line / tint。3 周目で全場面を明るい紙の色に統一し、時刻は色温度のわずかな差だけで示す。
 * 暗い地はエンドクレジット（フッター）と目次だけ（credits）。写真のグレード（tint）はほぼ無し＝髪を暗くしない。
 */
export const palette: Record<Tone, [string, string, string, string, string]> = {
  dawn: ['#eaecee', '#15181b', '#4b5258', 'rgba(21,24,27,.16)', 'rgba(120,150,190,.06)'],
  morning: ['#ebecea', '#16191b', '#4a5156', 'rgba(22,25,27,.16)', 'rgba(140,175,200,.05)'],
  noon: ['#eeece7', '#1a1b1b', '#4b4742', 'rgba(26,27,27,.15)', 'rgba(255,250,240,0)'],
  afternoon: ['#ede6db', '#251d16', '#504436', 'rgba(37,29,22,.16)', 'rgba(225,160,90,.05)'],
  dusk: ['#eae0d3', '#261c14', '#514233', 'rgba(38,28,20,.16)', 'rgba(235,135,55,.05)'],
  night: ['#e5e5e8', '#16171c', '#484b57', 'rgba(22,23,28,.16)', 'rgba(60,70,130,.05)'],
  credits: ['#0b0c0e', '#e9e7e2', '#a3a19c', 'rgba(233,231,226,.18)', 'rgba(0,0,0,0)'],
};

export const toneWord: Record<Tone, string> = {
  dawn: '夜明け', morning: '朝', noon: '昼', afternoon: '午後', dusk: '夕方', night: '夜', credits: '閉店後',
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

/** 店舗情報が確定済みか（確定前の伏せ字は画面に出さない） */
export const isConfirmed = (c: { status: string }) => c.status === 'confirmed';
