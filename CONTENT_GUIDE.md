# CONTENT_GUIDE — 実情報への差し替えガイド

このデモは「実情報の差し替え前まで完成した状態」です。
文章・スタッフ・料金・画像・リンクは **`src/data/` と `src/assets/photos/` に集約** されており、ページのコード（`src/pages/`、`src/components/`）を書き換える必要はありません。

## 1. 差し替えファイル一覧

| ファイル | 内容 | 差し替え項目 |
|---|---|---|
| `src/data/site.ts` | 店名・コピー・住所・営業時間・電話・予約URL・SNS・支払い方法 | `brand.tagline` / `brand.lead` / `brand.concept`、`location.*`、`hours.*`、`contact.*` |
| `src/data/staff.ts` | スタッフ4人 | `name` / `kana` / `nameEn` / `role` / `tagline` / `bio` / `specialties` / `nominatable` / `image` / `styleIds` / `isDemo` |
| `src/data/menu.ts` | メニューと料金 | `menu[]` の `items`、`menuNotes`、`menuStatus` |
| `src/data/works.ts` | 施術・髪型・悩みの分類（事例とコラムで共通） | `treatments`（実メニューに合わせて編集）/ `hairstyles` / `concerns` |
| `src/content/works/*.md` | 施術事例・スタイルイメージ（1件1ファイル） | §7 |
| `src/content/journal/*.md` | コラム（1本1ファイル） | §8 |
| `src/data/media.ts` | 画像の参照・alt・比率・焦点 | 各キーの `src` import 先、`alt`、`focus`、`status` |
| `src/assets/photos/*.jpg` | 写真本体 | 同名ファイルを上書きすれば `media.ts` の変更も最小で済む |
| `scripts/subset-font.py` / `scripts/build-fonts-css.mjs` | 日本語フォントのサブセット生成 | 差し替え後の `pnpm build` で自動再生成。手動は `pnpm fonts` |
| `src/components/Logo.astro` | 仮ロゴ（文字） | 正式ロゴのSVGに中身を置き換える。使用箇所は変更不要 |
| `public/favicon.svg` | ファビコン | 正式ロゴ由来のものに差し替え |

### `status` / `isDemo` の意味

- `site.ts` の各項目は `{ value, status: 'demo' | 'confirmed' }`。**店舗が確認した値を入れたら `status: 'confirmed'` にする。**
- `staff.ts` / `styles.ts` の `isDemo: true` は「デモプロフィール」「素材写真」の表示を出す。実スタッフ・実施術例に差し替えたら `false` に。
- `media.ts` の `status: 'demo'` は素材写真。実写真に置き換えたら `'final'` に。
- `menu.ts` の `menuStatus` を `'confirmed'` にすると「仮の金額」注記が消える。

`site.ts` の `getProductionBlockers()` が **未確認項目を列挙** します。これが空になるまで、全ページに `noindex` と DEMO 表示が付きます。フラグ1つで外れる仕組みにはしていません。

## 2. 必要な写真と推奨画角

すべて `src/assets/photos/` に JPEG で置く（長辺 2000〜2400px、sRGB）。ビルド時に AVIF/WebP と srcset を自動生成します。`public/` に置いても最適化されません。

| ファイル名 | 用途 | 比率 | 推奨 |
|---|---|---|---|
| `hero-sp.jpg` | 表紙（スマホ） | 9:16 | **髪型・毛先・質感が主題**の縦位置。下 1/4 は墨色の帯に文字が載るので、髪の毛先は上 3/4 に収める。自然光 |
| `hero-split.jpg` | 表紙（PC） | 4:5 | 同じ撮影の縦位置。画面右 56% に全高で置く。頭頂〜肩まで入れ、顔を左右中央より右に |
| `hero-pc.jpg` | 予備（横位置） | 16:10 | 横位置が必要になった場合。被写体を右に、左に余白 |
| `src/assets/works/*.jpg` | 施術事例（`src/content/works/*.md` から参照） | 4:5 | 仕上がりの正面・横・後ろ・毛先の寄り。施術前は**同じ椅子・高さ・角度・光**で |
| `staff-01..04.jpg` | スタッフ4人 | 4:5 | **4人とも同じ場所（淡い無地の壁）・柔らかい光・胸上の同じ距離で撮る。強い日差しの影を避ける**。頭の幅が枠の40〜45%、目線が枠の上から35〜45%に来るように。上半身、頭上に少し余白 |
| `salon-main.jpg` / `salon-main-wide.jpg` | 内観メイン | 4:5 / 16:10 | セット面と窓の光。人物なしでも可 |
| `salon-detail.jpg` | 内観ディテール | 4:3 | 道具・棚・植物など |
| `salon-products.jpg` | プロダクト | 4:5 | 鏡前や棚 |

