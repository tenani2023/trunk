/**
 * 写真ビューア。a[data-viewer] をタップすると、その写真が壁の位置から画面いっぱいへ伸びる（FLIP）。
 * - 左右スワイプ・←→ キーで隣へ、下へスワイプ・Esc・戻る・「閉じる」で元の位置へ縮む
 * - 開いている間は history に 1 つ積む（ブラウザの「戻る」で閉じる）
 * - prefers-reduced-motion では動かさずに切り替える
 */
interface Item {
  slug: string; no: string; href: string; title: string; alt: string; focus: string;
  treatment: string; staffName: string | null; staffHref: string | null; menu: string;
  price: string | null; minutes: string | null; sample: boolean; sampleLabel: string; full: string; reserve: string;
}

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const T_PHOTO = 1200;
const T_REVEAL = 800;
const T_HOVER = 300;

const root = document.getElementById('viewer') as HTMLElement | null;
if (root) init(root);

function init(root: HTMLElement) {
  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  const stage = $<HTMLElement>('[data-vw-stage]');
  const img = $<HTMLImageElement>('[data-vw-img]');
  const info = $<HTMLElement>('[data-vw-info]');
  const closeBtn = $<HTMLButtonElement>('[data-vw-close]');
  const prevBtn = $<HTMLButtonElement>('[data-vw-prev]');
  const nextBtn = $<HTMLButtonElement>('[data-vw-next]');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  let data: Item[] = [];
  let anchors: HTMLAnchorElement[] = [];
  let pos = 0;
  let isOpen = false;
  let busy = false;
  let pushed = false;
  let ignorePop = false;
  let current: HTMLAnchorElement | null = null;
  let ratio = 0.8;

  const visibleAnchors = (g: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>(`a[data-viewer="${g}"]`)].filter((a) => a.offsetParent !== null);

  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[data-viewer]') as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const g = a.dataset.viewer!;
    const json = document.querySelector(`script[data-plates="${g}"]`);
    if (!json) return;
    e.preventDefault();
    data = JSON.parse(json.textContent || '[]');
    anchors = visibleAnchors(g);
    pos = Math.max(0, anchors.indexOf(a));
    open(a);
  });

  const item = () => data[Number(anchors[pos]!.dataset.index)]!;
  const thumbOf = (a: HTMLAnchorElement) => a.querySelector('img') as HTMLImageElement;

  const main = root.querySelector('.vw__main') as HTMLElement;
  const side = $<HTMLElement>('[data-vw-side]');
  function fit() {
    const px = (el: Element, k: string) => parseFloat(getComputedStyle(el).getPropertyValue(k)) || 0;
    let w: number, h: number;
    if (innerWidth >= 900) {
      // PC：写真とラベルをひと組に。写真の幅は、ラベルの列（300px）と間（88px）を除いた残り
      w = main.clientWidth - px(main, 'padding-left') - px(main, 'padding-right') - side.offsetWidth - px(main, 'column-gap');
      h = main.clientHeight - px(main, 'padding-top') - px(main, 'padding-bottom');
    } else {
      w = stage.clientWidth - px(stage, 'padding-left') - px(stage, 'padding-right');
      h = stage.clientHeight - px(stage, 'padding-top') - px(stage, 'padding-bottom');
    }
    let W = w, H = w / ratio;
    if (H > h) { H = h; W = h * ratio; }
    img.style.width = `${Math.round(W)}px`;
    img.style.height = `${Math.round(H)}px`;
  }

  function fill(swap = false) {
    const d = item();
    const a = anchors[pos]!;
    const t = thumbOf(a);
    img.src = t.currentSrc || t.src;
    img.alt = d.alt;
    img.style.objectPosition = d.focus;
    const want = d.full;
    const hi = new Image();
    hi.src = want;
    hi.decode().then(() => { if (item().full === want) img.src = want; }).catch(() => {});
    const set = (s: string, v: string) => { const el = root.querySelectorAll(s); el.forEach((x) => (x.textContent = v)); };
    set('[data-vw-pos]', String(pos + 1).padStart(2, '0'));
    set('[data-vw-total]', String(anchors.length).padStart(2, '0'));
    set('[data-vw-no]', d.no);
    set('[data-vw-title]', d.title);
    set('[data-vw-sample]', d.sample ? d.sampleLabel : '');
    const staff = root.querySelector('[data-vw-staff]')!;
    staff.innerHTML = '';
    if (d.staffName && d.staffHref) { const l = document.createElement('a'); l.href = d.staffHref; l.textContent = d.staffName; l.dataset.r5 = 'staff-link'; staff.append(l); }
    else staff.textContent = '—';
    set('[data-vw-menu]', d.menu || '—');
    set('[data-vw-price]', [d.price, d.minutes && `約${d.minutes}`].filter(Boolean).join('　') || '—');
    ($<HTMLAnchorElement>('[data-vw-more]')).href = d.href;
    ($<HTMLAnchorElement>('[data-vw-reserve]')).href = d.reserve;
    prevBtn.disabled = pos === 0;
    nextBtn.disabled = pos === anchors.length - 1;
    if (!swap) return;
  }

  function lock(on: boolean) {
    document.documentElement.style.overflow = on ? 'hidden' : '';
  }

  function inView(r: DOMRect) { return r.bottom > 0 && r.top < innerHeight && r.width > 0; }

  function flipFrom(r0: DOMRect, ms: number) {
    const r1 = img.getBoundingClientRect();
    const sx = r0.width / r1.width, sy = r0.height / r1.height;
    return img.animate(
      [{ transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${sx}, ${sy})` }, { transform: 'none' }],
      { duration: ms, easing: EASE },
    );
  }
  function flipTo(r0: DOMRect, ms: number) {
    const r1 = img.getBoundingClientRect();
    const sx = r0.width / r1.width, sy = r0.height / r1.height;
    return img.animate(
      [{ transform: 'none' }, { transform: `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${sx}, ${sy})` }],
      { duration: ms, easing: EASE, fill: 'forwards' },
    );
  }

  function open(a: HTMLAnchorElement) {
    if (isOpen || busy) return;
    isOpen = true;
    current = a;
    const t = thumbOf(a);
    const r0 = t.getBoundingClientRect();
    ratio = r0.width && r0.height ? r0.width / r0.height : 0.8;
    root.hidden = false;
    root.classList.remove('is-closing');
    fill();
    fit();
    lock(true);
    a.style.visibility = 'hidden';
    if (!reduce.matches && inView(r0)) {
      busy = true;
      flipFrom(r0, T_PHOTO).finished.finally(() => (busy = false));
    }
    requestAnimationFrame(() => root.classList.add('is-open'));
    if (!pushed) { history.pushState({ ...(history.state || {}), viewer: true }, ''); pushed = true; }
    closeBtn.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey);
    addEventListener('resize', fit);
  }

  function close(fromPop = false) {
    if (!isOpen) return;
    isOpen = false;
    document.removeEventListener('keydown', onKey);
    removeEventListener('resize', fit);
    const a = anchors[pos]!;
    if (current && current !== a) current.style.visibility = '';
    let r0 = thumbOf(a).getBoundingClientRect();
    if (!inView(r0)) {
      // 背景で隠れている間に、元の写真が見える位置まで壁を動かしておく
      lock(false);
      a.scrollIntoView({ block: 'center', behavior: 'instant' as ScrollBehavior });
      lock(true);
      r0 = thumbOf(a).getBoundingClientRect();
    }
    a.style.visibility = 'hidden';
    root.classList.add('is-closing');
    root.classList.remove('is-open');
    const done = () => {
      root.hidden = true;
      root.classList.remove('is-closing');
      img.getAnimations().forEach((x) => x.cancel());
      img.style.transform = '';
      a.style.visibility = '';
      lock(false);
      a.focus({ preventScroll: true });
      busy = false;
    };
    if (reduce.matches) done();
    else { busy = true; flipTo(r0, T_REVEAL).finished.then(done, done); }
    if (pushed && !fromPop) { ignorePop = true; history.back(); }
    pushed = false;
  }

  function go(delta: number, fromX = 0) {
    const next = pos + delta;
    if (next < 0 || next >= anchors.length || busy) {
      if (fromX) img.animate([{ transform: `translateX(${fromX}px)` }, { transform: 'none' }], { duration: T_REVEAL, easing: EASE });
      return;
    }
    const prevA = anchors[pos]!;
    pos = next;
    const a = anchors[pos]!;
    prevA.style.visibility = '';
    a.style.visibility = 'hidden';
    current = a;
    if (reduce.matches) { fill(); fit(); return; }
    busy = true;
    info.classList.add('is-swap');
    const out = img.animate(
      [{ transform: `translateX(${fromX}px)`, opacity: 1 }, { transform: `translateX(${-delta * 48 + fromX * 0.2}px)`, opacity: 0 }],
      { duration: T_HOVER, easing: EASE, fill: 'forwards' },
    );
    out.finished.then(() => {
      fill();
      fit();
      out.cancel();
      info.classList.remove('is-swap');
      img.animate(
        [{ transform: `translateX(${delta * 48}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }],
        { duration: T_REVEAL, easing: EASE },
      ).finished.finally(() => (busy = false));
    });
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'Tab') {
      const f = [...root.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')].filter((x) => x.offsetParent !== null);
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  }

  closeBtn.addEventListener('click', () => close());
  prevBtn.addEventListener('click', () => go(-1));
  nextBtn.addEventListener('click', () => go(1));
  addEventListener('popstate', () => {
    if (ignorePop) { ignorePop = false; return; }
    if (isOpen) close(true);
  });
  // 別ページへ移る前に history の積みを外さない（詳しく見る → 戻る で一覧に戻れるように、閉じた状態で記録）
  root.querySelectorAll<HTMLAnchorElement>('[data-vw-more], [data-vw-reserve]').forEach((l) =>
    l.addEventListener('click', () => { if (pushed) history.replaceState({ ...(history.state || {}), viewer: false }, ''); }),
  );

  // swipe
  let sx = 0, sy = 0, dx = 0, dy = 0, dragging = false, pid = -1;
  stage.addEventListener('pointerdown', (e) => {
    if (busy || (e.pointerType === 'mouse' && e.button !== 0)) return;
    dragging = true; pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = dy = 0;
    stage.setPointerCapture(pid);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pid) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    if (Math.abs(dx) > Math.abs(dy)) img.style.transform = `translateX(${dx * 0.9}px)`;
    else if (dy > 0) { img.style.transform = `translateY(${dy * 0.6}px) scale(${1 - Math.min(dy, 300) / 1500})`; }
  });
  const end = (e: PointerEvent) => {
    if (!dragging || e.pointerId !== pid) return;
    dragging = false;
    const x = dx * 0.9;
    img.style.transform = '';
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1, x);
    else if (dy > 96 && dy > Math.abs(dx)) close();
    else if (Math.abs(dx) > 4 || Math.abs(dy) > 4) img.animate([{ transform: Math.abs(dx) > Math.abs(dy) ? `translateX(${x}px)` : `translateY(${dy * 0.6}px)` }, { transform: 'none' }], { duration: T_REVEAL, easing: EASE });
  };
  stage.addEventListener('pointerup', end);
  stage.addEventListener('pointercancel', end);
  // 写真の外（余白）をタップしても閉じる
  stage.addEventListener('click', (e) => { if (e.target === stage && Math.abs(dx) < 4 && Math.abs(dy) < 4) close(); });

  // bfcache から戻ったとき、開いたままにしない
  addEventListener('pageshow', (e) => {
    if ((e as PageTransitionEvent).persisted && isOpen) {
      isOpen = false; root.hidden = true; root.classList.remove('is-open'); lock(false);
      anchors.forEach((a) => (a.style.visibility = ''));
    }
  });
}
