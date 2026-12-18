/**
 * スクロールの演出。セクションごとに違う動きを割り当てる（同じ「下からふわっと」を繰り返さない）。
 *   JP mask   … 文節がマスクから立ち上がる（縦組みは右から）
 *   JP comb   … 乱れた字が、スクロールにつれて梳かれて揃う（「整える」）
 *   JP ink    … 一字ずつ、にじむように
 *   axis      … 目次の行：画面の中央に来た行（SP）／ホバーした行（PC）の字が広く太くなり、写真がひらく
 *   axis-scrub… 英字の大見出しが、細く狭い形から太く広い形へ（スクロールに連動）
 *   spreads   … 見開きが横に流れる（ピン留め）。号数のカウンターと進み具合の線
 *   odo / par / clip / marquee
 */
import { gsap, ScrollTrigger, fine, wide, speed, $, $$, clamp, lerp, lenis, whileVisible } from './core';

export function splits() {
  for (const el of $$('[data-split="mask"]')) {
    if (el.closest('[data-cover]')) continue;
    const ins = $$('.ph__in', el);
    const v = el.classList.contains('jp--v');
    ScrollTrigger.create({
      trigger: el, start: 'top 88%', once: true,
      onEnter: () => {
        gsap.fromTo(ins, v ? { xPercent: -105 } : { yPercent: 105, skewY: 4 }, { xPercent: 0, yPercent: 0, skewY: 0, duration: 1.25, ease: 'expo.out', stagger: 0.09, delay: el.dataset.delay ? +el.dataset.delay : 0, onStart: () => el.classList.add('is-in'), clearProps: 'transform' });
      },
    });
  }
  for (const el of $$('[data-split="comb"]')) {
    const cs = $$('.c', el);
    const seeds = cs.map((_, i) => ({ x: (Math.sin(i * 12.9898) * 43758.5453) % 1, y: (Math.sin(i * 78.233) * 12345.678) % 1 }));
    gsap.fromTo(cs, {
      x: (i) => seeds[i]!.x * 0.5 + 'em', y: (i) => seeds[i]!.y * 0.9 + 'em', rotation: (i) => seeds[i]!.x * 24, opacity: 0.25,
    }, {
      x: 0, y: 0, rotation: 0, opacity: 1, ease: 'power2.out', stagger: { each: 0.02, from: 'random' },
      scrollTrigger: { trigger: el, start: 'top 92%', end: 'top 45%', scrub: 0.6 },
    });
    el.classList.add('is-in');
  }
  // 短い「梳く」：散った字が、ひと梳きで揃う（スクロールに縛らない）
  for (const el of $$('[data-split="ink"]')) {
    const cs = $$('.c', el);
    ScrollTrigger.create({
      trigger: el, start: 'top 90%', once: true,
      onEnter: () => gsap.fromTo(cs, { opacity: 0, x: (i) => ((i * 37) % 11 - 5) * 0.06 + 'em', y: (i) => ((i * 53) % 7 - 3) * 0.12 + 'em' }, { opacity: 1, x: 0, y: 0, duration: 0.9, ease: 'expo.out', stagger: { each: 0.018, from: 'start' }, onStart: () => el.classList.add('is-in') }),
    });
  }
}

/** 行の字の太さと幅：SP は画面の中央で、PC はホバーで */
export function axisRows() {
  const rows = $$<HTMLAnchorElement>('.si__i a, .pp__i a, .wi__i a, .st__i a');
  for (const a of rows) {
    const ax = a.querySelector<HTMLElement>('[data-axis], .wi__en, .st__en');
    if (!ax) continue;
    const ph = a.querySelector<HTMLElement>('.si__ph, .pp__ph, .wi__ph');
    const base = getComputedStyle(ax);
    const fv = base.fontVariationSettings;
    const wd0 = +(fv.match(/"wdth" ([\d.]+)/)?.[1] ?? 80), wg0 = +(fv.match(/"wght" ([\d.]+)/)?.[1] ?? 600);
    const st = { wd: wd0, wg: wg0 };
    const apply = () => { ax.style.setProperty('--wd', st.wd.toFixed(1)); ax.style.setProperty('--wg', st.wg.toFixed(0)); };
    if (fine && wide()) {
      a.addEventListener('pointerenter', () => gsap.to(st, { wd: 125, wg: 900, duration: 0.9, ease: 'expo.out', onUpdate: apply, overwrite: true }));
      a.addEventListener('pointerleave', () => gsap.to(st, { wd: wd0, wg: wg0, duration: 0.9, ease: 'expo.out', onUpdate: apply, overwrite: true }));
    } else {
      ScrollTrigger.create({
        trigger: a, start: 'top bottom', end: 'bottom top',
        onUpdate: (s) => {
          if (a.closest('.wi--plates')) return;
          const k = clamp(1 - Math.abs(s.progress - 0.5) * 3.2, 0, 1);
          const e = k * k * (3 - 2 * k);
          st.wd = lerp(wd0, 108, e); st.wg = lerp(wg0, 880, e); apply();
          if (ph) {
            if (ph.classList.contains('si__ph')) ph.style.clipPath = `inset(0 0 0 ${((1 - e) * 100).toFixed(1)}%)`;
            else if (ph.classList.contains('pp__ph')) ph.style.clipPath = `inset(${((1 - e) * 100).toFixed(1)}% 0 0 0)`;
            else ph.style.setProperty('--sc', (0.8 + 0.2 * e).toFixed(3));
          }
        },
      });
    }
  }
}

