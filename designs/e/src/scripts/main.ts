/**
 * E案の入口。順番：大見出しの寸法 → オープニング（表紙は「伸びて、切られ、整う」）→ スクロールの演出 → WebGL（遅れて読み込む）。
 * 動き抑制・JS の失敗：html.motion が無い状態で、メニューと絞り込みだけが動く。
 */
import { gsap, ScrollTrigger, motion, fine, wide, $, $$, root } from './core';
import { initMasts, cutIntro, masts } from './mast';
import { splits, axisRows, axisScrub, odometers, parallax, marquees, spreads, coverScroll, notesFocus, rowsSkew, whereToCut, forYourNote } from './scroll';
import { worksIndex } from './works';
import { cursor, magnetic, menu, dragStrips, curtain, headerTone, noteAdd } from './ui';

(window as unknown as { __E: boolean }).__E = true;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function boot() {
  try { await Promise.race([document.fonts.load('800 100px "Archivo Variable"', 'TRUNK'), wait(1600)]); } catch {}
  initMasts();
  menu();
  headerTone();
  noteAdd();
  worksIndex();
  forYourNote();
  if (!motion) return;

  curtain();
  cursor();
  magnetic();
  dragStrips();

  const cover = $('[data-cover]');
  if (cover) coverScroll();
  spreads();
  whereToCut();
  splits();
  axisRows();
  axisScrub();
  odometers();
  parallax();
  marquees();
  notesFocus();
  rowsSkew();

  // オープニング
  const glP = import('./gl');
  if (cover) await coverIntro(cover, glP);
  else pageIntro(glP);

  // PC：目次の行にホバーで写真（WebGL）
  if (fine && wide()) {
    const links = $$<HTMLElement>('[data-gl]').filter((a) => a.dataset.gl);
    if (links.length) glP.then((m) => m.follow(links)).catch(() => {});
  }
  ScrollTrigger.refresh();
  // 和文フォントが後から届いたら寸法を取り直す
  document.fonts.addEventListener?.('loadingdone', () => ScrollTrigger.refresh());
}

/** 表紙：実際の読み込み（フォントと表紙の写真）に合わせて毛先が伸び、読み終わったらハサミが入る */
async function coverIntro(cover: HTMLElement, glP: Promise<typeof import('./gl')>) {
  const seen = root.classList.contains('seen');
  const m = masts().find((x) => x.el.hasAttribute('data-mast-intro'));
  const fig = cover.querySelector<HTMLElement>('[data-gl-cover]')!;
  const img = fig.querySelector('img')!;
  const count = cover.querySelector<HTMLElement>('[data-ld-n]');
  const ld = cover.querySelector<HTMLElement>('[data-ld]');
  // 読み込みの進み：表紙の写真・欧文・和文・WebGL の四つ
  const jobs = [
    img.decode().catch(() => {}),
    document.fonts.ready,
    document.fonts.load('500 20px "Shippori Mincho B1"', '骨格').catch(() => {}),
    glP.catch(() => {}),
  ];
  let done = 0;
  jobs.forEach((j) => Promise.resolve(j).then(() => { done++; }));
  const progress = () => done / jobs.length;
  gsap.set(img, { clipPath: 'inset(0% 0% 100% 0%)' });
  // 写真は待たせない：準備ができたら、毛先が伸びている間に筋で下りてくる
  const plateP = glP.then((g) => g.plate(fig, { reveal: true, auto: false })).catch(() => null);
  plateP.then((p) => {
    if (p) { gsap.set(img, { clipPath: 'none' }); p.reveal(seen ? 0.8 : 1.15); }
    else gsap.to(img, { clipPath: 'inset(0% 0% 0% 0%)', duration: 1.3, ease: 'expo.inOut' });
  });
  const intro = gsap.timeline();
  if (m) intro.add(cutIntro(m, { fast: seen, progress, onCount: (n) => { if (count) count.textContent = String(n).padStart(3, '0'); } }).play());
  // ハサミが入った後：写真が切り揃えた線から伸び、表紙の文字が並ぶ
  intro.add(() => { if (ld) gsap.to(ld, { opacity: 0, duration: 0.4, onComplete: () => ld.remove() }); }, '-=1.1');
  intro.fromTo($$('.cv__vol span, .cv__tock, .cv__toc li, .cv__rsv, .cv__cap', cover), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.8, ease: 'expo.out', stagger: 0.04 }, '-=1.25');
  intro.add(() => { cover.querySelector('.cv__copy')?.classList.add('is-in'); const ins = $$('.cv__copy .ph__in', cover); gsap.fromTo(ins, { xPercent: -105 }, { xPercent: 0, duration: 1.1, ease: 'expo.out', stagger: 0.08 }); }, '-=1.2');
  intro.add(() => { try { sessionStorage.setItem('e-seen', '1'); } catch {} });
  // クリック・キーで飛ばせる
  const skip = () => { intro.progress(1); intro.getChildren(true, false, true).forEach((t) => t.progress(1)); };
  ld?.querySelector('[data-ld-skip]')?.addEventListener('click', skip);
  cover.addEventListener('pointerdown', () => { if (intro.isActive()) skip(); }, { once: true });
  addEventListener('keydown', () => { if (intro.isActive()) skip(); }, { once: true });
}

/** 下層：ページの大見出しにも、短いハサミ。記事の写真は筋で伸びる */
function pageIntro(glP: Promise<typeof import('./gl')>) {
  // 遷移（誌面をめくる）で来たときは、めくり終わってから見出しを切る（写真の移動を先に見せる）
  const late = root.hasAttribute('data-vt-in') ? 0.62 : 0;
  for (const m of masts().filter((x) => x.el.hasAttribute('data-mast-intro'))) { const t = cutIntro(m, { fast: true }); gsap.delayedCall(late, () => { t.play(); }); }
  const hero = $('[data-gl-hero]');
  if (hero) {
    // 一覧から写真が変形してきたとき（View Transitions）は、出現の演出をせず、遷移の後で静かに WebGL に替える
    // 出現は CSS（切り口から下へひらく）。WebGL は出現の後で、同じ絵のまま静かに入れ替わる
    const morphed = root.hasAttribute('data-vt-hero');
    wait(morphed ? 1000 : 1400).then(() => glP).then((g) => g.plate(hero, { reveal: false })).catch(() => {});
  }
  const heads = $$('.pg__k, .ar__date, .ar__no');
  if (heads.length) gsap.fromTo(heads, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 1, ease: 'expo.out', stagger: 0.06, delay: 0.2 });
}

boot();
