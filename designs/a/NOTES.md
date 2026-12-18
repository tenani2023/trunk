# A — LIQUID「髪は流れる」（R6・ゼロから作り直し）

R5 版（FASHION / LOOKBOOK）はタグ `r5-pub1` に保全。R6 で構成・見た目・動きをすべて作り直した。ルーティング（/works/<slug>/ など）は同じ。

## コンセプト（一言）
**サイトのすべての写真で、髪が流れ続けている。** 写真は WebGL（ogl）の板として描かれ、毛先が風になびくように揺れ、触れると流れ、スクロールの速さで流れ、
LOOK から LOOK へは液体のように溶けて替わる。墨の夜の水面に、写真と一筋の光だけが浮かぶ世界観。

## シグネチャー体験
1. **流れる写真**（全ページ・全写真）: フローノイズの変位（下ほど大きい＝毛先、顔のあたりの楕円は 12% に抑える＝髪だけが流れる）、
   ポインタ／タッチのフローマップで髪を「なでる」、艶の光が流れに沿って渡る。RGB のずれは速く動いたとき（カルーセル・切り替え）だけ。
2. **LOOKBOOK の無限 WebGL カルーセル**: ドラッグ／スワイプ／横ホイールで回り、速度で板が弓なりに湾曲・傾き・RGB がずれる。
   タップでその写真が詳細ページの写真の枠（SP は 4:5 で写真全体、PC は全画面）へ広がり、そのまま詳細ページの写真になる（共有要素。遷移中に詳細の写真を先読み）。
3. **オープニング**: 黒 → 実際の読み込み（ヒーローの写真・書体）に連動する一筋の光の線 → その線が裂け目になって写真が上下に開く → 巨大な TRUNK が一字ずつ伸びながら立ち上がる。
   初回 1.5〜2.5 秒、2 回目以降は短縮、クリックで飛ばせる。写真の板が用意できるまで線を保つ（黒の待ち時間を作らない）。
4. **風を当てる**（ヒーロー・LOOK 詳細）: 丸いボタンを長押しすると髪に風が当たり、毛先が横へ流れる。押している間「画像の演出」と明示。実写の短い動画が LOOK ごとに届けば差し替えられる。

## 主要な動き（役割を固定した文法）
| 役割 | 動き |
|---|---|
| 写真が現れる | 墨から液体の縁で溶け出す（ノイズのしきい値＋細い光の縁） |
| 映像・主役の写真が開く | 一筋の光の裂け目から上下へ（オープニング・髪が振れる映像・窓の光の映像・詳細の写真） |
| 写真が替わる | 液体ディゾルブ（溶ける途中で流れが強まる）: ヒーローの LOOK（6 秒ごと）、長さの写真、追従写真 |
| 詳細を開く | 写真が広がる（共有要素） |
| ページを移る | 墨が満ちて移り、新しいページで引く（WebGL。白い瞬きなし。bfcache から戻ったら即座に消す） |
| 見出し | 水面から浮かぶ（字の分割・行マスク） |
| 読む文 | スクロールで一字ずつ光が灯る（scrub） |
| 表の行 | 左から拭う（料金・営業情報） |
| 紙の場面 | 墨から紙色へ液体の縁で満ちる（WebGL の単色の板。「人」の節） |
- ヒーロー: ピン留め（sticky）。スクロールで写真が沈み（暗く・拡大・流れが強く）、TRUNK の各字が違う速さで伸びて溶け、次の節がかぶさって上がる。
- Lenis の慣性スクロール＋ScrollTrigger。カスタムカーソル（VIEW / DRAG / READ / NEXT、スクロール中も下の要素で更新）、主要ボタンだけ磁力。
- 目次: ボタンの位置から墨の円が広がって開き、項目が行マスクで流れ込む。Esc・閉じる・リンクで閉じ、本文は inert。
- 長さで選ぶ: 右の固定写真が、ホバー（PC）または中央の行（SP）の写真へ溶ける。コラム・料金表・一覧の索引は、ホバーで写真が追従（WebGL、移動方向に傾く）。