/** 英字の大見出し：細く狭い → 太く広い（スクロールで） */
export function axisScrub() {
  for (const el of $$('[data-axis-scrub]')) {
    const st = { wd: 62, wg: 120 };
    const fv = getComputedStyle(el).fontVariationSettings;
    const wd1 = +(fv.match(/"wdth" ([\d.]+)/)?.[1] ?? 125), wg1 = +(fv.match(/"wght" ([\d.]+)/)?.[1] ?? 880);
    const horiz = el.closest('.fs.is-h');
    const apply = () => { el.style.setProperty('--wd', st.wd.toFixed(1)); el.style.setProperty('--wg', st.wg.toFixed(0)); };
    apply();
    gsap.to(st, {
      wd: wd1, wg: wg1, ease: 'none', onUpdate: apply,
      scrollTrigger: horiz
        ? { trigger: el.closest('.sp'), containerAnimation: spreadsTween!, start: 'left 90%', end: 'left 30%', scrub: 0.5 }
        : { trigger: el, start: 'top 95%', end: 'top 40%', scrub: 0.5 },
    });
  }
}

export function odometers() {
  for (const el of $$('[data-odo]')) {
    const strips = $$('.odo__s', el);
    ScrollTrigger.create({
      trigger: el, start: 'top 92%', once: true,
      onEnter: () => {
        gsap.to(el.querySelector('.odo__roll'), { opacity: 1, duration: 0.3 });
        strips.forEach((s, i) => {
          const d = +getComputedStyle(s.parentElement!).getPropertyValue('--d');
          gsap.fromTo(s, { yPercent: 0 }, { yPercent: -d * 10, duration: 1.1 + i * 0.08, ease: 'expo.out', delay: i * 0.04 });
        });
      },
    });
  }
}

export function parallax() {
  for (const img of $$('[data-par]')) {
    if (img.closest('.fs.is-h')) continue;
    gsap.fromTo(img, { yPercent: -7 }, { yPercent: 7, ease: 'none', scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true } });
  }
  for (const el of $$('[data-clip]')) {
    gsap.fromTo(el, { clipPath: 'inset(18% 12% 18% 12%)' }, { clipPath: 'inset(0% 0% 0% 0%)', ease: 'none', scrollTrigger: { trigger: el, start: 'top 95%', end: 'top 25%', scrub: 0.4 } });
  }
}

export function marquees() {
  for (const el of $$('[data-marquee]')) {
    const track = el.querySelector<HTMLElement>('.mq__track')!;
    const set = el.querySelector<HTMLElement>('.mq__set')!;
    const w = () => set.getBoundingClientRect().width;
    let sw = w();
    const n = Math.max(2, Math.ceil((innerWidth * 2) / Math.max(sw, 1)));
    for (let i = 1; i < n; i++) { const c = set.cloneNode(true) as HTMLElement; c.setAttribute('aria-hidden', 'true'); track.appendChild(c); }
    addEventListener('resize', () => { sw = w(); });
    let x = 0, dir = -1, skew = 0;
    const base = el.classList.contains('mq--big') ? 1.6 : 0.9;
    whileVisible(el, () => {
      if (Math.abs(speed.v) > 0.6) dir = speed.v > 0 ? -1 : 1;
      x += (base + Math.abs(speed.v) * 0.45) * dir;
      if (x <= -sw) x += sw; if (x > 0) x -= sw;
      skew = lerp(skew, clamp(-speed.v * 0.25, -10, 10), 0.1);
      track.style.transform = `translate3d(${x.toFixed(2)}px,0,0) skewX(${skew.toFixed(2)}deg)`;
    });
    if (el.classList.contains('mq--big')) {
      const items = $$('.mq__i', el);
      el.addEventListener('pointerenter', () => gsap.to(items, { '--wd': 62, duration: 0.8, ease: 'expo.out' }));
      el.addEventListener('pointerleave', () => gsap.to(items, { '--wd': 100, duration: 0.8, ease: 'expo.out' }));
    }
  }
}

