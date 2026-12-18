import type { ImageMetadata } from 'astro';
import { getImage } from 'astro:assets';

/** WebGL の差し替え用（ホバーで追従する写真・LOOK の切り替え）に、1 枚の URL を作る */
export async function texUrl(src: ImageMetadata, w = 720, quality = 72): Promise<string> {
  const r = await getImage({ src, width: Math.min(w, src.width), format: 'webp', quality });
  return r.src;
}
