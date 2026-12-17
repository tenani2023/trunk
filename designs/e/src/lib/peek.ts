/**
 * PC の「窓」に出す写真の属性（ホバー・節の切り替えで JS が読む）。
 * 画像は astro:assets で 640/960/1280 の webp に変換し、URL だけを data-* に持たせる（読み込みは触れたときだけ）。
 */
import { getImage } from 'astro:assets';
import type { ImageMetadata } from 'astro';
import { ymd, kindLabel, no, type Entry } from './entries';
import { SAMPLE_LABEL } from '@/data/works';

export async function peekImage(src: ImageMetadata) {
  const img = await getImage({ src, widths: [640, 960, 1280], format: 'webp', quality: 78 });
  return { src: img.src, srcset: img.srcSet.attribute };
}

export async function peekOf(e: Entry, extra: Record<string, string> = {}) {
  const base: Record<string, string> = {
    'data-peek-no': `No.${no(e.no)}`,
    'data-peek-date': ymd(e.date),
    'data-peek-meta': [kindLabel(e.kind), e.cats.join('＋'), e.staffName].filter(Boolean).join('　'),
    'data-peek-title': e.title,
    'data-peek-href': e.href,
    ...extra,
  };
  if (e.img) {
    const p = await peekImage(e.img.src);
    base['data-peek-src'] = p.src;
    base['data-peek-srcset'] = p.srcset;
    base['data-peek-alt'] = e.img.alt;
    if (e.img.focus) base['data-peek-focus'] = e.img.focus;
    if (e.sample) base['data-peek-sample'] = SAMPLE_LABEL;
  }
  return base;
}

/** 写真だけの節（人・店など）用 */
export async function peekPlain(src: ImageMetadata, alt: string, label: string, note: string, focus?: string, href = '') {
  const p = await peekImage(src);
  return {
    'data-peek-src': p.src,
    'data-peek-srcset': p.srcset,
    'data-peek-alt': alt,
    'data-peek-no': label,
    'data-peek-date': '',
    'data-peek-meta': '',
    'data-peek-title': '',
    'data-peek-sample': note,
    'data-peek-href': href,
    ...(focus ? { 'data-peek-focus': focus } : {}),
  } as Record<string, string>;
}