/** 見開きの横流れ */
export let spreadsTween: gsap.core.Tween | null = null;
export function spreads() {
  const sec = $('[data-spreads]');
  if (!sec) return;
  sec.classList.add('is-h');
  const pin = sec.querySelector<HTMLElement>('.fs__pin')!;
  const track = sec.querySelector<HTMLElement>('[data-spread-track]')!;
  const pages = $$('.sp', track);
  const n = sec.querySelector<HTMLElement>('[data-spread-n]');
  const bar = sec.querySelector<HTMLElement>('[data-spread-bar]');
  const dist = () => track.scrollWidth - innerWidth;
  let cur = -1;
  spreadsTween = gsap.to(track, {
    x: () => -dist(), ease: 'none',
    scrollTrigger: {
      trigger: pin, pin: true, start: 'top top', end: () => `+=${dist()}`, scrub: 0.8, invalidateOnRefresh: true, anticipatePin: 1,
      onUpdate: (s) => {
        if (bar) bar.style.transform = `scaleX(${s.progress})`;
        const i = Math.min(pages.length - 1, Math.round(s.progress * (pages.length - 1)));
        if (i !== cur && n) {
          cur = i;
          const txt = String(i + 1).padStart(2, '0');
          gsap.fromTo(n, { yPercent: 60, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.5, ease: 'expo.out', onStart: () => { n.textContent = txt; } });
        }
      },
    },
  });
  // 止まるときは、いつも見開き一枚がまるごと見える位置に（スクロールが止まってから、近いページの頭へ寄せる）
  const st = spreadsTween.scrollTrigger!;
  let idle = 0;
  const snapNow = () => {
    if (!st.isActive) return;
    const d = dist();
    const pts = pages.map((p) => Math.min(1, p.offsetLeft / d));
    const v = st.progress;
    const target = pts.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), 0);
    if (Math.abs(target - v) * d < 3) return;
    const y = st.start + target * (st.end - st.start);
    if (lenis) lenis.scrollTo(y, { duration: 0.75, easing: (t: number) => 1 - Math.pow(1 - t, 3) });
    else scrollTo({ top: y, behavior: 'smooth' });
  };
  addEventListener('scroll', () => { clearTimeout(idle); idle = window.setTimeout(snapNow, 180); }, { passive: true });
  // 前後のボタン（キーボードでもめくれる）
  const go = (dir: number) => {
    const d = dist();
    const pts = pages.map((p) => Math.min(1, p.offsetLeft / d));
    const v = st.progress;
    let i = pts.reduce((bi, b, k) => (Math.abs(b - v) < Math.abs(pts[bi]! - v) ? k : bi), 0);
    i = Math.max(0, Math.min(pts.length - 1, i + dir));
    const y = st.start + pts[i]! * (st.end - st.start);
    if (lenis) lenis.scrollTo(y, { duration: 0.9 }); else scrollTo({ top: y, behavior: 'smooth' });
  };
  sec.querySelector('[data-spread-prev]')?.addEventListener('click', () => go(-1));
  sec.querySelector('[data-spread-next]')?.addEventListener('click', () => go(1));
  // 写真は見開きの中で少し遅れて流れる
  for (const img of $$('[data-par]', track)) {
    gsap.fromTo(img, { xPercent: -10, scale: 1.18 }, { xPercent: 10, scale: 1.18, ease: 'none', scrollTrigger: { trigger: img.closest('.sp'), containerAnimation: spreadsTween, start: 'left right', end: 'right left', scrub: true } });
  }
  // 見開きの文字：入ってくるときに少し遅れて揃う
  for (const p of pages) {
    const parts = $$('.sp__no, .sp__t, .sp__dl, .sp__go, .sp__q, .sp__a, .sp__p', p);
    gsap.fromTo(parts, { x: () => innerWidth * 0.12, opacity: 0 }, { x: 0, opacity: 1, ease: 'power2.out', stagger: 0.06, scrollTrigger: { trigger: p, containerAnimation: spreadsTween, start: 'left 85%', end: 'left 35%', scrub: 0.6 } });
  }
  // PC：ドラッグでもめくれる
  if (fine && lenis) {
    let down = false, sx = 0, sy = 0;
    track.addEventListener('pointerdown', (e) => { if ((e.target as HTMLElement).closest('a')) return; down = true; sx = e.clientX; sy = lenis!.scroll; track.setPointerCapture(e.pointerId); });
    track.addEventListener('pointermove', (e) => { if (!down) return; lenis!.scrollTo(sy - (e.clientX - sx) * 1.4, { immediate: false, lerp: 0.12 } as never); });
    const up = () => { if (down) { down = false; window.setTimeout(snapNow, 120); } };
    track.addEventListener('pointerup', up); track.addEventListener('pointercancel', up);
  }
}

