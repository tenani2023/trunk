// @ts-check
import { defineConfig } from 'astro/config';

// Demo build: no `site` is set on purpose. Setting the production origin is part of
// the go-live checklist (see CONTENT_GUIDE.md), together with removing noindex.
export default defineConfig({
  output: 'static',
  trailingSlash: 'ignore',
  build: {
    inlineStylesheets: 'always',
  },
  image: {
    // Responsive images: Astro generates srcset/sizes and intrinsic aspect ratios.
    layout: 'constrained',
    responsiveStyles: true,
    objectFit: 'cover',
    objectPosition: 'center',
  },
  // R3: 旧URL（R2 のデモ事例・旧カテゴリ）を近い掲載へ案内（静的出力では meta refresh のページを生成）
  redirects: {
    '/works/bob': '/works/bob-window',
    '/works/grad-color': '/works/color-gradation',
    '/works/highlight': '/works/color-gradation',
    '/works/perm': '/works/perm-curl',
    '/works/mens-perm': '/works/category/perm',
    '/works/straight': '/works/straight-long',
    '/works/kids': '/styles',
    '/works/category/kids': '/styles',
  },
  devToolbar: { enabled: false },
  vite: {
    // 外出先からの確認用 Cloudflare Quick Tunnel（*.trycloudflare.com）を preview で受け付ける。
    preview: { allowedHosts: ['.trycloudflare.com'] },
  },
});