写真を差し替えたら `src/data/media.ts` の `alt`（内容説明）と、必要なら `focus`（トリミング時に残す位置。`"50% 30%"` = 横中央・上寄り）を調整してください。素材写真の原本（`_raw/`）と `scripts/process-photos.mjs` は実写真に置き換わった時点で不要です。

## 3. 予約先の設定

`src/data/site.ts`

```ts
export const contact = {
  reserveUrl: 'https://…',   // 外部予約サービス or 自社予約のURL。設定すると全「予約する」がここへ（別タブ）
  phone: '0X-XXXX-XXXX',     // tel: リンクを有効化。null のあいだはリンクにならない
  instagramUrl: '…' | null,
  ...
}
```

- `reserveUrl` が `null` のあいだは、全「予約する」が `/reserve`（予約案内）へ行きます。予約案内の窓口は LINE・Instagram・電話・ホットペッパーの4つで、`contact.lineUrl` / `instagramUrl` / `phone` / `hotpepperUrl` を入れた窓口だけボタンが有効になります（未設定は「準備中」表示）。ホットペッパーを主窓口にするなら `reserveUrl` にも同じURLを入れると、全「予約する」が直接そこへ飛びます。
- LINE・ホットペッパー等、特定サービスは前提にしていません。URLならどれでも可。
- `location.mapUrl` に地図URL（Google Maps の共有リンク等）を入れると、サロンページの地図枠がリンクになります。未確定の住所から地図を生成しないため、デモでは `null` です。

## 4. ロゴ

`src/components/Logo.astro` の中身を SVG に置き換えてください。`size` prop（font-size）を受け取っているので、SVG の場合は `height: var(--logo-size)` で高さに読み替えると全箇所のサイズ指定がそのまま使えます。ヘッダー 24px、ヒーロー約 88〜220px、フッター 72〜168px で使用中。

## 5. 公開前チェックリスト

- [ ] `site.ts` の全項目が `status: 'confirmed'`、`reserveUrl` 設定済み → `getProductionBlockers()` が空
- [ ] `media.ts` の全画像が `status: 'final'`（素材写真が残っていない）
- [ ] `staff.ts` / `styles.ts` の `isDemo: false`、`menu.ts` の `menuStatus: 'confirmed'`
- [ ] 実スタッフ・お客様の写真は掲載許諾を得ている（施術例はお客様の同意）
- [ ] 料金は税込で、「〜」の意味と追加料金の注記が実態と一致
- [ ] `astro.config.mjs` に `site: 'https://…'`（本番オリジン）を設定
- [ ] `noindex` が外れていることを `pnpm build` 後の `dist/index.html` で確認（`isDemo` が false なら自動で外れます）
- [ ] 構造化データ（LocalBusiness）は現在入れていない。必要なら実情報確定後に `BaseLayout.astro` へ追加
- [ ] フォントのライセンス確認（Instrument Serif / Noto Sans JP: SIL OFL 1.1、同梱可。`tools/fonts/OFL-NotoSansJP.txt`）
- [ ] 文章・名前・料金の差し替え後に `pnpm build` を実行し、日本語フォントのサブセット（`public/fonts/noto-sans-jp.<hash>.woff2`）が再生成されていることを確認（未再生成だと新しい漢字だけシステム書体になる）
- [ ] 本番ホスティングで `/fonts/*.woff2` と `/_astro/*` に長期キャッシュ（`Cache-Control: public, max-age=31536000, immutable`）を設定
- [ ] `pnpm check` / `pnpm build` / `pnpm test:e2e` / `pnpm verify:links` がすべて通る
- [ ] 実機（iPhone Safari / Android Chrome）で予約導線・下部バー・メニューを確認（このデモでは未実施）

## 6. 差し替えの動作確認（実施済み）

`scripts/swap-test.mjs` で、別の仮データ（店名・住所・料金・スタッフ名・予約URL・写真1点）に一時的に差し替えてビルドし、ページのコードを触らずに反映されることを確認しています。実行: `node scripts/swap-test.mjs`（終了後に自動で元へ戻します）。

## 7. 施術事例（Works）— R3 の形式

