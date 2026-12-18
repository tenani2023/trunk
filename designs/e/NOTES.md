# E — KINETIC EDITORIAL「動く雑誌」（R6 作り直し）

## コンセプト（一言）
**文字が髪のように伸び、ハサミで切られ、太く整う雑誌。**
TRUNK の仕事（骨格と髪質と毎朝の手間に合わせて「切って、整える」）を、誌面そのものの動きにした。
「切る」「梳く」「伸びる」の三つの動詞だけで、サイト中のすべての動きを作っている（目的のない飾りの動きを置かない）。

| 動詞 | 役割 | 使っている場所 |
|---|---|---|
| 切る | 切り替え | オープニング（毛先が切られる）・下層の大見出し・ページ遷移（斜めの切り口で次の誌面が重なる）・PC のホバー写真の切り替え（朱の切断線）・WHERE TO CUT・メニュー（細い帯が降りる） |
| 梳く | 情報の整理 | 和文見出しの「乱れた字が梳かれて揃う」・事例の絞り込みと INDEX⇄PLATES の組み替え（GSAP Flip）・スクロールの速さで行がしなる |
| 伸びる | 時間 | 読み込みに合わせて毛先が伸びる・トップの終わりで毛先がまた伸びる（「伸びたら、また。」）・数字が回る |

## シグネチャー体験
- **表紙の大見出し TRUNK**（Archivo 可変：wdth 62–125 / wght 100–900）。開くと文字の下端から「毛先」（細い線の束。束ごとに寄り、先が細い）が**実際の読み込み（表紙の写真・欧文・和文・WebGL）に合わせて**伸びる → 朱の線の先頭をハサミ（刃が開閉）が走る → 線より下の束だけが一束ずつ違う遅れ・回転・横ずれで落ち、根元の短い毛は字が細く長い形から太く締まった形へ「整う」のに合わせて引っ込む。写真は待たせず、毛先が伸びている間に筋で下りてくる。初回 約1.8 秒、再訪は短縮、クリック・キー・SKIP で飛ばせる。
- 以後、PC はカーソルに近い字ほど広く太く、速くスクロールすると字が傾き毛先が流れる（SP も）。下層の大見出し（WORKS・BOB・RIN など）も同じハサミで切られて現れる。
- **WHERE TO CUT — どこで、切る？**：表紙と同じ後ろ姿の写真の上を、スクロールで朱の線が下から上がり、線より下の髪が薄く残って落ちていく。線の高さで LONG→MEDIUM→BOB→SHORT と切り替わり、その長さの考え方（共有データの髪型の説明）と事例の件数・リンクが出る。

## 主要な動き（全セクション）
1. 表紙（COVER）：上記のオープニング。スクロールすると表紙は留まり、次の黒い章が角丸でかぶさって上がる（R4 のオーナー要望）。写真は WebGL（ogl）：髪が揺れるような縦の細い揺らぎ、触れた所の波紋、スクロール速度で縦に RGB がずれる。
2. STYLE INDEX：髪型の大きな文字の目次。PC はホバーで WebGL の写真がカーソルに付いて現れ（動いた速さで曲がる・切り替えは朱の切断線が斜めに通る）、SP は画面中央に来た行の字が太く広がり写真が横からひらく。
3. FEATURE：見開きがピン留めで横に流れる（号数のカウンター・進み具合の線、止まると必ず一枚の頭へ寄る、PC はドラッグでもめくれる）。英字見出しはスクロールで細く狭い形 → 太く広い形へ。写真は見開きの中で遅れて流れる。冒頭は「切る前に見る三つのこと（骨格・髪質・毎朝の手間）」。
4. WHERE TO CUT：上記。目盛り（耳まわり・あご・肩・鎖骨の下＝写真の上での目安と明記）、選んだ長さの実際の事例写真と題が切断線で入れ替わる。「この長さで相談メモに入れる／長さは未定で相談する」→ すぐ下の **FOR YOUR NOTE** がその場で編集し直される（その長さ・悩みの事例と、掲載事例の担当件数〔同数は併記〕）。
5. PEOPLE：速度と向きに反応するマーキー → 名前の大きな文字（中央／ホバーで太く）、得意の札。
6. PRICE：数字がオドメーターで回って止まる（回り始めるまで出さない）。
7. Q&A：質問の字が散った状態からひと梳きで揃う。
8. VISIT：写真が枠の内側からひらき、視差。巨大な RESERVE マーキー（速度・向き・ホバーで字幅が縮む）。
9. フッター（トップのみ）：「伸びたら、また。」— ページの終わりに近づくほど TRUNK の毛先がまた伸び、揺れる。下層は短い版（予約と奥付）。
- ページ遷移：View Transitions（ページをまたぐ）で「誌面をめくる」— 前のページが暗く沈み、次のページが斜めの切り口で重なる。一覧の写真は記事の写真へ変形（本文を描画前に読み終える render-blocking 指定で、名前付けを確実に）。未対応のブラウザは細い帯の幕で同じ動き。白い瞬きなし。
- カーソル（PC）：文脈で VIEW / DRAG / READ、リンクで点が膨らむ。磁力のあるボタン。メニュー（SP）は髪の束のような帯が左から降り、目次の大きな文字が立ち上がる（フォーカス保持・Esc）。
- 事例一覧：髪型と悩みで絞り込み（URL に保持）→ GSAP Flip で組み替え。INDEX（文字）⇄ PLATES（写真）。悩みで絞ると各事例に「どう対応したか」が現れ、帯の中の「この条件で相談メモをつくる」で予約ページへ引き継ぐ。
- 予約ページの相談メモ（YOUR NOTE）：絞り込みの条件・事例のページで入れた髪型（最大3件）・困っていること・毎朝使える時間・来店時に確認すること → コピー。端末の中だけに保存、送信しない。
- 質感：紙（bone）・墨・朱の三色、全面の粒子（グレイン）、和文見出しは Shippori Mincho B1（文節で組み、palt）、縦組みのコピー。