## 構成（トップ）
オープニング → ヒーロー（LOOK が溶けて替わる・巨大 TRUNK・風を当てる）→ 流れ（字に光が灯る文・髪が振れる映像）→ LOOKBOOK（カルーセル）
→ 人（紙の場面。4 人の「こんなときに」・得意なこと・担当 LOOK・指名して予約）→ 長さで選ぶ → 料金 → コラム → サロン（光の裂け目から窓の光・空間の写真）→ 予約（フッター）。

## 決まり
- 色: 墨 `#0a0908`／骨色 `#efe9df`（100・72・58%）／光 `#f4dcb4`（光の縁・選択中の線だけ）／紙 `#ebe5da`（人の節だけ）。有彩色は写真だけ。
- 書体: しっぽり明朝 B1 500（見出し・問い・名前）、Zen Kaku Gothic New 400（本文）、Archivo Variable（LOOK 番号・ラベル）、巨大な TRUNK は Archivo 幅62%・800 の SVG パス（一字ずつ g）。
  和文はサイトで使う字だけに削った 1 ファイル（`tools/subset-jp.py`。文章を変えたら再実行）。見出しは文節（auto-phrase）と、要所は明示の改行単位（`.nw`）。
- 品質: transform／opacity／WebGL のみ。WebGL は画面外の板を描かず、何も見えないフレームは描画しない。タブ非表示で止める。DPR 上限 2（SP 1.75）。
  WebGL 失敗・コンテキスト喪失では DOM の画像のまま。`prefers-reduced-motion` では Lenis・WebGL・分割・遷移を起動しない静的版（目次・絞り込みは動く）。
  JS なしでも本文・目次（:target）・予約導線・カルーセル（横スクロール）が使える。保険として遷移の幕・オープニングは 2.6 秒で必ず上がる。
- 予約の引き継ぎ: LOOK 詳細 → `/reserve?look=04`、スタッフ詳細 → `/reserve?staff=aoi` で「選んだスタイル／指名」を表示（送信はしない）。
- 安全: 全ページ noindex、上端の控えめなデモ表示とフッターの注記、写真の「スタイルイメージ／店舗ではありません／実在のスタッフではありません」。実績・声・施術記録は作っていない。

## 参考と取り入れた技法（真似ではなく技法の理解）
- Codrops「Mouse Flowmap Deformation with OGL」https://tympanus.net/codrops/2019/09/25/mouse-flowmap-deformation-with-ogl/ — ポインタの速度場（ogl Flowmap）で UV をずらす。→ 髪を「なでる」に限定して使用。
- Codrops「Creating an Infinite Circular Gallery using WebGL with OGL and GLSL Shaders」https://tympanus.net/codrops/2021/02/23/creating-an-infinite-circular-gallery-using-webgl-with-ogl-and-glsl-shaders/ — 無限ループと板の湾曲。→ DOM のリンクを並べ、板はそれに付いて描く方式にして、JS なし・キーボードでも使えるように。
- Codrops「Creating Wavy Infinite Carousels in React Three Fiber with GLSL Shaders」https://tympanus.net/codrops/2025/11/26/creating-wavy-infinite-carousels-in-react-three-fiber-with-glsl-shaders/ — 速度を uniform にして板を変形。→ 速度で弓なり・傾き。
- Codrops「An Infinite Carousel of Cloth Posters with WebGPU」https://tympanus.net/codrops/2026/11/17/cloth-posters-webgpu/ — 速いときだけ色を分ける。→ RGB のずれを速度のときだけに。
- Awwwards Inspiration「Shader Transition」https://www.awwwards.com/inspiration/shader-transition ／「Mask transition with smoke effect - Gucci」（関連要素）— ノイズのしきい値による溶ける遷移。→ 墨のページ遷移と LOOK の液体ディゾルブ。
- Awwwards「Beyond Beauty — Site of the Month」https://awwwards.com/beyond-beauty-wins-site-of-the-month-august.html — 美容ブランドでの変位フィルタの使い方。→ 変形は「髪」に意味がある所だけ（顔は抑える）。
- Awwwards Luxury https://www.awwwards.com/websites/luxury/ （Cartier Watches & Wonders 2026 ほか）／Awwwards Fashion https://www.awwwards.com/inspiration_search/fashion/ — 暗い地・大きな余白・一つの主役の動きに絞る編集。
- Awwwards「Ogaki」https://www.awwwards.com/sites/ogaki — 美容領域の SOTD。写真の大きさと文字の小ささの対比。

