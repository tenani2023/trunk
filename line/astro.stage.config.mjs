/**
 * デモ反映（.private/stage）専用のビルド設定。公開サイトの astro.config.mjs をそのまま使い、
 * 置き場所だけを非公開領域に分ける:
 *   root     = .private/stage-root（--root で指定。ここに .astro/ ができる。tsconfig はリポジトリのものを継承）
 *   srcDir   = リポジトリの src（ページ・部品・スタイルは公開サイトと同一）
 *   cacheDir = .private/astro-cache（コンテンツのデータストアと画像キャッシュ）
 *   出力     = --outDir の .private/demo-dist
 * コンテンツは TRUNK_CONTENT_ROOT（root からの相対パス）で .private/stage を読む（src/content.config.ts 参照）。
 * これでリポジトリの .astro/・node_modules/.astro・dist/ には書き込まない。
 */
import { fileURLToPath } from 'node:url';
import base from '../astro.config.mjs';

const repo = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));

export default {
  ...base,
  srcDir: repo('src/'),
  publicDir: repo('public/'),
  cacheDir: process.env.TRUNK_STAGE_CACHE_DIR ?? repo('.private/astro-cache/'),
};
