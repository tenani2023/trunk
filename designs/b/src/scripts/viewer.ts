/**
 * 写真ビューア。a[data-viewer] をタップすると、その写真が壁の位置から画面いっぱいへ伸びる（FLIP）。
 * - 左右スワイプ・←→ キーで隣へ、下へスワイプ・Esc・戻る・「閉じる」・写真の外のタップで元の位置へ縮む
 * - 開いている間は history に 1 つ積む（state に group と slug。戻る＝閉じる、進む＝開き直す）
 * - 状態は closed / opening / open / switching / closing の 5 つ。古いアニメーションの完了は世代番号で無視する
 * - 開いている間は背景を inert にし、フォーカスをビューアの中に閉じ込める
 * - prefers-reduced-motion では動かさずに切り替える（ドラッグ中の追従も止める）
 */
interface Item {
  slug: string; no: string; href: string; title: string; alt: string; focus: string;
  treatment: string; staffName: string | null; staffHref: string | null; menu: string;
  price: string | null; minutes: string | null; sample: boolean; sampleLabel: string; full: string; reserve: string;
}
type State = 'closed' | 'opening' | 'open' | 'switching' | 'closing';

const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const T_HOVER = 300;
const T_REVEAL = 800;
const T_PHOTO = 1200;
// ビューアは写真を確かめる道具なので、開閉は短く（240ms／200ms）。ページの演出の時間とは分ける
const T_OPEN = 240;
const T_CLOSE = 200;

const root = document.getElementById('viewer') as HTMLElement | null;
if (root) init(root);

