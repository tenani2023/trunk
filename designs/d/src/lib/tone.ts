import type { Tone } from './film';
import type { HairstyleId } from '@/data/works';
/** 髪型の章を一日の時刻に置く（事例一覧の章・事例詳細の色） */
export const reelOf: Record<HairstyleId, { tone: Tone; time: string; word: string }> = {
  short: { tone: 'morning', time: '09:40', word: '朝' },
  bob: { tone: 'noon', time: '11:50', word: '昼' },
  medium: { tone: 'noon', time: '13:20', word: '午後' },
  long: { tone: 'afternoon', time: '15:30', word: '西日' },
  mens: { tone: 'dusk', time: '17:40', word: '夕方' },
  kids: { tone: 'noon', time: '12:00', word: '昼' },
};
