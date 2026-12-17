/**
 * R5 demo photo / video catalogue.
 *
 * Every file here is a free-licence DEMO image from Pexels (see docs/R5_PHOTO_SOURCES.md for
 * source page, photographer, licence and constraints). None of them is TRUNK's work, a TRUNK
 * customer, a TRUNK staff member, or a real treatment result. Alt text therefore describes what is
 * visible and never claims otherwise. Replace with TRUNK's own photographs before publishing.
 *
 * Files are produced by `node scripts/process-photos-r5.mjs` (crops + shared grade) from
 * originals kept untracked in src/assets/photos/_raw/r5/.
 */
import type { ImageMetadata } from 'astro';

import heroLongWind from '../assets/photos/r5/hero-long-wind.jpg';
import heroLongWindTall from '../assets/photos/r5/hero-long-wind-tall.jpg';
import heroBackLong from '../assets/photos/r5/hero-back-long.jpg';
import heroBackLongTall from '../assets/photos/r5/hero-back-long-tall.jpg';
import heroShortWide from '../assets/photos/r5/hero-short-wide.jpg';
import heroMens from '../assets/photos/r5/hero-mens.jpg';
import heroBobWide from '../assets/photos/r5/hero-bob-wide.jpg';
import heroShojiWide from '../assets/photos/r5/hero-shoji-wide.jpg';

import styleShort01 from '../assets/photos/r5/style-short-01.jpg';
import styleShort02 from '../assets/photos/r5/style-short-02.jpg';
import styleBob01 from '../assets/photos/r5/style-bob-01.jpg';
import styleBob02 from '../assets/photos/r5/style-bob-02.jpg';
import styleBob03 from '../assets/photos/r5/style-bob-03.jpg';
import styleBob04 from '../assets/photos/r5/style-bob-04.jpg';
import styleMedium01 from '../assets/photos/r5/style-medium-01.jpg';
import styleMedium02 from '../assets/photos/r5/style-medium-02.jpg';
import styleMedium03 from '../assets/photos/r5/style-medium-03.jpg';
import styleLong01 from '../assets/photos/r5/style-long-01.jpg';
import styleLong02 from '../assets/photos/r5/style-long-02.jpg';
import stylePerm01 from '../assets/photos/r5/style-perm-01.jpg';
import stylePerm02 from '../assets/photos/r5/style-perm-02.jpg';
import stylePerm03 from '../assets/photos/r5/style-perm-03.jpg';
import styleColor01 from '../assets/photos/r5/style-color-01.jpg';
import styleColor02 from '../assets/photos/r5/style-color-02.jpg';
import styleMens01 from '../assets/photos/r5/style-mens-01.jpg';
import styleMens02 from '../assets/photos/r5/style-mens-02.jpg';
import styleMens03 from '../assets/photos/r5/style-mens-03.jpg';
import styleMens04 from '../assets/photos/r5/style-mens-04.jpg';
import styleMens05 from '../assets/photos/r5/style-mens-05.jpg';

import staff01 from '../assets/photos/r5/staff-01.jpg';
import staff02 from '../assets/photos/r5/staff-02.jpg';
import staff03 from '../assets/photos/r5/staff-03.jpg';
import staff04 from '../assets/photos/r5/staff-04.jpg';

import spaceConcrete from '../assets/photos/r5/space-concrete.jpg';
import spaceChairs from '../assets/photos/r5/space-chairs.jpg';
import spaceMirror from '../assets/photos/r5/space-mirror.jpg';
import spaceShoji from '../assets/photos/r5/space-shoji.jpg';
import spaceLightWall from '../assets/photos/r5/space-light-wall.jpg';
import spaceFloorLight from '../assets/photos/r5/space-floor-light.jpg';

