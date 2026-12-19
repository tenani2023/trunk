# E案「HAND」— 追加素材の出典と制約

取得日: **2026-12-18** 取得元: **Pexels**（映像 2 本＋R5 の映像 1 本の再加工・アカウント不要・無料・クレジット表記不要）／**Google Fonts リポジトリ**（Klee One・SIL OFL 1.1）
課金・登録・API キーは使っていません。原本は Git に入れていません（映像の原本は `src/assets/photos/_raw/r7e/`、書体の原本は作業用の一時フォルダ。どちらも Git 管理外）。

## 映像（`designs/e/src/assets/video/`・ポスターは `designs/e/src/assets/poster/`）

形式は `docs/R5_PHOTO_SOURCES.md` の「一覧（映像）」と同じ。制約は全点 **D**（デモ限定／TRUNK の店舗・作品・スタッフではない／人物・店舗による推奨を示唆しない／素材単体で再配布しない／公開前に差し替え）。

| 出力 | Pexels ID・元ページ | 制作者 | 元ファイル（取得 URL） | 加工 | 被写体メモ |
|---|---|---|---|---|---|
| beams-pc.mp4（1600×900・約 7.9 秒・約 0.83 MB）／beams-sp.mp4（540×898・約 0.31 MB） | 8829753 · [woman-entering-a-hair-salon](https://www.pexels.com/video/woman-entering-a-hair-salon-8829753/) | 未確認（同じ撮影回の連番。Pexels のページで要確認） | `https://videos.pexels.com/video-files/8829753/8829753-uhd_3840_2160_25fps.mp4`（`https://www.pexels.com/download/video/8829753/` から） | 4.0〜7.2 秒（**人物が映らない区間だけ**）を 0.8 倍速にし、順再生＋逆再生でつないだループ。彩度 0.88・わずかに明るく。音声・メタデータ削除。SP は縦に切り出し | 木の梁と棚・ボトル・植物。人物なし（前後の人物の映る区間は使っていない）。**店舗ではない**（「空間イメージ（店舗ではありません）」と表示） |
| shears-pc.mp4（1600×900・約 0.92 MB）／shears-sp.mp4（640×576・約 0.23 MB） | 8829764 · https://www.pexels.com/video/8829764/ | 未確認（8829753 と同じ撮影回の連番） | `https://videos.pexels.com/video-files/8829764/8829764-uhd_3840_2160_25fps.mp4` | 0〜4.2 秒を 0.83 倍速、順＋逆のループ。彩度 0.88。音声・メタデータ削除 | タオルの上のカット用ハサミ 3 本。人物なし（奥のぼけた影のみ）。「イメージ映像」と表示 |

| flip-pc.mp4（1280×720・約 10.6 秒・約 0.66 MB）／flip-sp.mp4（480×720・約 0.38 MB） | 4587909 · [a-woman-with-her-hair-flying-in-the-wind](https://www.pexels.com/video/a-woman-with-her-hair-flying-in-the-wind-4587909/)（R5 で取得済みの原本を再加工） | Ketut Subiyanto（@ketut-subiyanto） | `src/assets/photos/_raw/r5/video/4587909-hd_1920_1080_25fps.mp4`（R5 と同じ） | R5 と同じ 0〜2.72 秒（**顔が見える前まで**）を 0.5 倍速＋フレーム補間、順＋逆のループ。少し明るく・暖かく。SP は中央を縦に切り出し | 後ろ姿と、ふり上げた髪で顔は隠れたまま。線とキャラクターは顔に描かない（キャラクターは画面の下のふちに立つ） |

- 再生：`muted playsinline loop`、ポスター画像つき。画面に近づいてから読み込み（`rootMargin 300px`）、画面外では停止。動き抑制・省データではポスターのみ。
- SP のトップ初回転送（実測・390×844・DPR2）：約 1.6 MB（映像 1 本を含む）。

## 書体

| ファイル | 書体・作者 | ライセンス | 取得元 | 加工 |
|---|---|---|---|---|
| `designs/e/src/fonts/hand.woff2`（約 205 KB） | Klee One SemiBold（Fontworks・The Klee Project Authors） | SIL Open Font License 1.1（再配布・改変・サブセット化可。書体名 "Klee One" を改変版の名前として名乗らないため、CSS では `TrunkHand` という別名で読み込む） | `https://github.com/google/fonts/raw/main/ofl/kleeone/KleeOne-SemiBold.ttf`（OFL.txt 同梱を確認） | `designs/e/tools/subset-hand.py` でサブセット化（この案のソース・共有データ・コンテンツに出る文字＋ASCII・かな・約物）。文言を変えたら再実行 |

本文の Zen Kaku Gothic New・欧文の Instrument Serif は導入済みの `@fontsource`（OFL）を使用。

## 写真

追加の写真はなし。すべて `src/assets/photos/r5/`（`docs/R5_PHOTO_SOURCES.md`）。人物の顔には線を描かない（ヒーローの線は後ろ姿の髪とシャツの上だけ。スタッフ・事例の写真には線を重ねず、見立ての図は写真の外に描く）。
