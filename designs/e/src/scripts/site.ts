/**
 * E案の小さな振る舞い。どれも無くてもページは使える（JS 無しでは：全件表示・目次はフッターへ移動・窓は表紙のまま）。
 *  1. 本日の日付   2. 目次（メニュー）   3. 絞り込み   4. 窓（PC：行に触れると写真）
 *  5. 数字を一度だけ刻む   6. 年輪を描く   7. 行→ページの View Transition   8. 一覧の表示切替
 */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const pad = (n: number, d = 2) => String(n).padStart(d, '0');

/* 1. today */
(() => {
  const d = new Date();
  const wd = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()]!;
  document.querySelectorAll<HTMLElement>('[data-today]').forEach((el) => {
    el.textContent = `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    el.setAttribute('datetime', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  });
  document.querySelectorAll<HTMLElement>('[data-today-wd]').forEach((el) => (el.textContent = wd));
})();

/* 2. menu */
(() => {
  const menu = document.getElementById('menu');
  if (!menu) return;
  const openers = document.querySelectorAll<HTMLAnchorElement>('[data-r5="menu-open"]');
  const closer = menu.querySelector<HTMLButtonElement>('[data-r5="menu-close"]')!;
  let last: HTMLElement | null = null;
  const open = (from: HTMLElement) => {
    last = from;
    menu.hidden = false;
    menu.classList.remove('is-closing');
    menu.classList.add('is-opening');
    document.documentElement.classList.add('menu-open');
    openers.forEach((o) => o.setAttribute('aria-expanded', 'true'));
    closer.focus({ preventScroll: true });
  };
  const close = () => {
    if (menu.hidden) return;
    openers.forEach((o) => o.setAttribute('aria-expanded', 'false'));
    const done = () => { menu.hidden = true; menu.classList.remove('is-closing'); document.documentElement.classList.remove('menu-open'); last?.focus({ preventScroll: true }); };
    if (reduce.matches) return done();
    menu.classList.remove('is-opening');
    menu.classList.add('is-closing');
    setTimeout(done, 230);
  };
  openers.forEach((o) => {
    o.setAttribute('role', 'button');
    o.addEventListener('click', (ev) => { ev.preventDefault(); open(o); });
  });
  closer.addEventListener('click', close);
  menu.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') close();
    if (ev.key === 'Tab') {
      const f = [...menu.querySelectorAll<HTMLElement>('a, button')];
      const first = f[0]!, lastEl = f[f.length - 1]!;
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); lastEl.focus(); }
      else if (!ev.shiftKey && document.activeElement === lastEl) { ev.preventDefault(); first.focus(); }
    }
  });
  window.addEventListener('pageshow', () => { menu.hidden = true; document.documentElement.classList.remove('menu-open'); });
})();

/* 3. filters */
document.querySelectorAll<HTMLElement>('[data-index]').forEach((ix) => {
  const bar = ix.querySelector<HTMLElement>('[data-filter]');
  if (!bar) return;
  bar.hidden = false;
  const rows = [...ix.querySelectorAll<HTMLElement>('[data-row]')];
  const cells = [...ix.querySelectorAll<HTMLElement>('[data-row-grid]')];
  const status = bar.querySelector<HTMLElement>('[data-filter-status]');
  const empty = ix.querySelector<HTMLElement>('[data-filter-empty]');
  const btns = [...bar.querySelectorAll<HTMLButtonElement>('[data-f]')];
  const apply = (key: string) => {
    const [k, v] = key.split(':');
    let n = 0;
    const test = (r: HTMLElement) => key === 'all' || (k === 'kind' && r.dataset.kind === v) || (k === 'staff' && r.dataset.staff === v) || (k === 'cat' && (r.dataset.cats ?? '').split(' ').includes(v!));
    rows.forEach((r) => { const ok = test(r); r.hidden = !ok; if (ok) n++; });
    cells.forEach((r) => { r.hidden = !test(r); });
    if (key !== 'all') ix.classList.add('is-all');
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === key)));
    if (status) status.textContent = `${n}/${rows.length}`;
    if (empty) empty.hidden = n > 0;
    // 残った行を短く光らせる（文字だけ）
    const vis = ix.dataset.view === 'photo' ? cells : rows;
    if (!reduce.matches) vis.filter((r) => !r.hidden).slice(0, 14).forEach((r, i) => r.animate([{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], { duration: 320, delay: i * 18, easing: EASE, fill: 'backwards' }));
  };
  btns.forEach((b) => b.addEventListener('click', () => apply(b.dataset.f!)));
});

/* 3b. SP: 目次の続きを開く */
document.querySelectorAll<HTMLButtonElement>('[data-show-all]').forEach((b) => {
  const ix = b.closest<HTMLElement>('[data-index]')!;
  b.hidden = false;
  b.addEventListener('click', () => { ix.classList.add('is-all'); b.closest('p')!.hidden = true; });
});

/* 4. window (PC hover / section) */
(() => {
  const win = document.querySelector<HTMLElement>('[data-window]');
  if (!win) return;
  const pc = matchMedia('(min-width: 1024px) and (hover: hover)');
  const layer = win.querySelector<HTMLElement>('[data-window-layer]')!;
  const q = (s: string) => win.querySelector<HTMLElement>(s);
  const capNo = q('[data-cap-no]'), capDate = q('[data-cap-date]'), capTitle = q('[data-cap-title]'), capMeta = q('[data-cap-meta]'), capNote = q('[data-cap-note]');
  const initial = { no: capNo?.textContent ?? '', date: capDate?.textContent ?? '', title: capTitle?.textContent ?? '', meta: capMeta?.textContent ?? '', note: capNote?.textContent ?? '' };
  let base: HTMLElement | null = null; // 節の既定（null = 表紙）
  let current: HTMLElement | null | undefined;
  let token = 0;
  const setText = (el: HTMLElement | null, t: string) => { if (el) { el.textContent = t; el.hidden = !t; } };
  const caption = (src: HTMLElement | null) => {
    const d = src?.dataset;
    setText(capNo, d ? d.peekNo ?? '' : initial.no);
    setText(capDate, d ? d.peekDate ?? '' : initial.date);
    setText(capTitle, d ? d.peekTitle ?? '' : initial.title);
    setText(capMeta, d ? d.peekMeta ?? '' : initial.meta);
    setText(capNote, d ? d.peekSample ?? '' : initial.note);
    win.classList.toggle('is-peeking', !!src);
  };
  const reveal = (node: HTMLElement) => {
    layer.append(node);
    const old = [...layer.children].slice(0, -1);
    if (reduce.matches) { old.forEach((o) => o.remove()); return; }
    const a = node.animate([{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 420, easing: EASE });
    if (node instanceof HTMLImageElement) node.animate([{ transform: 'scale(1.06)' }, { transform: 'scale(1)' }], { duration: 700, easing: EASE });
    a.finished.then(() => old.forEach((o) => o.remove())).catch(() => {});
  };
  const show = async (src: HTMLElement | null) => {
    if (src === current) return;
    current = src;
    const my = ++token;
    caption(src);
    if (!src) {
      // 表紙へ戻る：重ねた層を下ろす
      const kids = [...layer.children] as HTMLElement[];
      if (!kids.length) return;
      if (reduce.matches) return kids.forEach((k) => k.remove());
      const top = kids[kids.length - 1]!;
      top.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 360, easing: EASE, fill: 'forwards' }).finished.then(() => { if (my === token) kids.forEach((k) => k.remove()); }).catch(() => {});
      return;
    }
    const d = src.dataset;
    let node: HTMLElement;
    if (d.peekSrc) {
      const img = new Image();
      img.alt = '';
      img.sizes = '42vw';
      if (d.peekSrcset) img.srcset = d.peekSrcset;
      img.src = d.peekSrc;
      if (d.peekFocus) img.style.objectPosition = d.peekFocus;
      try { await img.decode(); } catch { /* still show */ }
      node = img;
    } else if (d.peekRings !== undefined) {
      node = document.createElement('div');
      node.className = 'win__panel';
      const svg = document.querySelector('[data-rings-src] svg');
      if (svg) { const c = svg.cloneNode(true) as SVGElement; c.classList.remove('rings--ink'); c.classList.add('rings--paper'); node.append(c); }
    } else {
      node = document.createElement('div');
      node.className = 'win__panel';
      node.innerHTML = `<p class="q">${d.peekNo ?? ''}　コラム</p><p class="qt"></p>`;
      node.querySelector('.qt')!.textContent = d.peekTitle ?? '';
    }
    if (my !== token) return;
    reveal(node);
  };
  const bind = () => {
    if (!pc.matches) return;
    document.querySelectorAll<HTMLElement>('[data-row], [data-peek-item]').forEach((r) => {
      r.addEventListener('pointerenter', () => show(r));
      r.addEventListener('focusin', () => show(r));
    });
    document.querySelectorAll<HTMLElement>('.rows, [data-peek-group]').forEach((g) => g.addEventListener('pointerleave', () => show(base)));
    const secs = [...document.querySelectorAll<HTMLElement>('[data-peek-section]')];
    if (secs.length) {
      const io = new IntersectionObserver((list) => {
        for (const e of list) if (e.isIntersecting) { const el = e.target as HTMLElement; base = el.dataset.peekSection === 'cover' ? null : el; show(base); }
      }, { rootMargin: '-45% 0px -45% 0px' });
      secs.forEach((s) => io.observe(s));
    }
  };
  bind();
})();

/* 5. tick numbers once */
(() => {
  const els = [...document.querySelectorAll<HTMLElement>('[data-tick]')];
  if (!els.length || reduce.matches) return;
  els.forEach((el) => {
    const to = Number(el.dataset.tick);
    const w = el.textContent!.trim().length;
    const t0 = performance.now();
    const dur = 700;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - t, 3);
      el.textContent = String(Math.round(to * e)).padStart(w, '0');
      if (t < 1) requestAnimationFrame(step);
    };
    el.textContent = '0'.padStart(w, '0');
    requestAnimationFrame(step);
  });
})();

/* 6. draw rings when seen */
(() => {
  const r = document.querySelectorAll<SVGElement>('[data-rings-draw] svg');
  if (!r.length || reduce.matches || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-draw'); io.unobserve(e.target); } }), { threshold: 0.3 });
  r.forEach((s) => io.observe(s));
})();

/* 7. row → page (cross-document View Transitions) */
(() => {
  const big = matchMedia('(min-width: 1024px)');
  const clear = () => document.querySelectorAll<HTMLElement>('[data-vt-on]').forEach((el) => { el.style.viewTransitionName = ''; delete el.dataset.vtOn; });
  const name = (el: Element | null | undefined, n: string) => { if (el instanceof HTMLElement || el instanceof SVGElement) { (el as HTMLElement).style.viewTransitionName = n; (el as HTMLElement).dataset.vtOn = ''; } };
  const rowFor = (url: string) => {
    const p = new URL(url).pathname.replace(/\/$/, '');
    return [...document.querySelectorAll<HTMLAnchorElement>('[data-vt-key]')].find((a) => new URL(a.href).pathname.replace(/\/$/, '') === p && !a.closest('[hidden]'));
  };
  const mark = (a: HTMLAnchorElement | undefined) => {
    // 詳細ページ（窓と見出しに固定の名前がある）では何もしない：窓→窓、見出し→見出しで移る
    if (!a || document.querySelector('[data-vt-static]')) return;
    name(a, 'entry');
    const stage = document.querySelector('[data-window] [data-window-stage]');
    if (big.matches && stage) name(stage, 'win');
    else name(a.querySelector('[data-vt-thumb]') ?? a.querySelector('[data-vt-photo]'), 'win');
  };
  window.addEventListener('pageswap', (ev: any) => {
    if (!ev.viewTransition || !ev.activation?.entry?.url) return;
    clear();
    mark(rowFor(ev.activation.entry.url));
  });
  window.addEventListener('pagereveal', (ev: any) => {
    if (!ev.viewTransition) return;
    const from = (window as any).navigation?.activation?.from?.url;
    if (from) mark(rowFor(from));
    ev.viewTransition.finished.finally(clear);
  });
  window.addEventListener('pageshow', clear);
})();

/* 8. works list view: 写真 / 行 */
(() => {
  const sw = document.querySelector<HTMLElement>('[data-view-switch]');
  if (!sw) return;
  sw.hidden = false;
  const root = document.querySelector<HTMLElement>('[data-view-root]')!;
  const btns = [...sw.querySelectorAll<HTMLButtonElement>('button')];
  const set = (v: string) => {
    root.dataset.view = v;
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    try { sessionStorage.setItem('trunk-e-view', v); } catch {}
  };
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.v!)));
  try { const v = sessionStorage.getItem('trunk-e-view'); if (v) set(v); } catch {}
})();