ふだんの投稿は **スタッフ用LINE**（`line/README.md`）から行い、公開済みの事例だけがこの形式の Markdown になります。手で書く場合も同じ形式です。1件 = 1ファイル、URL は `/works/<ファイル名>`（正規URLは1つ）。

```md
---
title: 結べる長さを残して、首もとは軽く      # 髪型と施術が伝わる見出し
kind: case            # case = 実際の施術例（掲載許諾済み） / sample = スタイルイメージ（素材写真）
treatments: [cut, color]   # 複数可・先頭が主施術（cut/color/bleach/straight/perm/treatment/spa/other）
hairstyle: bob        # short/bob/medium/long/mens/kids
concerns: [frizz, time]    # frizz/damage/time/length/volume/tone/gray
date: 2027-01-10
staffId: aoi
lead: 1〜2文の要約（一覧・説明文に使う）
photos:               # 仕上がり（先頭が表紙）。正面・横・後ろ・寄りなど
  - src: ../../assets/works/xxx-front.jpg
    alt: 写真の説明
    angle: front
before:               # 任意。本人が「同じお客様・同じ施術」と確認したペアのみ
  src: ../../assets/works/xxx-before.jpg
  alt: 施術前の説明
  sameAngle: true     # 同じ角度ならスライダーも使える
  pairConfirmed: true # false のままだと表示されない
request: 一番のご希望（担当が聞き取った内容）
judgment: 今回いちばん工夫したこと
finish: 仕上がり
care: お手入れ
menu: [カット, カラー（全体）]
approvedPrice: { price: 14850, from: true }   # 担当が承認した金額。不明なら書かない（表示されない）
exposure: face        # face / face-hidden / back-only（同意記録そのものは非公開のDBにある）
isDemo: false
---
```

- **施術前の写真を、別のお客様・生成画像・加工した写真で代用しない。** 送信順から前後を推測しない。
- トップの「今月の一例」は `pick: 1..3` の手動選出が優先。実例（`kind: case`）が1件でもあれば実例だけを出し、無い間は「スタイルイメージ」特集になる。
- `/styles`（髪型から探す）は事例の索引で、本文は詳細ページにだけ置く（同じ文章を二重に載せない）。
- 施術カテゴリのページ（`/works/category/<施術>`）は掲載がある施術だけ生成される。

## 8. コラム（Journal）

`src/content/journal/<slug>.md`。読者の問いをタイトルにし、冒頭に短い答えを置く。

```md
---
title: 前髪だけの縮毛矯正と全体施術、どう選ぶ？
answer: 冒頭の短い答え（2文程度）
topics: [straight, concern]     # 施術 + concern / season / homecare
date: 2027-01-12
authorId: rin                   # 書いた人
reviewerId: aoi                 # 実際に読んで確認した人だけ（任意）
relatedWorks: [straight-long]
relatedMenu: [縮毛矯正]
isDemo: false
---
本文（判断が分かれる条件 → 実例 → 手入れ → 相談の前に）
```

医療的な断定、架空の体験談、読んでいない人の監修名は書かない。見出しの型や文字数、地名の回数は機械的に揃えない。

## 9. 公開前の追加チェック（R3）

- [ ] `src/content/works` / `journal` に `isDemo: true` が残っていない（一覧・コラムは1件でも残ると noindex のまま）
- [ ] スタイルイメージ（`kind: sample`）を実際の施術例に置き換えた／残すなら表示のままでよいか確認
- [ ] 実際の事例の写真はお客様の掲載許諾済み（未成年は保護者の確認）・位置情報などのメタデータ除去済み
- [ ] `site.ts` の店舗情報と Google ビジネスプロフィールの表記（店名・住所・電話・営業時間）が一致
- [ ] `astro.config.mjs` の `site` を設定 → canonical・OGP・sitemap.xml・robots.txt（許可）が出る。**noindex の解除は自動では起きない**（`productionBlockers` が空、かつ各コンテンツの isDemo が false のときだけ）
- [ ] 構造化データ（HairSalon / Article / BreadcrumbList）は確認済みの情報だけで出る。表示内容と一致しているか
- [ ] 計測（`src/data/analytics.ts`）は所有者の承認後に `enabled: true`。顧客情報・LINE ID を送らない
- [ ] 予約先（`contact.*`）は実際に使うものだけ設定。お客様向け LINE とスタッフ用投稿 LINE を混同しない
- [ ] `showDemoNotes` とデモ帯の扱いを決める（実情報に置き換わるまで表示を維持）
