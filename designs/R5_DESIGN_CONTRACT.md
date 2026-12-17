# R5 デザイン案の制作規約（全案共通）

指示書: `TRUNK_R5_BRIEF.md`（必読。特に §4 目指すもの、§6 避けるもの、§8 ファーストビュー、§10 動き、§11 下層、§13 反復、§14 画面、§15 評価）。
調査: `D:\Projects\お客さん\kan\docs\review\r5\research\core\ANALYSIS.md`（iLe・GALA・TRACE）、`...\research\refs\REFERENCES.md`（22件・原理・5方向）。キャプチャは同じフォルダ（Git 管理外の本体の作業ツリーにある。参照のみ。素材・文章・コードを写さない）。
写真: `src/data/media-r5.ts`（型付きカタログ。hero / style / staff / space / detail、映像は `videoR5`）、出典と制約は `docs/R5_PHOTO_SOURCES.md`。人物・髪型の整合は二の次でよい（本番で差し替え）。デザインの完成度が最優先。

## 構成
- 案は `designs/<id>/` に完全に独立（`astro.config.mjs` は `designConfig('<id>')`、`src/` に pages・layouts・components・styles、`public/`）。`designs/_starter/` が出発点。
- データは本体と共有: `@/data/*`（site・staff・menu・works・media-r5・r5）、`@/lib/works`、コンテンツ（施術事例18件・コラム3件）。`src/` 本体・`line/`・他の案のフォルダは変更しない。
- ビルド: `node scripts/designs.mjs build <id>` → `dist-designs/<id>/`。配信は `node scripts/proc.mjs start <id> -- node scripts/serve-static.mjs dist-designs/<id> {PORT}`（停止は `node scripts/proc.mjs stop <id>`）。
- 書体・ライブラリは導入済み（追加しない）: `@fontsource-variable/archivo`・`@fontsource/zen-kaku-gothic-new`・`@fontsource-variable/hanken-grotesk`・`@fontsource/libre-caslon-text`・`@fontsource/libre-caslon-display`・`@fontsource/zen-old-mincho`・`@fontsource/shippori-mincho-b1`・`@fontsource-variable/cormorant-garamond`・`@fontsource/ibm-plex-sans-jp`・`@fontsource/ibm-plex-mono`・`gsap`・`lenis`。和文は必要なウェイトだけ読み込む（重くしない）。
- `designs/<id>/design.json` に `{ "name": "...", "concept": "一行" }`（比較用の入口ページに出る）。

## 必ず作るページ（初回比較用）
`/`（トップ全体）・`/works`（施術事例一覧）・`/works/[slug]`（事例詳細＝第二のトップ）・`/staff`・`/staff/[id]`・`/journal/[slug]`（コラム詳細＝第二のトップ）・`/menu`（料金）。余裕があれば `/salon`・`/reserve`。リンク切れを作らない（作っていないページへはリンクしない）。

## 守ること（安全・正確さ。デザインより優先）
- 全ページ `noindex, nofollow`、`<html lang="ja">`。判読できるデモ表示（写真・店舗情報・料金は仮、予約は送信されない）。
- スタイルイメージには `SAMPLE_LABEL`（実際の施術例ではない）を判読できる形で。デモのスタッフ写真は実在のスタッフではない旨。施術前後の比較は作らない。実績・お客様の声・受賞などを作らない。
- 予約の入口は `reserveHref`（site.ts）。外部への送信・実予約はしない。
- JS が無くても本文・ナビ・予約導線が使える。`prefers-reduced-motion` で動きを止める。キーボード操作・フォーカス表示・alt。
- 速さ: 画像は `astro:assets`（`Image`/`Picture`、適切な `sizes`・`loading`）。最初の画面の写真は eager。映像は小さく・`playsinline muted`・ポスター画像つき・動き抑制で停止。
- 撮影・操作の目印: メニューを開くボタン `data-r5="menu-open"`、閉じるボタン `data-r5="menu-close"`、事例へのリンク `data-r5="work-link"`、スタッフ詳細へのリンク `data-r5="staff-link"`、予約の入口 `data-r5="reserve"`、主要ナビ `data-r5="nav"`。

## 作業環境の安全
プロセスを名前・パターンで止めない（フックが拒否する）。自分が起動したものだけ PID で（`scripts/proc.mjs`）。ポートは空きを使う。push・main・公開・外部接続・課金は禁止。

## 反復（§13）— 1回作って終わりにしない
実装 → ビルド → 配信 → 静止画（390×844 最重要、360・375×667・430×932・768・1024・1440×900・1920×1080、Chromium と WebKit）と操作動画（`node scripts/motion-capture.mjs <url> <out> --device both --frames`）→ **画像と動画を実際に開いて見る** → 参考サイトのキャプチャと並べる → 問題を挙げる → 直す → 撮り直す → 独立レビュー（Codex、既存認証: `codex exec --skip-git-repo-check --ephemeral -s read-only -i <img>… -o <out> - < prompt`。アートディレクター・タイポグラフィ・写真・UI/UX・モーション・フロントエンド・新規顧客・厳しい第三者の視点を分けて）→ 直す。少なくとも3周。改善前後を同条件で比べ、悪化したら戻す。
キャプチャは `docs/review/r5/designs/<id>/`（Git 管理外）に。

## 報告
最後に `designs/<id>/NOTES.md`（コンセプト、狙い、書体・色・格子・余白・動きの決まり、各ページの見せ場、反復の記録〔何を直し何を戻したか〕、独立レビューの要旨、長所・短所、未確認）を書いてコミット（`designs/<id>/**` だけ）。
