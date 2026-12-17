# TRUNK — 作業規則（エージェント・人とも）

美容室 TRUNK のブランドサイト（Astro・`src/`）と、スタッフ用 LINE 投稿（`line/`・ローカル模擬）。
現行の指示書は最新の `TRUNK_R*.md`、設計の決定は `DESIGN.md`、LINE は `line/README.md`。

## 作業環境の安全（R4 で追加。最優先）
- **プロセスを名前・イメージ名・パターンで止めない。** `taskkill /IM`、`Stop-Process -Name`、`… | Stop-Process`、`pkill`、`killall`、`wmic … delete` は禁止。
  この PC では他のプロジェクト・エディタ・Docker も Node を使っている（R3-F1 で `taskkill //F //IM node.exe` が全 Node を止めた事故あり）。
  `.claude/settings.json` のフック（`scripts/guard-kill.mjs`）がこれらを実行前に拒否する。
- **このプロジェクトが起動するサーバーは `scripts/proc.mjs` 経由で起動・停止する。** PID・コマンドライン・ポートを `.private/run/` に記録し、
  停止は記録した PID が自分のものだと確かめてからだけ行う。
  - `node scripts/proc.mjs start site -- node scripts/serve-static.mjs dist {PORT}`（`{PORT}` は空きポートに置換）
  - `node scripts/proc.mjs list` ／ `node scripts/proc.mjs stop site` ／ `node scripts/proc.mjs stop-all`
- **ポートが使用中なら、別の空きポートを使う。** 使用中のプロセスを止めて空けない。`line/` のサーバーも自動で次の空きポートへ移る。
- テストが子プロセスを起動するときは、その PID を保持して `finally` で PID 指定で止める。ハングしたら、自分が起動した PID だけを止める。
- 他のプロジェクトのファイル・ポート・Docker コンテナ・開発環境に触れない。作業ディレクトリは `D:\Projects\お客さん\kan`（と比較用の `kan_baseline`・`kan_r3`）だけ。

## 禁止（承認まで）
- push・main への反映・公開・公開停止・Pages 設定変更・課金・新規契約。`main` への push は GitHub Pages に自動公開される。
- 実 LINE・実 AI・実計測（Search Console / GA4）・実際の外部情報取得への接続。実予約の送信。実顧客データの使用。
- 別人の写真を施術前後として並べること。実績・お客様の声・施術前の状態の創作。

## 非公開データ
- `.private/`（DB・原本・同意記録・下書き・鍵・プロセス記録）は Git 管理外。公開リポジトリに入れない。

## 検証
- `pnpm check` ／ `pnpm build` ／ `pnpm test:e2e` ／ `pnpm line:test` ／ `node scripts/seo-audit.mjs` ／ `node scripts/verify-links.mjs` ／ `node scripts/price-audit.mjs`
- 提出用の画像・動画は `node scripts/review-capture.mjs`（最終コミットと同一のビルドから撮る。R4）。