/** 表紙：次の章が上にかぶさってくる間、表紙は留まり、写真が広がり、大見出しが遠のく */
export function coverScroll() {
  const cv = $('[data-cover]');
  if (!cv) return;
  ScrollTrigger.create({ trigger: cv, start: 'top top', end: 'bottom top', pin: true, pinSpacing: false });
  const ph = cv.querySelector<HTMLElement>('[data-cover-ph]')!;
  const tl = gsap.timeline({ scrollTrigger: { trigger: cv, start: 'top top', end: 'bottom top', scrub: true } });
  tl.to(ph, { top: 0, left: 0, width: '100%', xPercent: 0, x: 0, ease: 'none' }, 0)
    .to(cv.querySelector('.cv__mast'), { yPercent: -40, scale: 0.86, transformOrigin: '50% 0%', ease: 'none' }, 0)
    .to($$('.cv__vol, .cv__toc, .cv__copy, .cv__rsv, .cv__cap', cv), { opacity: 0, y: -40, ease: 'none', stagger: 0.02 }, 0)
    .to(cv, { '--dim': 1, ease: 'none' }, 0);
}

/** 記事の注記の番号：読んでいる段落の番号だけ太く */
export function notesFocus() {
  for (const li of $$('.notes li')) {
    const n = li.querySelector<HTMLElement>('.notes__n');
    if (!n) continue;
    gsap.fromTo(n, { '--wg': 160 }, { '--wg': 860, ease: 'none', scrollTrigger: { trigger: li, start: 'top 80%', end: 'top 40%', scrub: true } });
  }
  for (const n of $$('.steps__n')) {
    gsap.fromTo(n, { '--wd': 62, '--wg': 160 }, { '--wd': 125, '--wg': 900, ease: 'none', scrollTrigger: { trigger: n, start: 'top 95%', end: 'top 45%', scrub: true } });
  }
  for (const n of $$('.mc__en')) {
    gsap.fromTo(n, { '--wd': 62, '--wg': 200 }, { '--wd': 125, '--wg': 860, ease: 'none', scrollTrigger: { trigger: n.closest('.mc'), start: 'top 85%', end: 'top 20%', scrub: true } });
  }
}

/** 一覧の行が、スクロールの速さで少し傾く（紙がしなる） */
export function rowsSkew() {
  const lists = $$('.wi__list, .si__list, .pp__list, .qa__list, .st__list');
  if (!lists.length) return;
  let s = 0;
  gsap.ticker.add(() => {
    const t = clamp(-speed.v * 0.12, -4, 4);
    if (Math.abs(t - s) < 0.01) return;
    s = lerp(s, t, 0.12);
    for (const l of lists) l.style.transform = Math.abs(s) < 0.02 ? '' : `skewY(${s.toFixed(3)}deg)`;
  });
}

