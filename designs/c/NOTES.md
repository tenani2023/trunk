# C — ATELIER / 空間を歩く（R6・ゼロから作り直し）

R5 版（MONOGRAPH）はタグ r5-pub1 に保全。R6 で全ファイルを捨てて作り直した。

## コンセプト（一言）
**霧の中に吊られた作品と、それを手がけた人に、歩いて出会う美容室。**
「骨格から、線を引く。」の線＝床に引かれた墨の線。歩くほど奥へ伸び、相談を選ぶと合う作品へ朱の枝を伸ばす。

## シグネチャー体験
- トップは three.js の空間。漆喰と霧の色、障子越しの光の床、光の筋、塵。作品（事例写真）は紙の余白と細い額で、吊り線で吊られている。
- スクロールでカメラが奥へ進み（ドリー）、各作品の前で少し留まる（停留点のイーズ）。通り過ぎた額は吊り線ごと上へ引き上げられて道をあける。
- 構成は「入口の言葉 → 担当者ごとの部屋（肖像と言葉 → その人の作品3点）×4人 → 光の出口（予約）→ 料金の目安 → よく聞かれること → サロン」。前回の5案に共通した「写真→説明→スタッフ→料金→店舗」の順と温度を崩し、**人と作品が同じ部屋にいる**。
- 部屋ごとに、光と霧の色・額の構図・写真の現れ方（シェーダー）が違う：
  - 水野（輪郭を見る部屋）：額を正面・一直線に、製図の寸法線。写真は**輪郭線（エッジ）が引かれてから**満ちる。
  - 高橋（光で色を見る部屋）：暖色の霧と強い光の筋、額を大きく斜めに。写真は**白く飛んだ露光から**色が落ち着く。
  - 小林（質感と朝の手間を見る部屋）：青灰、額を低く寄せ間合いを詰める。写真は**粗い網点から**細かな質感へ。
  - 石井（手ざわりを整える場所）：乳白。**ぼけからピントが合う**。
- 作品を押すと、カメラがその一枚へ飛び込み、写真が画面を満たしたまま View Transitions で詳細へ（`work-hero` の共有要素）。詳細ではスクロールで「一歩さがる」と額と札が出る。
- 文字はすべて DOM。three の CSS3DRenderer と同じ行列を自前で当て、WebGL と同じカメラに載せる（読める・選べる・リンクのまま・キーボードでたどると、その停留点まで歩く）。
- 相談から歩く：入口の「毛量・ボリューム／朝の手間／うねり・広がり／似合う長さ」。選ぶと床の墨線が朱に変わり、合う作品の下へ朱の枝が伸びる（約1秒）→ 最初の一枚まで歩く。合わない額は霧の奥へ。札には「この相談に合う理由」を**その作品自身の記録（判断・仕上がり・お手入れ）から引用**して出す（新しい実績や声は作らない）。
- 気になる（3点まで・端末内・送信なし）→ 出口と予約のページで、相談テーマ順の比較表と「相談メモをコピー」。
- PC はポインタで視線、写真の上は 2.4 倍のルーペ（シェーダー）。SP は横に払うと次の作品へ歩く（見回しは控えめ）。詳細ページのルーペは指・矢印キーでも使える。