## 参考（公開情報を閲覧。技法だけを取り入れ、特定サイトの再現はしない）
- Editorial New（Locomotive／Pangram Pangram、Awwwards SOTM）https://locomotive.ca/en/work/editorial-new ・ https://awwwards.com/editorial-new-variable-typeface-by-locomotive-wins-site-of-the-month-october.html — 可変書体そのものを主役にし、軸を操作で動かす考え方。
- Codrops「Choreographing Kinetic Typography on Scroll with GSAP」https://tympanus.net/codrops/2026/11/10/kinetic-typography-gsap/ — Lenis と ScrollTrigger の同期（lagSmoothing 0）、停止したタイムラインをスクロールの進みで動かす作り、測定はループの外で行う。
- Awwwards Inspiration：Variable font animation https://www.awwwards.com/inspiration/variable-font-animation ・ Kinetic type with twist distortion https://www.awwwards.com/inspiration/kinetic-type-with-twist-distortion ・ Color channels split and distortion effects https://www.awwwards.com/inspiration/color-channels-split-and-distortion-effects ・ GLOB twist hover image effect https://www.awwwards.com/inspiration/glob-twist-hover-image-effect ・ Hover interaction（14islands）https://www.awwwards.com/inspiration/hover-interaction-14islands-v4 — 目次の行に写真が付いてくる WebGL、速度で曲げる・RGB をずらす。
- Freefrontend（GSAP Observer で wdth を速度に連動）https://freefrontend.com/observer-js/ — スクロールの速さを字幅に渡す。
- Awwwards Fashion / Luxury の SOTD 一覧（Max Mara、MIU MIU など）https://www.awwwards.com/inspiration_search/fashion/ ・ https://www.awwwards.com/inspiration_search/luxury/ — 余白と巨大な字の対比、写真を一枚ずつ見せる誌面の間。
取り入れなかったもの：写真をすべて WebGL の 3D 空間に置く演出（読み物としての誌面を崩すため）、文字の幽霊残像（コスト対効果）。

## 決まり
- 書体：Archivo Variable（wdth のファイルのみ。欧文の見出し・数字）／Shippori Mincho B1 500（和文の見出し）／Zen Kaku Gothic New 400（本文）。和文は使う字の分割ファイルだけが届く。
- 色：紙 #ebe7df・墨 #100f0d・朱 #e2391f。黒い章では生成り #efe9de。ヘッダーは章の色に合わせて自動で黒地／紙地に。
- 60fps：transform／opacity／clip-path／WebGL が中心。可変フォントの軸は文字の枠を固定した中だけで動かし（contain）、ループの中でレイアウトを読まない。WebGL は画面外で止め、DPR は 2（ホバー用は 1.5）まで、失敗したら <img> のまま。
- 動き抑制：html.motion が付かない → 慣性スクロール・ピン留め・WebGL・オープニング・マーキーを止め、見開きは縦に積む静的版。JS が無いときも同じ静的版で、本文・ナビ・予約導線が読める。JS が途中で失敗したら 5 秒で静的版に戻る。
- 撮影の目印：data-r5="menu-open|menu-close|work-link|staff-link|reserve|nav"。

