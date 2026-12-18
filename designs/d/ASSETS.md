# D案（QUIET LIGHT）で追加した素材の出典と利用条件

取得日: **2026-12-18**（全点） 取得元: **Pexels**（映像 6 本） アカウント・API キー・課金: なし（公開 URL から直接取得）

> **すべてデモ用の素材映像です。** TRUNK の施術・お客様・スタッフ・店舗ではありません。
> サイト上では「映像はイメージです（素材映像）」「TRUNK の施術ではありません」と表示し、人物が TRUNK を推奨している・TRUNK の施術だと読める使い方はしません。
> 写真は本体の `src/assets/photos/r5/`（出典は `docs/R5_PHOTO_SOURCES.md`）をそのまま使っています。

## 一覧（映像） — `designs/d/public/media/`（H.264・音声なし・メタデータ削除・グレースケール）

| 出力 | Pexels ID・元ページ | 制作者 | 元ファイル（取得 URL） | 加工 | 被写体メモ・制約 |
|---|---|---|---|---|---|
| hero-pc.mp4（1280×720・8 秒・約 1.6 MB） | 29256985 · [professional-haircutting-techniques-close-up](https://www.pexels.com/video/professional-haircutting-techniques-close-up-29256985/) | Michał Drewnicki（@michal-drewnicki-2068905765） | `https://videos.pexels.com/video-files/29256985/12623114_1920_1080_25fps.mp4` | 2〜10 秒、彩度 0、コントラスト +12% | 手元と髪のみ（顔なし）。トップの文字の窓・PC |
| hero-sp.mp4（540×960・8 秒・約 0.56 MB） | 6503142 · [hairdresser-cutting-hair-tips](https://www.pexels.com/video/hairdresser-cutting-hair-tips-6503142/) | Nadezhda Moryak（@nadezhda-moryak） | `https://videos.pexels.com/video-files/6503142/6503142-hd_1080_1920_30fps.mp4` | 12.5〜20.5 秒、彩度 0 | 手元と後ろ髪のみ（顔なし）。トップの文字の窓・SP |
| read-pc.mp4 / read-sp.mp4（960×540 / 640×360・6 秒・0.52 / 0.29 MB） | 7686503 · [close-up-video-of-a-hairdresser-cutting-hair](https://www.pexels.com/video/close-up-video-of-a-hairdresser-cutting-hair-7686503/) | ArtHouse Studio（@arthousestudio） | `https://videos.pexels.com/video-files/7686503/7686503-hd_1920_1080_24fps.mp4` | 4〜10 秒、彩度 0、キーフレーム 3 枚ごと（スクロールで時間を動かすため） | 手元のみ。工程「見る」 |
| cut-pc.mp4 / cut-sp.mp4（同上・0.90 / 0.46 MB） | 5450150 · [professional-hairstylist-cutting-customer-hairs](https://www.pexels.com/video/professional-hairstylist-cutting-customer-hairs-5450150/) | Gustavo Fring（@gustavo-fring） | `https://videos.pexels.com/video-files/5450150/5450150-hd_1920_1080_30fps.mp4` | 7〜13 秒、彩度 0、キーフレーム 3 枚ごと | 手元と頭頂のみ。工程「切る」 |
| dry-pc.mp4 / dry-sp.mp4（同上・0.82 / 0.42 MB） | 7575520 · [woman-having-her-hair-blow-dried](https://www.pexels.com/video/woman-having-her-hair-blow-dried-7575520/) | ArtHouse Studio（@arthousestudio） | `https://videos.pexels.com/video-files/7575520/7575520-hd_1920_1080_24fps.mp4` | 2〜8 秒、彩度 0、キーフレーム 3 枚ごと | 後頭部と髪のみ。工程「乾かす」 |
| line-pc.mp4 / line-sp.mp4（1280×720 / 640×360・6 秒・0.54 / 0.16 MB） | 7754865 · [woman-cutting-the-hair-of-the-client](https://www.pexels.com/video/woman-cutting-the-hair-of-the-client-7754865/) | RDNE Stock project（@rdne） | `https://videos.pexels.com/video-files/7754865/7754865-hd_1920_1080_30fps.mp4` | 6〜12 秒、彩度 0 | 施術者の顔は画面外。予約の章の背景 |

ポスター（静止画）は各映像の最初のコマ（`designs/d/src/assets/poster/`）。動き抑制・省データ・JS なしではポスターだけを表示する。
原本は `src/assets/photos/_raw/d7/`（Git 管理外）。

制約（Pexels License）: 素材そのものの再配布・販売をしない。人物を不快・不名誉に見せない（映像に文字や図形を描き込まない。文字の窓として切り取るのは画面の構成で、人物の顔には掛からない範囲）。人物が TRUNK を推奨している・TRUNK のスタッフや施術だと読める使い方をしない。本番では TRUNK 自身の映像に差し替える。

## 書体（`designs/d/public/type/`）

| ファイル | 書体 | ライセンス | 取得元 | 加工 |
|---|---|---|---|---|
| caslon-display.woff2 | Libre Caslon Display 400 | SIL Open Font License 1.1（© 2012 The Libre Caslon Display Authors） | `@fontsource/libre-caslon-display`（導入済み） | latin サブセットをそのまま |
| caslon-text.woff2 / caslon-italic.woff2 | Libre Caslon Text 400 / 400 Italic | SIL OFL 1.1（© 2012 The Libre Caslon Text Authors） | `@fontsource/libre-caslon-text`（導入済み） | latin サブセットをそのまま |
| shippori-500.woff2 | Shippori Mincho B1 500 | SIL OFL 1.1（© 2020 The Shippori Mincho Project Authors） | `@fontsource/shippori-mincho-b1`（導入済み） | この案で使う文字だけに結合・サブセット（`designs/d/tools/subset-shippori.py`） |

本文の和文はシステムのゴシック（ヒラギノ角ゴ／Noto Sans JP／游ゴシック）。外部 CDN からの読み込みはしない。