/** どこで切る？：スクロールで朱の線が下から上がり、線より下の髪が落ちる。線の高さで髪型が変わる */
export function whereToCut() {
  const sec = $('[data-wc]');
  if (!sec) return;
  sec.classList.add('is-live');
  const fig = sec.querySelector<HTMLElement>('.wc__fig')!;
  const keep = sec.querySelector<HTMLElement>('.wc__keep')!;
  const ghost = sec.querySelector<HTMLElement>('.wc__ghost')!;
  const line = sec.querySelector<HTMLElement>('.wc__line')!;
  const zones = $$<HTMLElement>('[data-wc-z]', sec);
  const cap = sec.querySelector<HTMLElement>('[data-wc-cap]');
  const capEn = sec.querySelector<HTMLElement>('[data-wc-en]');
  let cur = -1;
  // 相談メモ（端末の中だけ）に、選んだ長さを残す
  const pick = sec.querySelector<HTMLButtonElement>('[data-wc-pick]');
  const und = sec.querySelector<HTMLButtonElement>('[data-wc-undecided]');
  const readNote = () => { try { return JSON.parse(localStorage.getItem('e-note') || '{}'); } catch { return {}; } };
  const writeNote = (n: object) => { try { localStorage.setItem('e-note', JSON.stringify(n)); } catch {} };
  const syncPick = () => {
    const n = readNote();
    const z = zones[cur];
    if (pick && z) { const on = n.style === z.dataset.id; pick.setAttribute('aria-pressed', String(on)); pick.textContent = on ? `✓ ${z.querySelector('.wc__ja')!.textContent}を相談メモに入れました` : `${z.querySelector('.wc__ja')!.textContent}で相談メモに入れる`; }
    if (und) und.setAttribute('aria-pressed', String(n.style === 'undecided'));
  };
  const res = sec.querySelector<HTMLElement>('[data-wc-res]');
  const showRes = (txt: string) => {
    if (!res) return;
    res.innerHTML = '';
    if (!txt) { res.hidden = true; return; }
    res.append(txt + ' ');
    const a = document.createElement('a'); a.href = '#for-you'; a.textContent = '関連する事例を見る ↓'; res.append(a);
    res.hidden = false;
    gsap.fromTo(res, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.5 });
  };
  pick?.addEventListener('click', () => {
    const n = readNote(); const z = zones[cur]; const id = z?.dataset.id; n.style = n.style === id ? undefined : id; writeNote(n); syncPick(); dispatchEvent(new Event('e-note'));
    showRes(n.style && z ? `${z.querySelector('.wc__ja')!.textContent}で相談 — 掲載事例 ${z.querySelector('.wc__d a')?.textContent?.match(/\d+/)?.[0] ?? ''}件。` : '');
  });
  und?.addEventListener('click', () => { const n = readNote(); n.style = n.style === 'undecided' ? undefined : 'undecided'; writeNote(n); syncPick(); dispatchEvent(new Event('e-note')); showRes(n.style ? '長さは未定で相談 — 相談メモに入れました。' : ''); });
  const set = (p: number) => {
    const y = lerp(0.93, 0.3, p);
    keep.style.clipPath = `inset(0 0 ${((1 - y) * 100).toFixed(2)}% 0)`;
    ghost.style.clipPath = `inset(${(y * 100).toFixed(2)}% 0 0 0)`;
    ghost.style.transform = `translateY(${((0.93 - y) * 60).toFixed(1)}px) rotate(${((0.93 - y) * 4).toFixed(2)}deg)`;
    line.style.transform = `translateY(${(y * fig.clientHeight).toFixed(1)}px)`;
    const i = zones.findIndex((z) => y <= +z.dataset.from! && y > +z.dataset.to!);
    const k = i < 0 ? zones.length - 1 : i;
    if (k !== cur) {
      cur = k;
      zones.forEach((z, j) => z.classList.toggle('is-on', j === k));
      const z = zones[k]!;
      const ja = sec.querySelector<HTMLElement>('[data-wc-ja]');
      if (ja) ja.textContent = `${z.dataset.zj} — 長さの目安`;
      if (capEn) { capEn.textContent = z.dataset.en!; gsap.fromTo(capEn, { '--wd': 62, '--wg': 200 }, { '--wd': 125, '--wg': 900, duration: 0.7, ease: 'expo.out' }); }
      if (cap) { cap.innerHTML = z.querySelector('.wc__d')!.innerHTML; gsap.fromTo(cap, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.5 }); }
      const img = sec.querySelector<HTMLImageElement>('[data-wc-img]'), tt = sec.querySelector<HTMLElement>('[data-wc-t]'), hh = sec.querySelector<HTMLAnchorElement>('[data-wc-h]');
      if (img) { img.src = z.dataset.exImg!; gsap.fromTo(img, { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.6, ease: 'expo.out' }); }
      if (tt) tt.textContent = z.dataset.exT!;
      if (hh) hh.href = z.dataset.exH!;
      syncPick();
    }
  };
  set(0);
  ScrollTrigger.create({ trigger: sec, start: 'top top', end: '+=160%', pin: sec.querySelector('.wc__pin'), scrub: 0.4, onUpdate: (st) => set(st.progress) });
  // 髪型の名前を押すと、その高さまで線が動く
  zones.forEach((z) => z.querySelector('button')?.addEventListener('click', () => {
    const st = ScrollTrigger.getAll().find((t) => t.pin === sec.querySelector('.wc__pin'));
    if (!st) return;
    const mid = (+z.dataset.from! + +z.dataset.to!) / 2;
    const p = (0.93 - mid) / (0.93 - 0.3);
    const yy = st.start + p * (st.end - st.start);
    lenis ? lenis.scrollTo(yy, { duration: 1 }) : scrollTo({ top: yy, behavior: 'smooth' });
  }));
}