## 主要な動き（全ページ）
- オープニング：実際の読み込み（three の動的 import・最初の3枚のテクスチャ・書体）と連動した縦の線と数字（初回 約1.8秒、2回目は線だけ 約0.5秒、押すと飛ばせる、詳細から戻ったときは無し）。縦の線はそのまま床の墨線になる。言葉は上から下へ一字ずつ、歩き出すと一字ずつ霧に溶ける。
- スクロール：Lenis＋GSAP ScrollTrigger。空間は停留点ごとの間合い（部屋の境目は長く、同じ部屋は短い）。下層は字のマスク出現（横組み＝下から、縦組み＝上から）、写真の切り抜き展開＋縮み、罫を引く、線で拭うように現れる本文（wipe）、ぼかしから焦点、視差、スクロールの速さで列がしなる。同じ「下からふわっと」の繰り返しはしない。
- 遷移：クロスドキュメント View Transitions（霧の中へ溶けて出てくる）、一覧・空間の写真 → 詳細の写真の共有要素。非対応ブラウザは霧の幕。html の背景色を霧の色にして白い瞬きなし。
- マイクロ：カスタムカーソル（VIEW／DRAG／SCROLL／ルーペ時は小さな輪）、磁力のある予約ボタン、横に引ける作品の列（Draggable＋Inertia、引くと額が傾く）、スタイル一覧はカーソルに吊られてついてくる額・長さ／相談で絞ると Flip で組み替え・「名前で⇄形で（写真の壁）」も Flip、スタッフは PC で横に歩く（名前が遅れてついてくる）、料金は組み合わせを選ぶと合計が数字で動く、コラムは読み進めると墨の線が引かれる、フッターの TRUNK は可変フォントの太さが満ちる。
- 質感：グレイン（SVG ノイズ）、写真の紙の余白と細い額、床の反射と影、塵。

