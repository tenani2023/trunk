/**
 * サイト共通の写真（表紙・スタッフ・店内）の参照テーブル。
 * 施術事例・スタイルイメージの写真は src/content/works/*.md から直接参照する（src/assets/works/）。
 *
 * ページやコンポーネントは画像ファイルを直接 import せず、ここで定義したキーを使います。
 * 写真を差し替えるときは `src/assets/photos/` のファイルを置き換え、必要ならこの表の
 * alt / focus / status を更新するだけで済みます（コンポーネント側の修正は不要）。
 */
import type { ImageMetadata } from 'astro';

import heroSp from '../assets/photos/hero-sp.jpg';
import heroPc from '../assets/photos/hero-pc.jpg';
import heroSplit from '../assets/photos/hero-split.jpg';
import staff01 from '../assets/photos/staff-01.jpg';
import staff02 from '../assets/photos/staff-02.jpg';
import staff03 from '../assets/photos/staff-03.jpg';
import staff04 from '../assets/photos/staff-04.jpg';
import salonLight from '../assets/photos/salon-light.jpg';
import salonMain from '../assets/photos/salon-main.jpg';
import salonMainWide from '../assets/photos/salon-main-wide.jpg';
import salonDetail from '../assets/photos/salon-detail.jpg';
import salonProducts from '../assets/photos/salon-products.jpg';
import salonMirror from '../assets/photos/salon-mirror.jpg';

/** 'demo' = 素材写真（差し替え対象）。'final' = 店舗から提供された正式写真。 */
export type MediaStatus = 'demo' | 'final';

export interface MediaItem {
  src: ImageMetadata;
  alt: string;
  /** CSS aspect-ratio 文字列。レイアウト側の枠の比率（画像は cover で収める） */
  ratio: string;
  /** object-position。スマホ／PCで別々に管理する */
  focus: { mobile: string; desktop: string };
  status: MediaStatus;
  /** 出典メモ（docs/ASSETS.md と対応） */
  source?: string;
}

export const media = {
  heroSp: {
    src: heroSp,
    alt: '木漏れ日の中、横を向いた人物のレイヤーボブ。襟足と毛先の段が光で見える。（イメージ写真）',
    ratio: '9 / 16',
    focus: { mobile: '50% 45%', desktop: '50% 45%' },
    status: 'demo',
    source: 'unsplash:CwDiph-y_TQ',
  },
  heroPc: {
    src: heroPc,
    alt: '木漏れ日の中、横を向いた人物のレイヤーボブ。襟足と毛先の段が光で見える。（イメージ写真）',
    ratio: '16 / 10',
    focus: { mobile: '62% 50%', desktop: '62% 40%' },
    status: 'demo',
    source: 'unsplash:CwDiph-y_TQ',
  },
  heroSplit: {
    src: heroSplit,
    alt: '木漏れ日の中、横を向いた人物のレイヤーボブ。襟足と毛先の段が光で見える。（イメージ写真）',
    ratio: '4 / 5',
    focus: { mobile: '50% 40%', desktop: '58% 40%' },
    status: 'demo',
    source: 'unsplash:CwDiph-y_TQ',
  },
  staff01: { src: staff01, alt: 'デモプロフィール用の人物写真（前髪のある人物、窓の光と淡い壁）', ratio: '4 / 5', focus: { mobile: '50% 40%', desktop: '50% 40%' }, status: 'demo', source: 'unsplash:kmFsL9-e5bs' },
  staff02: { src: staff02, alt: 'デモプロフィール用の人物写真（ロングヘアの人物、淡い壁）', ratio: '4 / 5', focus: { mobile: '50% 40%', desktop: '50% 40%' }, status: 'demo', source: 'unsplash:QGECZ9lT8F0' },
  staff03: { src: staff03, alt: 'デモプロフィール用の人物写真（眼鏡で笑う人物、白い壁）', ratio: '4 / 5', focus: { mobile: '50% 40%', desktop: '50% 40%' }, status: 'demo', source: 'unsplash:JddS3Gig2kU' },
  staff04: { src: staff04, alt: 'デモプロフィール用の人物写真（白いシャツで笑う人物、淡い壁）', ratio: '4 / 5', focus: { mobile: '50% 40%', desktop: '50% 40%' }, status: 'demo', source: 'unsplash:OFSQ6bHjFjs' },
  salonLight: { src: salonLight, alt: '窓の光が格子状に落ちる白い壁と、ラタンの椅子。（イメージ写真）', ratio: '4 / 5', focus: { mobile: '50% 60%', desktop: '50% 60%' }, status: 'demo', source: 'unsplash:Obm20i8OEX4' },
  salonMain: { src: salonMain, alt: '観葉植物と鏡、木の台のあるセット面。窓からの光。（イメージ写真）', ratio: '4 / 5', focus: { mobile: '50% 50%', desktop: '50% 50%' }, status: 'demo', source: 'unsplash:wmS0POWkVrg' },
  salonMainWide: { src: salonMainWide, alt: '観葉植物と鏡のあるセット面。（イメージ写真）', ratio: '16 / 10', focus: { mobile: '50% 55%', desktop: '50% 55%' }, status: 'demo', source: 'unsplash:wmS0POWkVrg' },
  salonDetail: { src: salonDetail, alt: '木の天板に置かれたドライヤーと、壁に落ちる午後の光。（イメージ写真）', ratio: '4 / 3', focus: { mobile: '50% 50%', desktop: '50% 50%' }, status: 'demo', source: 'unsplash:QjUsb_ir3II' },
  salonProducts: { src: salonProducts, alt: '鏡の前に並ぶヘアケアプロダクト。（イメージ写真）', ratio: '4 / 5', focus: { mobile: '40% 50%', desktop: '40% 50%' }, status: 'demo', source: 'unsplash:gI9rvJK61L8' },
  salonMirror: { src: salonMirror, alt: '白い壁に掛けた楕円の鏡に、窓辺の緑が映る。（イメージ写真）', ratio: '4 / 5', focus: { mobile: '50% 50%', desktop: '50% 50%' }, status: 'demo', source: 'unsplash:EIk0I03OrEo' },
} as const satisfies Record<string, MediaItem>;

export type MediaKey = keyof typeof media;

export const hasDemoMedia = Object.values(media).some((m) => m.status === 'demo');
