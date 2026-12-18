/**
 * トップのタイトルシークエンス（スクロール = 再生ヘッド）。
 *  Opening:   4 カット。カットの瞬間は「ハードカット」（写真を一瞬で差し替え、映写機の光が瞬く）。
 *             黒帯（シネスコ）は段階的に開き、最後のカットで全画面になる。文字は字送り・字間の広がり・ワイプ・幅の伸縮。
 *  Prologue:  映像の窓が寄ってきて全画面に。字幕が 3 行、順に切り替わる。
 *  Programme: 幕間の帯の文字がスクロールで流れる。
 *  Notes:     PC は題の上に写真が追従（速度で傾く）。
 *  Cast:      名前が中央を通る時に、その人の写真がシャッターで開く。
 */
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { split, type Ctx } from './split';
import { tc } from '~/lib/film';

type C = Ctx;
const q = <T extends HTMLElement = HTMLElement>(s: string, el: ParentNode = document) => el.querySelector<T>(s);
const qa = <T extends HTMLElement = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll<T>(s)];

export function rest(ctx: C) {
  intermission();
  cast(ctx);
}

export function opening(ctx: C) {
  const op = q('[data-op]');
  if (!op) return;
  const stage = q('.op-stage', op)!;
  const plates = qa('.shot .plate', op);
  const cards = qa('[data-card]', op);
  const [lbT, lbB] = qa('[data-lb]', op);
  const markCh = split(q('.mark-w', op)!);
  const sayCh = split(q('[data-op-say]', op)!);
  const tagCh = split(q('[data-op-split]', op)!);
  const c4n = q('.c4-n', op)!, c4t = q('.c4-t', op)!;
  const castLi = qa('[data-c4]', op), castPh = qa('.c4-ph', op);
  const sc = q('[data-op-sc]', op)!, bar = q('[data-op-bar]', op)!, tcEl = q('[data-op-tc]', op)!, cue = q('[data-op-cue]', op)!;
  const sub = q('.c1 .c-sub', op)!, kickers = qa('.c-k', op), tagline = q('.c-tagline', op)!;
  const cBy = q('.c-by', op)!, cFin = qa('.c-fin, .c-go', op);
  const BG4 = 0.38; // 4 カット目の背景（空間）は暗く敷く

  gsap.set(plates.slice(1), { '--a': 0 });
  gsap.set(castPh, { '--a': 0 });
  gsap.set(cards.slice(1), { autoAlpha: 0 });

  // 幕開け（シャッターが開いた後）: 店名の字が、幅の広い形から細い形へ締まりながら上がってくる
  const intro = gsap.timeline({ paused: true })
    .from(markCh, { yPercent: 120, fontStretch: '125%', duration: 1.5, ease: 'expo.out', stagger: 0.07 })
    .from(plates[0]!, { '--z': 1.25, duration: 2.6, ease: 'expo.out' }, 0)
    .from([tagline, sub, kickers[0]!], { opacity: 0, y: 12, duration: 1, ease: 'expo.out', stagger: 0.1 }, 0.5)
    .from([q('.op-hud', op)!, cue, q('.op-jump', op)!], { opacity: 0, duration: 1 }, 0.9);
  document.addEventListener('d:open', () => intro.play(), { once: true });
  if (!document.documentElement.classList.contains('shut')) intro.play();

  const cuts = [2.2, 4.6, 7];
  const tl = gsap.timeline({
    defaults: { ease: 'none' },
    scrollTrigger: {
      trigger: op, start: 'top top', end: () => '+=' + innerHeight * 3.4, pin: stage, scrub: 0.7, anticipatePin: 1,
      onUpdate: (self) => {
        const p = self.progress;
        bar.style.transform = `scaleX(${p})`;
        tcEl.textContent = tc(p * 42);
        const n = 1 + cuts.filter((c) => p * 10 >= c).length;
        sc.textContent = String(n).padStart(2, '0');
        cue.classList.toggle('off', p > 0.02);
      },
    },
  });
  const cut = (at: number, from: number, alpha = 1) => {
    tl.set(plates[from]!, { '--a': 0 }, at).set(plates[from + 1]!, { '--a': alpha }, at)
      .set(cards[from]!, { autoAlpha: 0 }, at).set(cards[from + 1]!, { autoAlpha: 1 }, at)
      .call(() => ctx.gl?.flash(1), [], at);
  };
  // カット 1: 店名。字間が中央から外へ開き、消える
  tl.to(plates[0]!, { '--z': 1.1, duration: 2.2 }, 0)
    .to(markCh, { x: (i: number) => (i - (markCh.length - 1) / 2) * innerWidth * 0.07, opacity: 0, duration: 1.2, ease: 'power2.in' }, 0.9)
    .to([sub, tagline], { opacity: 0, letterSpacing: '1.2em', duration: 1 }, 0.9);
  cut(cuts[0]!, 0);
  // カット 2: 手元。判断の言葉が 1 行ずつ下から上がる。写真は寄りから引きへ
  tl.fromTo(sayCh, { yPercent: 110 }, { yPercent: 0, duration: 0.5, stagger: 1.4 / sayCh.length, ease: 'power2.out' }, 2.3)
    .fromTo(cBy, { opacity: 0, x: -20 }, { opacity: 1, x: 0, duration: 0.6 }, 3.6)
    .fromTo(plates[1]!, { '--z': 1.16 }, { '--z': 1.0, duration: 2.4 }, 2.2)
    .to([lbT!, lbB!], { scaleY: 0.7, duration: 2.2, ease: 'power1.inOut' }, 2.3);
  cut(cuts[1]!, 1);
  // カット 3: 仕上がり。字幕のように 1 字ずつ打たれる。黒帯がさらに開く
  tl.fromTo(tagCh, { opacity: 0 }, { opacity: 1, duration: 0.02, stagger: 1.4 / tagCh.length }, 4.7)
    .fromTo(plates[2]!, { '--z': 1.0 }, { '--z': 1.12, duration: 2.4 }, 4.6)
    .fromTo(cFin, { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.6, stagger: 0.25 }, 5.9)
    .to([lbT!, lbB!], { scaleY: 0.4, duration: 2.2, ease: 'power1.inOut' }, 4.7);
  cut(cuts[2]!, 2, BG4);
  // カット 4: 4 人。数字が締まり、4 つのコマが右から並び、シャッターで開く。黒帯が開ききって全画面へ
  tl.fromTo(c4n, { fontStretch: '125%', opacity: 0 }, { fontStretch: '62%', opacity: 1, duration: 1.1, ease: 'expo.out' }, 7.05)
    .fromTo(c4t, { clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.9, ease: 'power2.out' }, 7.3)
    .fromTo(castLi, { x: () => innerWidth * 0.5, opacity: 0 }, { x: 0, opacity: 1, duration: 1.1, stagger: 0.22, ease: 'expo.out' }, 7.4)
    .fromTo(castPh, { '--a': 0, '--rv': 0 }, { '--a': 1, '--rv': 1, duration: 0.9, stagger: 0.22, ease: 'power2.out' }, 7.5)
    .to([lbT!, lbB!], { scaleY: 0, duration: 1.6, ease: 'power2.inOut' }, 7.1)
    .fromTo(plates[3]!, { '--z': 1.0 }, { '--z': 1.12, duration: 3 }, 7)
    .to({}, { duration: 0.6 }, 9.4);
}