import detailCombPart from '../assets/photos/r5/detail-comb-part.jpg';
import detailCut from '../assets/photos/r5/detail-cut.jpg';
import detailScissors from '../assets/photos/r5/detail-scissors.jpg';
import detailCombLight from '../assets/photos/r5/detail-comb-light.jpg';
import detailTools from '../assets/photos/r5/detail-tools.jpg';
import detailBottle from '../assets/photos/r5/detail-bottle.jpg';
import detailBottles from '../assets/photos/r5/detail-bottles.jpg';

import videoHairFlip from '../assets/video/r5/hair-flip.mp4';
import videoLightWindow from '../assets/video/r5/light-window.mp4';
import videoCurtainLight from '../assets/video/r5/curtain-light.mp4';

export type MediaKind = 'hero' | 'style' | 'staff' | 'space' | 'detail';
export type HairLength = 'short' | 'bob' | 'medium' | 'long' | 'perm' | 'color' | 'mens';
export type Orientation = 'portrait' | 'landscape';
export type Mood =
  | 'dark'
  | 'light'
  | 'monochrome'
  | 'warm'
  | 'movement'
  | 'texture'
  | 'back-view'
  | 'profile'
  | 'calm'
  | 'smile'
  | 'graphic'
  | 'japanese'
  | 'hands';

export interface MediaR5 {
  key: string;
  src: ImageMetadata;
  /** Japanese alt text. Describes what is visible; never implies TRUNK's work or a real treatment. */
  alt: string;
  kind: MediaKind;
  length?: HairLength;
  orientation: Orientation;
  /** CSS object-position for the subject (x% y%). */
  focus: string;
  mood: Mood[];
  /** Pexels photo id (see docs/R5_PHOTO_SOURCES.md). All items are demo-only. */
  pexelsId: string;
  status: 'demo';
}

const m = (x: Omit<MediaR5, 'status'>): MediaR5 => ({ ...x, status: 'demo' });

