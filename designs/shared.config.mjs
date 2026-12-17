// R5: デザイン案ごとの Astro 設定を作る共通関数。
// 各案は designs/<id>/ に独立した src（pages・layouts・components・styles）を持ち、
// データ（src/data・src/lib）・コンテンツ（src/content）・写真（src/assets）はリポジトリ本体と共有する。
//   ビルド: node scripts/designs.mjs build <id>   → dist-designs/<id>/
//   設定:   designs/<id>/astro.config.mjs で `export default designConfig('<id>')`
import { defineConfig } from 'astro/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** @param {string} id  @param {import('astro').AstroUserConfig} [extra] */
export function designConfig(id, extra = {}) {
  return defineConfig({
    root: ROOT,
    srcDir: `./designs/${id}/src`,
    publicDir: `./designs/${id}/public`,
    outDir: `./dist-designs/${id}`,
    cacheDir: `./.astro-designs/${id}`,
    output: 'static',
    trailingSlash: 'ignore',
    build: { inlineStylesheets: 'auto' },
    image: { layout: 'constrained', responsiveStyles: true, objectFit: 'cover', objectPosition: 'center' },
    devToolbar: { enabled: false },
    ...extra,
    vite: {
      ...(extra.vite ?? {}),
      resolve: {
        ...(extra.vite?.resolve ?? {}),
        alias: {
          // '@/…' は本体の src（データ・コンテンツ・写真）。'~/…' はこの案の src。
          '@': path.join(ROOT, 'src'),
          '~': path.join(ROOT, 'designs', id, 'src'),
          ...(extra.vite?.resolve?.alias ?? {}),
        },
      },
    },
  });
}