function init(root: HTMLElement) {
  const $ = <T extends Element>(s: string) => root.querySelector(s) as T;
  const main = $<HTMLElement>('.vw__main');
  const stage = $<HTMLElement>('[data-vw-stage]');
  const side = $<HTMLElement>('[data-vw-side]');
  const img = $<HTMLImageElement>('[data-vw-img]');
  const info = $<HTMLElement>('[data-vw-info]');
  const closeBtn = $<HTMLButtonElement>('[data-vw-close]');
  const prevBtn = $<HTMLButtonElement>('[data-vw-prev]');
  const nextBtn = $<HTMLButtonElement>('[data-vw-next]');
  const live = document.createElement('p');
  live.className = 'sr';
  live.setAttribute('aria-live', 'polite');
  root.append(live);
  const rm = matchMedia('(prefers-reduced-motion: reduce)');
  const still = () => rm.matches;

  let state: State = 'closed';
  let gen = 0;
  let group = '';
  let data: Item[] = [];
  let anchors: HTMLAnchorElement[] = [];
  let pos = 0;
  let hidden: HTMLAnchorElement | null = null;
  let returnFocus: HTMLElement | null = null;
  let ratio = 0.8;

  // 目次（#menu）は自分で inert を管理するので触らない
  const background = () => [...document.body.children].filter((el) => el !== root && el.id !== 'menu' && el.tagName !== 'SCRIPT') as HTMLElement[];
  let reopen: { g: string; slug: string } | null = null;
  const visibleAnchors = (g: string) =>
    [...document.querySelectorAll<HTMLAnchorElement>(`a[data-viewer="${g}"]`)].filter((a) => !a.hidden && a.offsetParent !== null);
  const item = () => data[Number(anchors[pos]!.dataset.index)]!;
  const thumbOf = (a: HTMLAnchorElement) => a.querySelector('img') as HTMLImageElement;
  const inView = (r: DOMRect) => r.bottom > 0 && r.top < innerHeight && r.width > 0;
  const px = (el: Element, k: string) => parseFloat(getComputedStyle(el).getPropertyValue(k)) || 0;

  function load(g: string) {
    const json = document.querySelector(`script[data-plates="${g}"]`);
    if (!json) return false;
    group = g;
    data = JSON.parse(json.textContent || '[]');
    anchors = visibleAnchors(g);
    return anchors.length > 0;
  }

  document.addEventListener('click', (e) => {
    const a = (e.target as Element | null)?.closest?.('a[data-viewer]') as HTMLAnchorElement | null;
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (state !== 'closed' || !load(a.dataset.viewer!)) return;
    e.preventDefault();
    pos = Math.max(0, anchors.indexOf(a));
    open(true);
  });

  function fit() {
    let w: number, h: number;
    if (innerWidth >= 900) {
      // PC：写真とラベルをひと組に。写真の幅は、ラベルの列と間を除いた残り
      w = main.clientWidth - px(main, 'padding-left') - px(main, 'padding-right') - side.offsetWidth - px(main, 'column-gap');
      h = main.clientHeight - px(main, 'padding-top') - px(main, 'padding-bottom');
    } else {
      w = stage.clientWidth - px(stage, 'padding-left') - px(stage, 'padding-right');
      h = stage.clientHeight - px(stage, 'padding-top') - px(stage, 'padding-bottom');
    }
    w = Math.max(w, 120); h = Math.max(h, 150);
    let W = w, H = w / ratio;
    if (H > h) { H = h; W = h * ratio; }
    img.style.width = `${Math.round(W)}px`;
    img.style.height = `${Math.round(H)}px`;
  }

  function fill() {
    const d = item();
    const t = thumbOf(anchors[pos]!);
    img.src = t.currentSrc || t.src;
    img.alt = d.alt;
    img.style.objectPosition = d.focus;
    const want = d.full;
    const hi = new Image();
    hi.src = want;
    hi.decode().then(() => { if (state !== 'closed' && item().full === want) img.src = want; }).catch(() => {});
    const set = (s: string, v: string) => root.querySelectorAll(s).forEach((x) => (x.textContent = v));
    set('[data-vw-pos]', String(pos + 1).padStart(2, '0'));
    set('[data-vw-total]', String(anchors.length).padStart(2, '0'));
    set('[data-vw-no]', d.no);
    set('[data-vw-title]', d.title);
    set('[data-vw-sample]', d.sample ? d.sampleLabel : '');
    const staff = $<HTMLElement>('[data-vw-staff]');
    staff.textContent = '';
    if (d.staffName && d.staffHref) { const l = document.createElement('a'); l.href = d.staffHref; l.textContent = d.staffName; l.dataset.r5 = 'staff-link'; staff.append(l); }
    else staff.textContent = '—';
    set('[data-vw-menu]', d.menu || '—');
    set('[data-vw-price]', d.price ? `${d.price}${d.minutes ? `　約${d.minutes}` : ''}` : '—');
    $<HTMLAnchorElement>('[data-vw-more]').href = d.href;
    $<HTMLAnchorElement>('[data-vw-reserve]').href = d.reserve;
    prevBtn.disabled = pos === 0;
    nextBtn.disabled = pos === anchors.length - 1;
    if ((document.activeElement === prevBtn && prevBtn.disabled) || (document.activeElement === nextBtn && nextBtn.disabled)) {
      (prevBtn.disabled ? nextBtn : prevBtn).focus({ preventScroll: true });
    }
    live.textContent = `${pos + 1}枚目／${anchors.length}枚：${d.title}`;
  }

  function hideThumb(a: HTMLAnchorElement | null) {
    if (hidden && hidden !== a) hidden.style.visibility = '';
    hidden = a;
    if (a) a.style.visibility = 'hidden';
  }

  function setModal(on: boolean) {
    document.documentElement.style.overflow = on ? 'hidden' : '';
    document.documentElement.classList.toggle('is-modal', on);
    background().forEach((el) => (el.inert = on));
  }

  /** r0（壁の写真）と、変形なしのビューアの写真との差で FLIP。start は閉じ始めの変形（ドラッグ中など） */
  const flip = (r0: DOMRect, dir: 'in' | 'out', ms: number, start = 'none') => {
    const r1 = img.getBoundingClientRect();
    const at = `translate(${r0.left - r1.left}px, ${r0.top - r1.top}px) scale(${r0.width / r1.width}, ${r0.height / r1.height})`;
    const frames = dir === 'in' ? [{ transform: at }, { transform: 'none' }] : [{ transform: start, opacity: 1 }, { transform: at, opacity: 1 }];
    return img.animate(frames, { duration: ms, easing: EASE, fill: 'forwards' });
  };

  function open(push: boolean) {
    const my = ++gen;
    const a = anchors[pos]!;
    returnFocus = a;
    const r0 = thumbOf(a).getBoundingClientRect();
    ratio = r0.width && r0.height ? r0.width / r0.height : 0.8;
    root.hidden = false;
    root.classList.remove('is-closing');
    img.style.transform = '';
    img.style.opacity = '';
    fill();
    fit();
    setModal(true);
    hideThumb(a);
    state = 'opening';
    if (!still() && inView(r0)) {
      const an = flip(r0, 'in', T_OPEN);
      an.finished.then(() => { if (gen === my) { an.cancel(); state = 'open'; } }, () => {});
    } else state = 'open';
    requestAnimationFrame(() => root.classList.add('is-open'));
    if (push) history.pushState({ ...(history.state || {}), viewer: { g: group, slug: item().slug } }, '');
    closeBtn.focus({ preventScroll: true });
    document.addEventListener('keydown', onKey);
    addEventListener('resize', onResize);
  }

  function close(fromHistory = false) {
    if (state === 'closed' || state === 'closing') return;
    // 切り替えの途中なら、表示を行き先の写真にそろえてから縮める
    if (state === 'switching') { img.getAnimations().forEach((x) => x.cancel()); img.style.opacity = ''; fill(); fit(); info.classList.remove('is-swap'); }
    const my = ++gen;
    state = 'closing';
    removeEventListener('resize', onResize);
    const a = anchors[pos]!;
    // スクロール位置は動かさない。元の写真が画面の外なら、縮めずに静かに消す
    const r0 = thumbOf(a).getBoundingClientRect();
    const toWall = inView(r0);
    if (toWall) hideThumb(a); else hideThumb(null);
    root.classList.add('is-closing');
    root.classList.remove('is-open');
    const done = () => {
      if (gen !== my) return;
      img.getAnimations().forEach((x) => x.cancel());
      img.style.transform = '';
      img.style.opacity = '';
      reset();
    };
    if (still()) done();
    else {
      const current = img.getAnimations();
      current.forEach((x) => x.commitStyles?.());
      current.forEach((x) => x.cancel());
      const start = img.style.transform || 'none';
      img.style.transform = '';
      img.style.opacity = '';
      (toWall ? flip(r0, 'out', T_CLOSE, start) : img.animate([{ transform: start, opacity: 1 }, { transform: start, opacity: 0 }], { duration: T_HOVER, easing: EASE, fill: 'forwards' })).finished.then(done, done);
    }
    if (!fromHistory && history.state?.viewer) history.back();
  }

  /** 閉じた状態へ完全に戻す（通常の終了・bfcache 復帰の両方で使う） */
  function reset() {
    state = 'closed';
    root.hidden = true;
    root.classList.remove('is-open', 'is-closing');
    hideThumb(null);
    setModal(false);
    document.removeEventListener('keydown', onKey);
    removeEventListener('resize', onResize);
    info.classList.remove('is-swap');
    returnFocus?.focus({ preventScroll: true });
    // 閉じている途中に「進む」が押されていたら、その写真で開き直す
    if (reopen) { const v = reopen; reopen = null; if (load(v.g)) { const i = anchors.findIndex((a) => a.dataset.slug === v.slug); if (i >= 0) { pos = i; open(false); } } }
  }

  function go(delta: number, fromX = 0) {
    if (state !== 'open') return;
    const next = pos + delta;
    if (next < 0 || next >= anchors.length) {
      if (fromX && !still()) img.animate([{ transform: `translateX(${fromX}px)` }, { transform: 'none' }], { duration: T_OPEN, easing: EASE });
      return;
    }
    pos = next;
    const a = anchors[pos]!;
    hideThumb(a);
    returnFocus = a;
    if (history.state?.viewer) history.replaceState({ ...history.state, viewer: { g: group, slug: item().slug } }, '');
    if (still()) { fill(); fit(); return; }
    const my = ++gen;
    state = 'switching';
    info.classList.add('is-swap');
    const out = img.animate(
      [{ transform: `translateX(${fromX}px)`, opacity: 1 }, { transform: `translateX(${-delta * 48 + fromX * 0.2}px)`, opacity: 0 }],
      { duration: 160, easing: EASE, fill: 'forwards' },
    );
    out.finished.then(() => {
      if (gen !== my) return;
      fill();
      fit();
      out.cancel();
      info.classList.remove('is-swap');
      if (still()) { state = 'open'; return; }
      img.animate([{ transform: `translateX(${delta * 48}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: T_OPEN, easing: EASE })
        .finished.then(() => { if (gen === my) state = 'open'; }, () => {});
    }, () => {});
  }

  function onResize() {
    img.getAnimations().forEach((x) => x.finish());
    fit();
  }

  function onKey(e: KeyboardEvent) {
    if (state === 'closing' && e.key !== 'Tab') return;
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (e.key === 'Tab') {
      const f = [...root.querySelectorAll<HTMLElement>('a[href], button:not(:disabled)')].filter((x) => x.offsetParent !== null);
      const first = f[0], last = f[f.length - 1];
      if (!f.includes(document.activeElement as HTMLElement)) { e.preventDefault(); first?.focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  }

  closeBtn.addEventListener('click', () => close());
  prevBtn.addEventListener('click', () => go(-1));
  nextBtn.addEventListener('click', () => go(1));

  // 戻る＝閉じる、進む＝同じ写真で開き直す
  addEventListener('popstate', (e) => {
    const v = (e.state as { viewer?: { g: string; slug: string } } | null)?.viewer;
    if (!v && state !== 'closed') { reopen = null; close(true); }
    else if (v && state === 'closing') reopen = v;
    else if (v && state === 'closed' && load(v.g)) {
      const i = anchors.findIndex((a) => a.dataset.slug === v.slug);
      if (i >= 0) { pos = i; open(false); }
    }
  });
  // 別ページへ移るときは、閉じた状態として履歴に残す（戻ったときに開いたままにしない）
  root.querySelectorAll<HTMLAnchorElement>('[data-vw-more], [data-vw-reserve], [data-vw-staff]').forEach((l) =>
    l.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      if (history.state?.viewer) history.replaceState({ ...history.state, viewer: undefined }, '');
    }),
  );

  // スワイプ（横：前後、下：閉じる）
  let sx = 0, sy = 0, dx = 0, dy = 0, dragging = false, pid = -1;
  stage.addEventListener('pointerdown', (e) => {
    if (state !== 'open' || (e.pointerType === 'mouse' && e.button !== 0)) return;
    dragging = true; pid = e.pointerId; sx = e.clientX; sy = e.clientY; dx = dy = 0;
    stage.setPointerCapture(pid);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== pid) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    if (still()) return;
    if (Math.abs(dx) > Math.abs(dy)) img.style.transform = `translateX(${dx * 0.9}px)`;
    else if (dy > 0) img.style.transform = `translateY(${dy * 0.6}px) scale(${1 - Math.min(dy, 300) / 1500})`;
  });
  const restore = () => {
    const t = img.style.transform;
    img.style.transform = '';
    if (t && !still()) img.animate([{ transform: t }, { transform: 'none' }], { duration: T_OPEN, easing: EASE });
  };
  stage.addEventListener('pointerup', (e) => {
    if (!dragging || e.pointerId !== pid) return;
    dragging = false;
    const x = still() ? 0 : dx * 0.9;
    if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy)) { img.style.transform = ''; go(dx < 0 ? 1 : -1, x); }
    else if (dy > 96 && dy > Math.abs(dx)) close();
    else restore();
  });
  stage.addEventListener('pointercancel', (e) => { if (e.pointerId === pid && dragging) { dragging = false; restore(); } });
  // 写真の外（余白）をタップしても閉じる
  stage.addEventListener('click', (e) => { if (e.target === stage && Math.abs(dx) < 4 && Math.abs(dy) < 4) close(); });

  // 動き抑制に切り替わったら、途中の動きを終わらせる
  rm.addEventListener?.('change', () => { if (rm.matches) { img.getAnimations().forEach((x) => x.finish()); img.style.transform = ''; } });

  // bfcache から戻ったとき、開いたままにしない
  addEventListener('pageshow', (e) => {
    if (!(e as PageTransitionEvent).persisted) return;
    if (state !== 'closed') { gen++; reopen = null; img.getAnimations().forEach((x) => x.cancel()); img.style.transform = ''; reset(); }
    // 履歴に「開いている」が残っていたら、閉じた状態に書き換える
    if (history.state?.viewer) history.replaceState({ ...history.state, viewer: undefined }, '');
  });
}