export const mediaR5: MediaR5[] = [
  // ---- hero
  m({ key: 'hero-long-wind', src: heroLongWind, kind: 'hero', length: 'long', orientation: 'portrait', focus: '50% 30%', mood: ['dark', 'movement', 'texture'], pexelsId: '26760740',
    alt: '暗いグレーの背景で、風になびく長いストレートの髪。上を見上げる横顔に毛先の流れが光る。（イメージ写真）' }),
  m({ key: 'hero-long-wind-tall', src: heroLongWindTall, kind: 'hero', length: 'long', orientation: 'portrait', focus: '50% 28%', mood: ['dark', 'movement', 'texture'], pexelsId: '26760740',
    alt: '暗いグレーの背景で、風になびく長いストレートの髪。上を見上げる横顔に毛先の流れが光る。（イメージ写真）' }),
  m({ key: 'hero-back-long', src: heroBackLong, kind: 'hero', length: 'long', orientation: 'portrait', focus: '50% 40%', mood: ['dark', 'back-view', 'texture'], pexelsId: '29254098',
    alt: '黒い背景の前、白いシャツの後ろ姿。肩にかかる艶のあるブラウンのロングヘア。（イメージ写真）' }),
  m({ key: 'hero-back-long-tall', src: heroBackLongTall, kind: 'hero', length: 'long', orientation: 'portrait', focus: '50% 40%', mood: ['dark', 'back-view', 'texture'], pexelsId: '29254098',
    alt: '黒い背景の前、白いシャツの後ろ姿。肩にかかる艶のあるブラウンのロングヘア。（イメージ写真）' }),
  m({ key: 'hero-short-wide', src: heroShortWide, kind: 'hero', length: 'short', orientation: 'landscape', focus: '50% 40%', mood: ['dark', 'calm'], pexelsId: '26951489',
    alt: '暗い背景に黒のタートルネック。頬に手を添えた、前髪を流したショートヘアの人物。（イメージ写真）' }),
  m({ key: 'hero-mens', src: heroMens, kind: 'hero', length: 'mens', orientation: 'portrait', focus: '45% 30%', mood: ['dark', 'texture'], pexelsId: '20279543',
    alt: '黒い背景で、グレーのタートルネックの男性が片手で髪をかき上げる。動きのあるミディアムの黒髪。（イメージ写真）' }),
  m({ key: 'hero-bob-wide', src: heroBobWide, kind: 'hero', length: 'bob', orientation: 'landscape', focus: '58% 40%', mood: ['monochrome', 'calm'], pexelsId: '34685023',
    alt: 'モノクロ。しわのある布の背景の前で、うつむいて微笑むボブヘアの人物。（イメージ写真）' }),
  m({ key: 'hero-shoji-wide', src: heroShojiWide, kind: 'hero', orientation: 'landscape', focus: '50% 50%', mood: ['dark', 'japanese', 'graphic'], pexelsId: '14430782',
    alt: '暗い室内から見た格子窓。外の光と木の葉の影が格子越しに落ちる。（イメージ写真・店舗ではありません）' }),

  // ---- style
  m({ key: 'style-short-01', src: styleShort01, kind: 'style', length: 'short', orientation: 'portrait', focus: '50% 35%', mood: ['dark', 'calm'], pexelsId: '26951487',
    alt: '暗い背景に黒のタートルネック。斜めの光の中で目線を落とす、耳にかけたショートヘア。（スタイルイメージ）' }),
  m({ key: 'style-short-02', src: styleShort02, kind: 'style', length: 'short', orientation: 'portrait', focus: '45% 35%', mood: ['dark'], pexelsId: '26951488',
    alt: 'こめかみに手を添えた、丸みのある前髪のショートヘア。黒のニットに暗い背景。（スタイルイメージ）' }),
  m({ key: 'style-bob-01', src: styleBob01, kind: 'style', length: 'bob', orientation: 'portrait', focus: '50% 35%', mood: ['light', 'graphic'], pexelsId: '4927365',
    alt: '白い背景に白のタートルネック。首をかしげた、ぱつんと切りそろえた黒髪のボブ。（スタイルイメージ）' }),
  m({ key: 'style-bob-02', src: styleBob02, kind: 'style', length: 'bob', orientation: 'portrait', focus: '45% 30%', mood: ['monochrome', 'back-view'], pexelsId: '34684996',
    alt: 'モノクロ。振り返るように肩越しを見る、前髪ありのボブの後ろ姿。（スタイルイメージ）' }),
  m({ key: 'style-bob-03', src: styleBob03, kind: 'style', length: 'bob', orientation: 'portrait', focus: '50% 32%', mood: ['monochrome', 'smile'], pexelsId: '34685017',
    alt: 'モノクロ。しわのある布の背景で、やわらかく微笑む、毛先が外に流れるボブ。（スタイルイメージ）' }),
  m({ key: 'style-bob-04', src: styleBob04, kind: 'style', length: 'bob', orientation: 'portrait', focus: '50% 30%', mood: ['light'], pexelsId: '20304296',
    alt: '明るい背景に白いシャツ。頬づえをつく、前髪ありの艶のある黒髪ボブ。（スタイルイメージ）' }),
  m({ key: 'style-medium-01', src: styleMedium01, kind: 'style', length: 'medium', orientation: 'portrait', focus: '55% 40%', mood: ['monochrome', 'light', 'texture'], pexelsId: '31599627',
    alt: 'モノクロ。明るい壁の前で、毛先に動きのあるレイヤーのミディアムヘア。（スタイルイメージ）' }),
  m({ key: 'style-medium-02', src: styleMedium02, kind: 'style', length: 'medium', orientation: 'portrait', focus: '45% 40%', mood: ['light', 'movement'], pexelsId: '10745861',
    alt: '淡い壁の前で首を振り、肩上の髪が大きく広がる瞬間。（スタイルイメージ）' }),
  m({ key: 'style-medium-03', src: styleMedium03, kind: 'style', length: 'medium', orientation: 'portrait', focus: '45% 35%', mood: ['warm', 'texture'], pexelsId: '11016914',
    alt: 'オフホワイトのスウェット。ゆるいウェーブがかかった、鎖骨下のミディアムヘア。（スタイルイメージ）' }),
  m({ key: 'style-long-01', src: styleLong01, kind: 'style', length: 'long', orientation: 'portrait', focus: '50% 30%', mood: ['dark', 'movement'], pexelsId: '26760722',
    alt: '暗い背景に黒のタンクトップ。風を受けてふわりと浮く、艶のあるロングヘア。（スタイルイメージ）' }),
  m({ key: 'style-long-02', src: styleLong02, kind: 'style', length: 'long', orientation: 'portrait', focus: '50% 35%', mood: ['dark', 'calm', 'texture'], pexelsId: '23024993',
    alt: 'グレーのタートルネックで目を閉じる人物。胸元まで流れる、大きめのカールのロングヘア。（スタイルイメージ）' }),
  m({ key: 'style-perm-01', src: stylePerm01, kind: 'style', length: 'perm', orientation: 'portrait', focus: '50% 35%', mood: ['texture'], pexelsId: '25950554',
    alt: 'グレーの背景に黒のタートルネック。肩から胸元にかけて、立体的な巻きの黒髪ロング。（スタイルイメージ）' }),
  m({ key: 'style-perm-02', src: stylePerm02, kind: 'style', length: 'perm', orientation: 'portrait', focus: '50% 35%', mood: ['monochrome', 'texture'], pexelsId: '28802066',
    alt: 'モノクロ。細かいウェーブが全体に広がる、ボリュームのあるロングヘア。（スタイルイメージ）' }),
  m({ key: 'style-perm-03', src: stylePerm03, kind: 'style', length: 'perm', orientation: 'portrait', focus: '50% 40%', mood: ['dark', 'back-view', 'texture'], pexelsId: '4584409',
    alt: '後ろ姿。髪に手を差し入れ、ゆるいウェーブのロングヘアの重なりを見せる。（スタイルイメージ）' }),
  m({ key: 'style-color-01', src: styleColor01, kind: 'style', length: 'color', orientation: 'portrait', focus: '50% 40%', mood: ['texture', 'profile'], pexelsId: '10483489',
    alt: '横顔。暗い髪に明るい筋状のハイライトが入ったボブ。（スタイルイメージ）' }),
  m({ key: 'style-color-02', src: styleColor02, kind: 'style', length: 'color', orientation: 'portrait', focus: '50% 40%', mood: ['warm', 'graphic'], pexelsId: '7703309',
    alt: '白いTシャツ。顔まわりだけを明るくしたショートボブ。（スタイルイメージ）' }),
  m({ key: 'style-mens-01', src: styleMens01, kind: 'style', length: 'mens', orientation: 'portrait', focus: '40% 40%', mood: ['dark', 'profile', 'texture'], pexelsId: '20359839',
    alt: '黒い背景で上を見上げる男性の横顔。耳が隠れる長さの、くせを生かした黒髪。（スタイルイメージ）' }),
  m({ key: 'style-mens-02', src: styleMens02, kind: 'style', length: 'mens', orientation: 'portrait', focus: '50% 40%', mood: ['monochrome', 'back-view', 'graphic'], pexelsId: '7956486',
    alt: 'モノクロ。刈り上げた襟足に上の髪をかぶせた、メンズショートの後ろ姿。（スタイルイメージ）' }),
  m({ key: 'style-mens-03', src: styleMens03, kind: 'style', length: 'mens', orientation: 'portrait', focus: '50% 35%', mood: ['dark', 'back-view', 'texture'], pexelsId: '15799468',
    alt: '暗い背景で斜め後ろから見た男性。サイドを短くし、トップに動きを出したショート。（スタイルイメージ）' }),
  m({ key: 'style-mens-04', src: styleMens04, kind: 'style', length: 'mens', orientation: 'portrait', focus: '55% 35%', mood: ['monochrome', 'profile'], pexelsId: '4016611',
    alt: 'モノクロ。斜め前を見る男性の横顔。前髪を下ろしたやわらかいショート。（スタイルイメージ）' }),
  m({ key: 'style-mens-05', src: styleMens05, kind: 'style', length: 'mens', orientation: 'portrait', focus: '50% 35%', mood: ['calm'], pexelsId: '4041087',
    alt: 'グレーのジャケットの男性。重めの前髪を流した黒髪のショート。（スタイルイメージ）' }),

  // ---- staff (demo profiles only — not TRUNK staff)
  m({ key: 'staff-01', src: staff01, kind: 'staff', orientation: 'portrait', focus: '50% 35%', mood: ['smile'], pexelsId: '20051635',
    alt: 'グレーの背景に黒のタートルネック。笑顔の人物。（デモ用プロフィール写真・実際のスタッフではありません）' }),
  m({ key: 'staff-02', src: staff02, kind: 'staff', orientation: 'portrait', focus: '50% 35%', mood: ['smile', 'light'], pexelsId: '31191758',
    alt: '明るいグレーの背景に黒のニット。頬に手を添えて微笑む人物。（デモ用プロフィール写真・実際のスタッフではありません）' }),
  m({ key: 'staff-03', src: staff03, kind: 'staff', orientation: 'portrait', focus: '50% 35%', mood: ['calm'], pexelsId: '30120552',
    alt: 'グレーの背景に黒のシャツ。正面を向く男性。（デモ用プロフィール写真・実際のスタッフではありません）' }),
  m({ key: 'staff-04', src: staff04, kind: 'staff', orientation: 'portrait', focus: '50% 35%', mood: ['calm'], pexelsId: '28446958',
    alt: 'グレーの背景に白いTシャツ。正面を向く男性。（デモ用プロフィール写真・実際のスタッフではありません）' }),

  // ---- space (image only — none of these is the TRUNK salon)
  m({ key: 'space-concrete', src: spaceConcrete, kind: 'space', orientation: 'portrait', focus: '50% 60%', mood: ['graphic', 'calm'], pexelsId: '29078961',
    alt: 'コンクリート打ち放しの壁の前に、背の高い椅子が二脚。（空間イメージ・店舗ではありません）' }),
  m({ key: 'space-chairs', src: spaceChairs, kind: 'space', orientation: 'portrait', focus: '50% 70%', mood: ['light', 'calm'], pexelsId: '18641848',
    alt: '白い壁と床の明るい部屋に、黒い革の椅子が並ぶ。（空間イメージ・店舗ではありません）' }),
  m({ key: 'space-mirror', src: spaceMirror, kind: 'space', orientation: 'portrait', focus: '55% 60%', mood: ['light'], pexelsId: '8987437',
    alt: '大きな窓から光が入る白い部屋。床に立てかけた細い木枠の姿見。（空間イメージ・店舗ではありません）' }),
  m({ key: 'space-shoji', src: spaceShoji, kind: 'space', orientation: 'portrait', focus: '45% 60%', mood: ['japanese', 'calm'], pexelsId: '32911574',
    alt: '障子越しのやわらかな光と、畳に落ちる日だまり。（空間イメージ・店舗ではありません）' }),
  m({ key: 'space-light-wall', src: spaceLightWall, kind: 'space', orientation: 'portrait', focus: '55% 40%', mood: ['warm', 'graphic'], pexelsId: '33143525',
    alt: '壁に斜めに差し込む、ブラインド越しの光の縞。（空間イメージ・店舗ではありません）' }),
  m({ key: 'space-floor-light', src: spaceFloorLight, kind: 'space', orientation: 'portrait', focus: '50% 60%', mood: ['monochrome', 'light'], pexelsId: '8101097',
    alt: 'コンクリートの床に落ちる窓の光と、椅子とスツールの脚。（空間イメージ・店舗ではありません）' }),

  // ---- detail (hands / tools; demo, not a real treatment)
  m({ key: 'detail-comb-part', src: detailCombPart, kind: 'detail', orientation: 'portrait', focus: '50% 50%', mood: ['monochrome', 'hands', 'texture'], pexelsId: '11262382',
    alt: 'モノクロ。コームで黒髪の分け目をとる手元のクローズアップ。（イメージ写真）' }),
  m({ key: 'detail-cut', src: detailCut, kind: 'detail', orientation: 'portrait', focus: '55% 50%', mood: ['hands', 'texture'], pexelsId: '3993453',
    alt: 'コームで挟んだ濡れた黒髪の毛先に、はさみを入れる手元。（イメージ写真）' }),
  m({ key: 'detail-scissors', src: detailScissors, kind: 'detail', orientation: 'portrait', focus: '50% 50%', mood: ['dark', 'hands', 'warm'], pexelsId: '6487885',
    alt: '耳まわりの髪をはさみで整える手元。暗い室内に光が差す。（イメージ写真）' }),
  m({ key: 'detail-comb-light', src: detailCombLight, kind: 'detail', orientation: 'portrait', focus: '50% 50%', mood: ['dark', 'hands', 'warm'], pexelsId: '6487878',
    alt: '逆光の中、コームとはさみを持つ手。髪の輪郭が光る。（イメージ写真）' }),
  m({ key: 'detail-tools', src: detailTools, kind: 'detail', orientation: 'portrait', focus: '50% 50%', mood: ['calm'], pexelsId: '7465903',
    alt: '白いタオルの上に置かれた黒いコームとカット用のはさみ。（イメージ写真）' }),
  m({ key: 'detail-bottle', src: detailBottle, kind: 'detail', orientation: 'portrait', focus: '50% 70%', mood: ['warm', 'calm'], pexelsId: '7006153',
    alt: '光と影の中に置かれた、無地ラベルの茶色いガラス瓶。（イメージ写真）' }),
  m({ key: 'detail-bottles', src: detailBottles, kind: 'detail', orientation: 'portrait', focus: '50% 60%', mood: ['warm', 'graphic'], pexelsId: '11560696',
    alt: '木の台に並ぶ、ラベルのない茶色いガラス瓶が二本。（イメージ写真）' }),
];