## 検証
- `node scripts/designs.mjs build a`／`check a`（0 件）／`node scripts/verify-links.mjs dist-designs/a`（全リンク・画像・noindex OK）。
- Playwright（Chrome。H.264 と WebGL のため channel: chrome）で SP 390×844・PC 1440×900 を録画し、ffmpeg で 0.5 秒ごとのコマ帳と要所のコマを抜いて目視。
  見つけて直したもの: 紙の場面の板が中の肖像を拾って巨大な顔になる、カルーセルの中央寄せが効かない、ヒーローの空ラベルでカーソルが残る、
  見出しの不自然な改行、ヘッダーと見出しの重なり、光の縁が太く金色の帯に見える、オープニングの黒の待ち、詳細の写真の読み込み待ち（先読みで解消）。

## Codex（Awwwards 審査員として）レビューの推移
| 周 | Design | Usability | Creativity | Content | Motion | Innovation | 平均 |
|---|---|---|---|---|---|---|---|
| 1 | 7.2 | 5.8 | 6.8 | 5.7 | 7.7 | 6.4 | 6.6 |
| 2 | 8.1 | 6.8 | 7.7 | 6.5 | 8.2 | 7.0 | 7.4 |
| 3 | 8.0 | 7.6 | 7.8 | 7.5 | 8.2 | 7.1 | 7.7 |
| 4 | 8.1 | 7.8 | 7.7 | 7.6 | 8.2 | 7.2 | 7.8 |
| 5 | 8.2 | 7.8 | 8.0 | 7.7 | 8.3 | 7.6 | 7.9 |
| 6 | 8.2 | 7.8 | 8.1 | 7.7 | 8.4 | 7.8 | 8.0 |
各周の主な変更: 1→2 ヘッダーの帯・顔の変形抑制・RGB を速度時だけ・「風を当てる」・人の節を LOOKBOOK の直後へ・長さの専用写真欄・動きの文法の整理。
2→3 紙色の場面（WebGL の単色の板）・文節の明示改行・予約への LOOK／指名の引き継ぎ・カルーセルの選択線・オープニングの黒の待ちを削除。
3→4 SP 詳細で写真全体（4:5）と、そこへ正確に広がる遷移・PC の人を 4 人並びに・TRUNK の動きを入場だけに・サロンの空間を大きく。
4→5 「髪を読む」（同じ写真の部分の拡大＋担当の言葉）・質感の強い所だけを動かすシェーダー・禁則を守る字の分割。
5→6 拡大位置を写真の質感の地図から自動で選ぶ（顔を除外、暗い髪寄り）・写真の上の 01〜03 の印・情報の写真は矩形に固定・一覧で比べる導線。
（各周の Codex の全文・入力画像は docs/review/r6/a/round1〜6/）

## 残課題
- **各項目 9 以上には届いていない**（最終 8.0。Codex の SOTD 目安 8.5 まで 0.5）。最終周の主な指摘: 「髪を読む」の拡大位置は自動選択の候補を全 18 LOOK で人が監修すべき（服や背面を拾う LOOK がある）、
  観察点と説明を同時に見られる構成（今は説明を読む頃に元写真が画面外）、常時の変形を髪のマスクに限定、PC 料金の節の余白、題名の読点での改行（題名はデータのまま）。Codex が繰り返し挙げる不足は「TRUNK 固有の内容（実際の 4 人・店・施術例）」で、デモ素材と創作禁止の制約では埋められない。
  実写の LOOK（正面・横・後ろ、風を受けた短い動画）とスタッフ本人の写真・言葉が届けば、「風を当てる」を実写の比較に差し替え、人の節を主役にできる作り。
- WebGL の負荷は Chrome（デスクトップ）で確認。実機の中位 Android・iOS Safari での fps は未計測。
- `tools/make-mark.py` を再実行すると TrunkMark の字ごとの g が消える（生成後に g で包む処理は手作業）。