## 守ったこと
- 60fps：transform／opacity／WebGL のみ。DPR 上限 2（SP 1.75）、最初の150フレームが重い端末は DPR 1・塵を止める。画面外・タブ非表示で描画停止。WebGL2 が使えない・失敗したら静的版へ。
- 動きを減らす設定・WebGL なし・JS なし：同じ DOM が静かな作品集（人ごとの部屋＋作品の格子）として読める。相談・気になる・比較も静的版で動く。予約導線はどの状態でも読める。
- 初回の重さ：three は動的 import（gzip 約140KB）。テクスチャは SP 640px／PC 1000px の webp を近い順に読み込む。SP（DPR3）で入口に6秒立ったときの転送は約1.9MB（非圧縮の実測。gzip 配信ならさらに小さい）。
- noindex 維持、DEMO 帯と「スタイルイメージ／実在のスタッフではありません／予約は送信されません」を控えめに維持。実績・お客様の声の創作なし。画面に開発用表記なし。
- 変更は designs/c/** のみ。ルーティングは R5 の C と同じ（/works/<slug>/ など）。

## 参考（公開情報）と取り入れた技法
- Codrops「Building a Scroll-Reactive 3D Gallery with Three.js, Velocity, and Mood-Based Backgrounds」 https://tympanus.net/codrops/2026/03/09/building-a-scroll-reactive-3d-gallery-with-three-js-velocity-and-mood-based-backgrounds/ — スクロール→カメラ Z、速度の減衰と閾値、作品ごとの背景色の補間 → 部屋ごとの霧と光の色、速度で写真がわずかに波打つ。
- Codrops「Building a Scroll-Driven 3D Gallery Using a Blender Camera Path with Three.js and GSAP」 https://tympanus.net/codrops/2026/07/07/building-a-scroll-driven-3d-gallery-using-a-blender-camera-path-with-three-js-and-gsap/ — CatmullRom のカメラ経路、霧で奥を消す → 停留点を通る経路と視線の経路を別に持つ。
- Unseen Studio（Awwwards SOTM 2023/2） https://www.awwwards.com/unseen-studio-by-unseen-studio-wins-sotm-february-2023.html — 霧と視錐台の外に内容を置き、準備できてから見せる → 霧の距離で次の作品だけを予告する。
- Lusion「Infinite Passerella」 https://www.awwwards.com/sites/infinite-passerella — ファッションの見せ方を空間の歩みにする → 作品の前を「通り過ぎる」体験。
- Ruinart × David Shrigley「The Unconventional Gallery」 https://www.awwwards.com/the-unconventional-gallery-by-makemepulse-and-ruinart-x-david-shrigley-wins-site-of-the-month-january-2022.html — WebGL の展覧会で作品に解説ラベルを添える → 札＝展示の解説ラベルの紙のカード。
- Stills Gallery（Awwwards inspiration） https://www.awwwards.com/inspiration/stills-gallery-mark-clennon — three の写真ギャラリーのスクロール。
- Gielly Green（Awwwards） https://www.awwwards.com/sites/gielly-green — サロンの静かな高級感（余白と静けさ）。
- Codrops mesh3d（three 作例の目録） https://tympanus.net/codrops/discover/mesh3d/
- three.js CSS3DRenderer（ソース）— DOM を WebGL と同じカメラに載せる行列。
特定サイトの再現はしていない。吊られた額・墨の線・相談の朱の枝・部屋ごとの現像は TRUNK のコピーと相談の流れから組み立てた。

## 検証
- `node scripts/designs.mjs build c` ／ `check c`（0 errors）／ `node scripts/verify-links.mjs dist-designs/c`（32ページ、すべて解決、noindex あり）。
- Playwright で SP 390×844・PC 1440×900 を録画（designs/c/tools/record.mjs：入場→歩く→見回す・払う→相談→気になる→出口の比較→飛び込む→詳細で一歩さがる→横に引く→戻る→一覧の絞り込み→スタッフ→料金）、ffmpeg で 2fps のコマにして毎周目視。要所の静止画は designs/c/tools/frames.mjs。
- 目視で直したもの（抜粋）：CSS3D で 1px＝1 ワールド単位になるため負の margin で札が消える／`overflow: clip` で 3D が平らになる／上端基準の札は transform-origin も合わせる／grid の写真で SP の横はみ出し（minmax(0,1fr)）／SP で額の中をカメラが通り抜ける（通過した額を引き上げる）／現像途中のまだらな雑音（セピア→本来の階調へ）／入口の言葉と説明の重なり／3D 要素が常に揺れて Playwright がクリックできない（force）。
- 撮影物：D:\Projects\お客さん\kan\docs\review\r6\c\（sp.mp4・pc.mp4・FV・全体・reduced-motion）。

## Codex（Awwwards 審査員として辛口）の点数推移
| 周 | Design | Usability | Creativity | Content | Motion | Innovation | 平均 |
|---|---|---|---|---|---|---|---|
| 1 | 7.8 | 7.0 | 7.9 | 6.5 | 7.8 | 6.7 | 7.3 |
| 2 | 8.3 | 7.8 | 8.5 | 7.2 | 8.4 | 7.8 | 8.0 |
| 3 | 8.6 | 8.3 | 8.8 | 7.9 | 8.6 | 8.2 | 8.4 |
| 4 | 8.7 | 8.6 | 8.9 | 8.3 | 8.8 | 8.4 | 8.6 |
| 5 | 8.8 | 8.8 | 8.9 | 8.5 | **9.0** | 8.6 | 8.8 |

各周の主な対応：1→2 章ナビ・相談から歩く（朱の枝）・部屋の色・気になる・間合い・戻り位置。2→3 理由の一文・部屋の構図・解説ラベルの札・SP の収まり・比較表とメモ・写真の壁。3→4 部屋ごとの現像・ルーペ・相談順の比較・元に戻す・候補バー。4→5 現像の序列・次の部屋の予告・ぼけの現像・作品 n/m・札の階層・詳細のルーペ（指・キー）。5周目のあと：PC の札を大きく、相談バーを紙と朱の罫に、ルーペの起動／終了の表示と指からずらした拡大円（再採点はしていない）。

5周目の判定は「SOTD 候補圏、決め手不足」。9 未満の残り（Design・Usability・Creativity・Content・Innovation）で挙がったのは、出口を「選んだ作品と相談事項を整理する場所」へ完成させること、部屋を作品の関係・滞在時間でも差別化すること、2作品の並置比較。

## 残課題
- 写真がデモ素材のため、「この4人の仕事」としての説得力は撮影次第。作品ごとに「どこを見るか」の印（毛先・顔まわり）を写真に重ねる案は、写真ごとの記録がないので作らなかった（事実を書き足さない）。実写真と担当の記録が入れば、理由の一文と同じ箇所にルーペの印を置ける。
- 実機（iPhone Safari・中位 Android）での 60fps と発熱は未計測（ヘッドレスはソフトウェア描画）。CSS3D の札は Safari の preserve-3d の癖に注意。
- Firefox はクロスドキュメント View Transitions が無く、霧の幕で代替。
- 書体は Zen Old Mincho（fontsource の分割）を使用。下層を含めた和文の転送量は、公開前にサブセット化で詰められる。