export const mediaR5ByKey: Record<string, MediaR5> = Object.fromEntries(mediaR5.map((x) => [x.key, x]));

export const mediaR5Of = (kind: MediaKind, length?: HairLength) =>
  mediaR5.filter((x) => x.kind === kind && (length === undefined || x.length === length));

export interface VideoR5 {
  key: string;
  src: string;
  /** Representative still for poster / reduced-motion fallback (key into mediaR5) */
  posterKey?: string;
  alt: string;
  orientation: Orientation;
  durationSec: number;
  mood: Mood[];
  pexelsId: string;
  status: 'demo';
}

/** Silent H.264 clips (≤ 3 MB). Decorative: pages must still work with them disabled. */
export const videoR5: VideoR5[] = [
  { key: 'hair-flip', src: videoHairFlip, alt: '暗い背景の前で、長い髪が大きく振り上がるスローモーション。（イメージ映像）', orientation: 'landscape', durationSec: 2.7, mood: ['dark', 'movement', 'texture'], pexelsId: '4587909', status: 'demo' },
  { key: 'light-window', src: videoLightWindow, posterKey: 'space-light-wall', alt: '暗い壁に映る、細長い窓の光がゆっくり揺れる。（イメージ映像）', orientation: 'portrait', durationSec: 8, mood: ['dark', 'calm'], pexelsId: '5712539', status: 'demo' },
  { key: 'curtain-light', src: videoCurtainLight, alt: '光を透かしたリネンのカーテンが静かに揺れる。（イメージ映像）', orientation: 'portrait', durationSec: 8, mood: ['light', 'calm', 'monochrome'], pexelsId: '36622181', status: 'demo' },
];