/** 相談メモに応える誌面：選んだ長さ・悩みから、事例三件と、その長さをいちばん多く担当している人を出す */
export function forYourNote() {
  const sec = $('[data-fy]');
  if (!sec) return;
  const D = JSON.parse(sec.dataset.fyJson || '{}');
  const t = sec.querySelector<HTMLElement>('[data-fy-t]')!, w = sec.querySelector<HTMLElement>('[data-fy-w]')!, sEl = sec.querySelector<HTMLElement>('[data-fy-s]')!;
  const render = () => {
    let n: { style?: string; concern?: string } = {};
    try { n = JSON.parse(localStorage.getItem('e-note') || '{}'); } catch {}
    const st = n.style && n.style !== 'undecided' ? n.style : '';
    if (!st && !n.concern) { sec.hidden = true; return; }
    const list = (D.works as { id: string; t: string; h: string; s: string; c: string[]; st: string; p: string; img: string }[])
      .filter((x) => (!st || x.s === st) && (!n.concern || x.c.includes(n.concern))).slice(0, 3);
    const lab = [st ? D.labels.style[st] : '長さは未定', n.concern ? D.labels.concern[n.concern] : ''].filter(Boolean).join(' × ');
    t.textContent = `${lab}を相談するなら。`;
    w.innerHTML = '';
    for (const x of list) {
      const a = document.createElement('a'); a.href = x.h; a.setAttribute('data-r5', 'work-link');
      const im = document.createElement('img'); im.src = x.img; im.alt = ''; im.loading = 'lazy';
      const sp = document.createElement('span'); sp.textContent = `${x.t}（${x.st}${x.p ? '・' + x.p : ''}）`;
      a.append(im, sp); w.append(a);
    }
    const b = st ? D.staff[st] : null;
    sEl.innerHTML = '';
    // 推薦の根拠は「このサイトに載っている事例の担当件数」だけ。同数なら併記し、担当のない長さでは出さない
    if (b && b.n > 0 && b.people.length) {
      sEl.append(`このサイトに載っている${b.ja}の事例では、`);
      b.people.forEach((pp: { name: string; href: string }, i: number) => { if (i) sEl.append('・'); const a = document.createElement('a'); a.href = pp.href; a.textContent = pp.name; a.setAttribute('data-r5', 'staff-link'); sEl.append(a); });
      sEl.append(` が${b.n}件${b.people.length > 1 ? 'ずつ' : ''}担当しています。`);
    }
    if (!list.length) sEl.append('この組み合わせの事例は、まだありません。相談のときに、近い例を一緒に探します。');
    sEl.append(' 相談メモは予約のページで確認・コピーできます。');
    const r = document.createElement('a'); r.href = '/reserve'; r.textContent = '相談メモを見る →'; r.setAttribute('data-r5', 'reserve'); sEl.append(' ', r);
    if (sec.hidden && !document.documentElement.classList.contains('motion')) { sec.hidden = false; return; }
    if (sec.hidden) { sec.hidden = false; gsap.fromTo(sec, { clipPath: 'inset(0% 0% 100% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.9, ease: 'expo.inOut', onComplete: () => ScrollTrigger.refresh() }); }
    else gsap.fromTo(w.children, { opacity: 0, y: 12 }, { opacity: 1, y: 0, stagger: 0.06, duration: 0.6 });
  };
  render();
  addEventListener('e-note', render);
}