export function prologue(ctx: C) {
  const pro = q('[data-pro]');
  if (!pro) return;
  const stage = q('.pro-stage', pro)!, frame = q('[data-pro-frame]', pro)!, v = q<HTMLVideoElement>('video', pro)!;
  const subs = qa('[data-sub]', pro);
  const saveData = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  const tl = gsap.timeline({ defaults: { ease: 'none' }, scrollTrigger: { trigger: pro, start: 'top top', end: () => '+=' + innerHeight * 1.7, pin: stage, scrub: 0.6 } });
  tl.fromTo(frame, { clipPath: 'inset(30% 22% 30% 22%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 4, ease: 'power2.inOut' }, 0)
    .fromTo(v, { scale: 1.3 }, { scale: 1, duration: 10 }, 0);
  subs.forEach((s, i) => {
    const at = 1.2 + i * 2.6;
    tl.fromTo(s, { opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0px)', duration: 0.6 }, at)
      .to(s, { opacity: 0, duration: 0.4 }, at + 2.2);
  });
  tl.to({}, { duration: 0.5 });
  if (!saveData) ScrollTrigger.create({
    trigger: pro, start: 'top 120%', end: 'bottom -100%',
    onToggle: (self) => {
      if (self.isActive) { if (!v.src && v.dataset.src) v.src = v.dataset.src; v.play().catch(() => {}); }
      else v.pause();
    },
  });
  void ctx;
}

function intermission() {
  const mq = q('[data-mq] span');
  if (!mq) return;
  gsap.fromTo(mq, { xPercent: 0 }, { xPercent: -45, ease: 'none', scrollTrigger: { trigger: mq.closest('section'), start: 'top bottom', end: 'bottom top', scrub: 0.4 } });
}

function cast(ctx: C) {
  const sec = q('[data-credits]');
  if (!sec) return;
  const plates = qa('.cast-ph', sec);
  const crs = qa('[data-cr]', sec);
  const max = ctx.touch || innerWidth < 1024 ? 0.42 : 1;
  gsap.set(plates, { '--a': 0, '--rv': 0 });
  let cur = -1;
  const show = (i: number) => {
    if (i === cur) return; cur = i;
    plates.forEach((p, k) => {
      if (k === i) { gsap.fromTo(p, { '--rv': 0.15 }, { '--a': max, '--rv': 1, duration: 0.6, ease: 'expo.out', overwrite: true }); ctx.gl?.flash(0.25); }
      else gsap.to(p, { '--a': 0, duration: 0.5, overwrite: true });
    });
  };
  crs.forEach((cr, i) => {
    ScrollTrigger.create({ trigger: cr, start: 'top 62%', end: 'bottom 38%', onToggle: (self) => { if (self.isActive) show(i); } });
    gsap.fromTo(q('.cr-name', cr)!, { letterSpacing: '0.6em' }, { letterSpacing: '0.24em', ease: 'none', scrollTrigger: { trigger: cr, start: 'top bottom', end: 'top 45%', scrub: true } });
  });
  ScrollTrigger.create({ trigger: q('.star', sec)!, start: 'top 75%', onEnter: () => { show(-1); ctx.gl?.leak(0.45); ctx.gl?.flash(0.45); }, onLeaveBack: () => ctx.gl?.leak(0.22) });
}
