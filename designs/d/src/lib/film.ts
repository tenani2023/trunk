/**
 * D — TITLE SEQUENCE の共通表。章（リール）・タイムコード・写真の奥行きマップ。
 */
import type { ImageMetadata } from 'astro';

/** 章 = リール。ヘッダー・目次・フッター・ページ遷移の行き先名に使う */
export const reels = [
  { n: '00', href: '/', label: 'はじめに', en: 'Opening' },
  { n: '01', href: '/works', label: '施術事例', en: 'Scenes' },
  { n: '02', href: '/staff', label: 'スタッフ', en: 'Cast' },
  { n: '03', href: '/menu', label: 'メニュー・料金', en: 'Programme' },
  { n: '04', href: '/journal', label: 'コラム', en: 'Notes' },
  { n: '05', href: '/salon', label: 'サロン・アクセス', en: 'Location' },
  { n: '06', href: '/reserve', label: '予約について', en: 'Reserve' },
] as const;

/** 通し番号（2 桁） */
export const no2 = (i: number) => String(i + 1).padStart(2, '0');

/** 秒 → 映画のタイムコード（24fps） */
export const tc = (sec: number) => {
  const f = Math.floor((sec % 1) * 24), s = Math.floor(sec) % 60, m = Math.floor(sec / 60) % 60, h = Math.floor(sec / 3600);
  return [h, m, s, f].map((x) => String(x).padStart(2, '0')).join(':');
};

/** 店舗情報が確定済みか（確定前の伏せ字は画面に出さない） */
export const isConfirmed = (c: { status: string }) => c.status === 'confirmed';

/** 写真ファイル名 → 疑似の奥行きマップ（tools/make-depth.mjs が作る） */
const depthFiles = import.meta.glob<{ default: ImageMetadata }>('../assets/depth/*.png', { eager: true });
const depthByName: Record<string, string> = Object.fromEntries(
  Object.entries(depthFiles).map(([p, m]) => [p.split('/').pop()!.replace(/\.png$/, ''), m.default.src]),
);
/** 画像の URL（/_astro/<name>.<hash>.jpg や /@fs/…/<name>.jpg）から元の名前を引き、奥行きマップの URL を返す */
export const depthOf = (img: ImageMetadata): string | undefined => {
  const base = img.src.split('?')[0]!.split('/').pop()!;
  const name = base.replace(/\.[^.]+$/, '').replace(/\.[\w-]{6,}$/, '');
  return depthByName[name];
};
