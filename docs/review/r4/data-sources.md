# R4-C データ取得・生成機能の実装状況（2026-12-18）

区分: **実取得**（いま実データを読んでいる）／**実装済み・未接続（認証待ち）**（本物の要求の形で実装し、ローカルの模擬サーバーで試験済み。認証情報・承認が無いので無効）／**固定例のみ**／**未実装**。
試験はすべて `pnpm line:test`（外部への接続なし。模擬サーバーは 127.0.0.1・ポート0）。

| # | 機能 | 状態 | 何を使っているか（いま） | 実接続に必要なもの | 実装・試験 |
|---|---|---|---|---|---|
| 1 | 過去の施術事例からの知見抽出 | **実取得** | `src/content/works/*.md`（12件。すべて `kind: sample`＝スタイルイメージ）＋公開中の LINE 事例（デモ反映＝`isDemo`）。話題（施術・悩み）ごとの件数・担当・組み合わせ・原文の引用（出どころの事例リンクつき）。**実例（`kind: case` かつ `isDemo` でない）は0件**のため、記事の材料に使える引用はまだ無い（スタイルイメージ・デモは材料にしない） | 実際の施術事例（掲載許可つき）が LINE から公開されること | `line/core/content/insights.mjs`・`content.test.mjs` |
| 2 | 既存コラムとの検索意図の重複判定 | **実取得** | `src/content/journal/*.md`（3件）＋公開中の LINE コラム。正規化（NFKC・ひらがな化）＋髪の用語の同義語表＋問いの型・否定＋文字2-gram → same／related／new と理由 | なし（同義語表は運用で追加） | `intent.mjs`・`text.mjs`・紛らわしい12組の試験 |
| 3 | スタッフの相談メモ | **実取得**（LINE の模擬画面から記録）／固定例も併用 | LINE「相談メモ」→ 話題 → 一言（2タップ＋1入力）。名前・電話・メール・住所・LINE ID・生年月日・年齢を保存前に伏せ、`.private/line.sqlite` の `consult_memos` へ。話題・期間（直近28日／前28日）で集計し、同じ意図の問いをまとめて数える。コラム候補の根拠（「LINEの相談メモ」と表示）。`line/fixtures/consult-notes.test.json` の固定例（「テストデータ」と表示）も残している | 実 LINE チャネル（スタッフ専用）での運用開始。固定例を外すかの判断 | `memos.mjs`・`flows/memo.mjs`・`content.test.mjs` |
| 4 | 外部美容情報の取得と出典管理 | **実装済み・未接続（既定で無効）** | 取得なし。`line/config/external-sources.json` は `enabled: false`・許可リスト空。候補の「公開情報」は固定例（テストデータ）のまま | 発行元ごとの利用条件の確認・店の承認 → 許可リスト（origin・パス・発行元名・利用条件の注記）と `enabled: true`。`node line/tools/fetch-external.mjs <URL>` | `adapters/external-fetcher.mjs`（許可リスト・robots.txt・間隔・Crawl-delay・時間切れ・大きさ・Content-Type・転送先の再確認・題名/日付/要約の取り出し・命令文らしきものの隔離・出典台帳 `source_registry`）・`adapters.test.mjs` |
| 5 | Search Console の検索データ | **実装済み・未接続（認証待ち）** ＋ エクスポートの取り込み（実装済み） | 候補の検索の根拠は固定例（テストデータ）。API クライアント: `searchanalytics.query`（query／page・期間・rowLimit/startRow のページ送り・dataState）、サービスアカウントの JWT（RS256）かアクセストークン | `TRUNK_GSC_ENABLED=1`・`TRUNK_GSC_SITE_URL`・`TRUNK_GOOGLE_CREDENTIALS`（サービスアカウントの鍵のパス。Search Console にそのアカウントを閲覧者として追加）→ `node line/tools/fetch-metrics.mjs` で `.private/metrics/search-console/evidence.json` | `adapters/search-console.mjs`・`google-auth.mjs`・`tools/fetch-metrics.mjs`・`core/sources.mjs`（CSV/JSON の取り込み） |
| 6 | GA4 のアクセスデータ | **実装済み・未接続（認証待ち）** ＋ エクスポートの取り込み（実装済み） | 既定は**欠測**（0 にしない）。API クライアント: `runReport`（pagePath・screenPageViews・sessions・期間・offset/rowCount のページ送り） | `TRUNK_GA4_ENABLED=1`・`TRUNK_GA4_PROPERTY_ID`・認証情報（同上。GA4 のプロパティに閲覧者として追加）→ `fetch-metrics.mjs` | `adapters/ga4.mjs`・`adapters.test.mjs` |
| 7 | 新規記事か既存記事の更新か | **実取得**（判定）／成績は欠測 | 意図の重複（#2）＋既存ページの成績（#5・#6。欠測なら「欠測（0 とはみなさない）」と理由に書く）＋記事の新しさ（1年以上→優先、60日以内→急がない） | #5・#6 の接続 | `decision.mjs`（候補の `decision` に理由） |
| 8 | 担当美容師への適応型の追加質問 | **実装済み**（ローカルで動作） | 候補の材料（相談メモの答え・条件・お手入れ、事例の判断、実例の知見、既存記事）に足りない項目だけ。最大3問（`LINE_FOLLOWUP_MAX`）・飛ばせる | 実 LINE での運用 | `followup.mjs`・`flows/column.mjs` |
| 9 | コラムと事例・料金・スタッフの関連付け | **実装済み** | 材料の事例・同じ施術と悩みの実例（デモ・スタイルイメージは材料・既存の関連のときだけ）・料金表（`src/data/menu.ts`）に実在する品名・答えた担当（既存の手書き記事は元の執筆者）。frontmatter の `relatedWorks`・`relatedMenu`・`authorId` と理由 `relationReasons`。確認者は自動で付けない | なし | `linking.mjs`・`src/content.config.ts`（`relationReasons` 任意） |
| 10 | AI 生成記事の品質評価 | **実装済み**（規則だけ・決定的） | 入力にたどれない文（入力と同じ文・つなぎの語の書き足しだけを認める。実 AI の言い換えは止まるので、接続時に扱いを決める）・入力に無い数字・医療の断定・言い切り・地名の機械的な挿入（題名・小見出し・「草津で人気の」・本文で2回以上）・既存記事との重複 → 掲載を止める。読みやすさ（問いの形の小見出し・長い文）は点数だけ。確認画面に表示 | 実 AI 接続後、同じ評価を実際の生成文で実施（文章の質は未評価） | `quality.mjs`・`flows/manage.mjs` |
| — | 生成数の上限（大量生成をしない） | **実装済み** | 直近7日の下書きの生成数（全員で）が上限（既定5・`LINE_MAX_DRAFTS_PER_WEEK`）なら作らず、入力を下書きに保存 | なし | `quality.mjs`（`GenerationLimiter`） |
| — | 文章の AI | **未接続（模擬）** | `MockAiWriter`（入力の並べ替えだけ） | 実モデルの接続と承認（画像は渡さない） | `core/ai.mjs` |

## 実接続の前に決めること・残っていること

- Search Console・GA4: サービスアカウントの作成と権限付与（閲覧者）、鍵の保管場所（環境変数で渡す。リポジトリ・`.private/secrets.json` に置かない）、取得の頻度（例: 週1回 `fetch-metrics.mjs`）。実際のエクスポートの見出し（CSV）の確認。
- 外部情報: 発行元の選定・利用条件（引用の範囲）の確認・許可リストの作成と承認。取得した要約を記事に引用するときの出典の書式（`SourceRegistry.citation`）。いまは候補の手がかりにだけ使い、本文には入れない。
- 相談メモ: 固定例（テストデータ）を候補から外す時期。メモの保管期間。
- 実 AI: 品質評価（#10）を実際の生成文で確かめる。入力にたどれない文が多い場合の扱い（プロンプト・生成の作り直し）。
- 地名: 店の案内（予約・アクセス）の節を記事に付けるときは、その節を `cta: true` として評価する（地名はそこだけ）。