## 検証結果（最終）
- `node scripts/designs.mjs build e` 成功（32 ページ）／`node scripts/designs.mjs check e` 0 errors・0 warnings・0 hints／`node scripts/verify-links.mjs dist-designs/e` 1398 参照すべて解決・全ページ noindex。
- 録画：`scripts/motion-capture.mjs --frames` で SP 390×844・PC 1440×900 を各周で撮影し、ffmpeg でコマを抜いて目視（docs/review/r6/e/round1〜5、最終は docs/review/r6/e 直下の sp.mp4・pc.mp4 と帳票）。自前の Playwright スクリプトで、オープニングの 0.12 秒刻み、見開き、WHERE TO CUT→FOR YOUR NOTE→相談メモ、絞り込み（Flip）、遷移を撮って確認。
- 動き抑制（reducedMotion: reduce）と JS なし：静的版で本文・ナビ・予約導線が読める。横はみ出しなし（scrollWidth 390）。docs/review/r6/e/final に FV・全体・reduced・nojs。
- 重さ：SP トップの初回（スクロール前）約 1.5MB（CSS・JS は圧縮前の値。写真 70KB・フォント 826KB・JS 240KB）。LCP はローカルで約 0.3〜1.7 秒。
- コンソール：ページのエラーなし。PC の自動撮影で、遷移中に次の移動を始めたときの View Transition の中断（InvalidStateError）が出ていたため、vt.js で中断だけをエラー扱いしないようにした。

## レビュー点数の推移（Codex・Awwwards 審査員として辛口）
| 周 | Design | Usability | Creativity | Content | Motion | Innovation |
|---|---|---|---|---|---|---|
| 1 | 7.5 | 6.0 | 7.5 | 5.5 | 7.0 | 6.5 |
| 2 | 8.2 | 7.3 | 8.0 | 7.2 | 7.8 | 7.0 |
| 3 | 8.2 | 7.2 | 8.4 | 7.0 | 8.1 | 7.5 |
| 4 | 8.0 | 7.1 | 8.6 | 8.2 | 8.1 | 7.7 |
| 5 | 8.3 | 7.7 | 8.5 | 8.2 | 8.1 | 7.7 |
| 6 | 8.3 | 7.6 | 8.5 | 8.2 | 8.1 | 7.9 |

各周の主な指摘と対応：1→2 ヘッダーとデモ行の重なり、文字の小ささ、毛先が「縦棒」、SP の見開きが半端 → ヘッダー整理・文字拡大・細い線の束・スナップ。2→3 ヘッダーの背景、毛先の造形、イントロの黒い待ち、動きの役割の不統一、下層フッターの反復 → 不透明な帯＋章の色で自動切り替え、根元が残る切断、写真を待たせない、「切る／梳く／伸びる」に統一、下層フッター縮小。3→4 店固有の誌面がない、絞り込み CTA の重なり → WHERE TO CUT、相談メモ（YOUR NOTE）、帯の中の CTA。4→5 長さの意味が曖昧、選択が相談につながらない → 目盛り・事例・相談メモへの記録。5→6 誌面が客の迷いに応えない → FOR YOUR NOTE、日本語の題を主役に、遷移の序列。6 の後 → 推薦の根拠を「掲載事例の担当件数（同数は併記）」に限定、選んだ直後に件数つきの結果を表示。
**最終でも各項目 9 には届いていない**（Codex は Usability 7.6・Innovation 7.9 が最も低い）。

## 残課題（Codex 6 周目の指摘のうち未対応・要実機確認）
- SP の横送り（見開き）の途中に、余白と小さな説明だけが見える区間がある。ピン留めの距離とページ幅の詰めが必要。「DRAG」表示は SP では出ない（カーソルは PC のみ）が、撮影の縮小コマでの見え方は要確認。
- 絞り込みの直後に一覧が短くなり、黒いフッターがせり上がる途中状態。操作バーの画面位置を保ったまま組み替える処理が未実装。
- PC の事例一覧は、まだ英字の髪型名が先に目に入る（日本語題は拡大済み）。行の主カラムの入れ替えは未実施。
- FOR YOUR NOTE の悩み別の「この条件に合う理由」は、施術記録の構造化フィールドが無いため出していない（記録が届いたら、その欄から出す設計にする）。
- 下層末尾を記事ごとの小さな編集欄（担当・相談条件・時間・料金）に置き換える案は未実施（現在は短いフッター）。
- 実機（iPhone Safari・中位 Android）での 60fps・View Transitions・WebGL の確認は未実施（Playwright の Chromium のみ）。Safari 18.2 未満・Firefox は自前の幕で遷移。
- 素材写真・デモ文のまま。実写真・施術記録・スタッフ情報が届いたら差し替え（共有データ src/ から自動で流れる）。
