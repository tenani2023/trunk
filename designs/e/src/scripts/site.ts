/**
 * E案の小さな振る舞い。どれも無くてもページは使える（JS 無しでは：全件表示・目次はフッターへ移動・窓は表紙のまま）。
 *  1. 本日の日付   2. 目次（メニュー）   3. 絞り込み・続きを開く   4. 窓（PC：行に触れると写真）
 *  5. 数字を一度だけ刻む   6. 年輪（描く・行と連動）   7. 一覧の表示切替   8. 動き抑制への切り替え
 * 行→ページの View Transition は public/vt.js（head で同期読み込み）。
 */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
const pad = (n: number, d = 2) => String(n).padStart(d, '0');

/* 1. today：静的 HTML では「更新」＝ビルド日。JS が動けば「本日」＝今日 */
const setToday = () => {
  const d = new Date();
  const wd = ['日', '月', '火', '水', '木', '金', '土'][d.getDay()]!;
  document.querySelectorAll<HTMLElement>('[data-today]').forEach((el) => {
    el.textContent = `${pad(d.getMonth() + 1)}.${pad(d.getDate())}`;
    el.setAttribute('datetime', `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
  });
  document.querySelectorAll<HTMLElement>('[data-today-wd]').forEach((el) => (el.textContent = wd));
  document.querySelectorAll<HTMLElement>('[data-today-k]').forEach((el) => (el.textContent = el.dataset.todayK || '本日'));
};
setToday();
window.addEventListener('pageshow', (e) => { if (e.persisted) setToday(); });

/* 2. menu */
(() => {
  const menu = document.getElementById('menu');
  if (!menu) return;
  const openers = [...document.querySelectorAll<HTMLAnchorElement>('[data-r5="menu-open"]')];
  const closer = menu.querySelector<HTMLButtonElement>('[data-r5="menu-close"]')!;
  const bg = [...document.querySelectorAll<HTMLElement>('body > .frame, body > .ft, body > .tab, body > .demo, body > .skip')];
  let last: HTMLElement | null = null;
  const settle = () => {
    menu.hidden = true;
    menu.classList.remove('is-opening', 'is-closing');
    document.documentElement.classList.remove('menu-open');
    openers.forEach((o) => o.setAttribute('aria-expanded', 'false'));
    bg.forEach((b) => (b.inert = false));
  };
  const open = (from: HTMLElement) => {
    last = from;
    menu.hidden = false;
    menu.classList.remove('is-closing');
    menu.classList.add('is-opening');
    document.documentElement.classList.add('menu-open');
    openers.forEach((o) => o.setAttribute('aria-expanded', 'true'));
    bg.forEach((b) => (b.inert = true));
    closer.focus({ preventScroll: true });
  };
  const close = () => {
    if (menu.hidden) return;
    const done = () => { settle(); last?.focus({ preventScroll: true }); };
    if (reduce.matches) return done();
    menu.classList.remove('is-opening');
    menu.classList.add('is-closing');
    setTimeout(done, 180);
  };
  openers.forEach((o) => {
    o.setAttribute('role', 'button');
    o.addEventListener('click', (ev) => { ev.preventDefault(); open(o); });
    o.addEventListener('keydown', (ev) => { if (ev.key === ' ') { ev.preventDefault(); open(o); } });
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
  window.addEventListener('pageshow', settle);
})();

/* 2b. SP：表紙の上では下の帯を出さない（表紙を過ぎたら出す） */
(() => {
  // 表紙があるページは表紙（と説明）を過ぎてから、ほかのページはヘッダーが画面から出てから
  const cover = document.querySelector<HTMLElement>('.win--cover .win__stage') ?? document.querySelector<HTMLElement>('.hd');
  const root = document.documentElement;
  if (!cover || !('IntersectionObserver' in window)) { root.classList.add('tab-on'); return; }
  root.classList.add('tab-wait');
  new IntersectionObserver(([e]) => root.classList.toggle('tab-on', !e!.isIntersecting), { rootMargin: '0px 0px -40% 0px' }).observe(cover);
})();

/* 3. filters（単一選択：種類・担当・施術のどれか一つ） */
document.querySelectorAll<HTMLElement>('[data-index]').forEach((ix) => {
  ix.classList.add('is-enhanced');
  const rows = [...ix.querySelectorAll<HTMLElement>('[data-row]')];
  const cells = [...ix.querySelectorAll<HTMLElement>('[data-row-grid]')];
  const more = ix.querySelector<HTMLButtonElement>('[data-show-all]');
  const showAll = () => { ix.classList.add('is-all'); if (more) more.closest('p')!.hidden = true; };
  if (more) {
    more.hidden = false;
    more.addEventListener('click', () => {
      const firstHidden = rows.find((r) => r.hasAttribute('data-over') && !r.hidden);
      showAll();
      firstHidden?.querySelector<HTMLElement>('a')?.focus();
    });
  }
  const bar = ix.querySelector<HTMLElement>('[data-filter]');
  if (!bar) return;
  bar.hidden = false;
  const status = bar.querySelector<HTMLElement>('[data-filter-status]');
  const reset = bar.querySelector<HTMLButtonElement>('[data-filter-reset]');
  const empty = ix.querySelector<HTMLElement>('[data-filter-empty]');
  const btns = [...bar.querySelectorAll<HTMLButtonElement>('[data-f]')];
  const mons = [...ix.querySelectorAll<HTMLElement>('[data-mon]')];
  const sum = bar.querySelector<HTMLElement>('[data-filter-sum]');
  const toggle = bar.querySelector<HTMLButtonElement>('[data-filter-toggle]');
  const body = bar.querySelector<HTMLElement>('[data-filter-body]');
  if (toggle && body) {
    const wide = matchMedia('(min-width: 1024px)');
    const setOpen = (o: boolean) => { toggle.setAttribute('aria-expanded', String(o)); body.hidden = !o; };
    setOpen(wide.matches);
    toggle.addEventListener('click', () => setOpen(toggle.getAttribute('aria-expanded') !== 'true'));
    wide.addEventListener('change', () => setOpen(wide.matches));
  }
  const apply = (key: string) => {
    const [k, v] = key.split(':');
    const test = (r: HTMLElement) => key === 'all' || (k === 'kind' && r.dataset.kind === v) || (k === 'staff' && r.dataset.staff === v) || (k === 'cat' && (r.dataset.cats ?? '').split(' ').includes(v!));
    let n = 0;
    rows.forEach((r) => { const ok = test(r); r.hidden = !ok; if (ok) n++; });
    cells.forEach((r) => { r.hidden = !test(r); });
    mons.forEach((m) => {
      let el = m.nextElementSibling as HTMLElement | null, any = false;
      while (el && !el.hasAttribute('data-mon')) { if (el.hasAttribute('data-row') && !el.hidden) { any = true; break; } el = el.nextElementSibling as HTMLElement | null; }
      m.hidden = !any;
    });
    if (key !== 'all') showAll();
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.f === key)));
    const label = btns.find((b) => b.dataset.f === key)?.dataset.label ?? '';
    if (status) status.textContent = key === 'all' ? `${n}件` : `${label}　${n}件`;
    if (sum) sum.textContent = key === 'all' ? `すべて　${n}件` : `${label}　${n}件`;
    if (reset) reset.hidden = key === 'all';
    if (empty) empty.hidden = n > 0;
    const vis = ix.dataset.view === 'photo' ? cells : rows;
    if (!reduce.matches) vis.filter((r) => !r.hidden).slice(0, 12).forEach((r, i) => r.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, delay: i * 16, easing: 'linear', fill: 'backwards' }));
  };
  btns.forEach((b) => b.addEventListener('click', () => apply(b.getAttribute('aria-pressed') === 'true' && b.dataset.f !== 'all' ? 'all' : b.dataset.f!)));
  reset?.addEventListener('click', () => { apply('all'); btns[0]?.focus(); });
});

/* 4. window (PC hover / section) */
(() => {
  const win = document.querySelector<HTMLElement>('[data-window]');
  if (!win) return;
  const pc = matchMedia('(min-width: 1024px) and (hover: hover)');
  const layer = win.querySelector<HTMLElement>('[data-window-layer]')!;
  const go = win.querySelector<HTMLAnchorElement>('[data-window-go]');
  const q = (s: string) => win.querySelector<HTMLElement>(s);
  const capNo = q('[data-cap-no]'), capDate = q('[data-cap-date]'), capTitle = q('[data-cap-title]'), capMeta = q('[data-cap-meta]'), capNote = q('[data-cap-note]'), capGo = q('[data-cap-go]');
  const initial = { no: capNo?.textContent ?? '', date: capDate?.textContent ?? '', title: capTitle?.textContent ?? '', meta: capMeta?.textContent ?? '', note: capNote?.textContent ?? '', href: go?.getAttribute('href') ?? '', label: go?.getAttribute('aria-label') ?? '' };
  let base: HTMLElement | null = null; // 節の既定（null = 表紙）
  let current: HTMLElement | null | undefined;
  let token = 0;
  let timer = 0;
  const setText = (el: HTMLElement | null, t: string) => { if (el) { el.textContent = t; el.hidden = !t; } };
  const caption = (src: HTMLElement | null) => {
    const d = src?.dataset;
    setText(capNo, d ? d.peekNo ?? '' : initial.no);
    setText(capDate, d ? d.peekDate ?? '' : initial.date);
    setText(capTitle, d ? d.peekTitle ?? '' : initial.title);
    setText(capMeta, d ? d.peekMeta ?? '' : initial.meta);
    setText(capNote, d ? d.peekSample ?? '' : initial.note);
    win.classList.toggle('is-peeking', !!src);
    const href = d ? d.peekHref ?? '' : initial.href;
    if (go) {
      if (href) {
        go.setAttribute('href', href);
        go.setAttribute('aria-label', d ? `${d.peekTitle || d.peekNo}を見る` : initial.label);
        go.hidden = false;
        const kind = href.startsWith('/works/') ? 'work-link' : href.startsWith('/staff/') ? 'staff-link' : '';
        if (kind) go.dataset.r5 = kind; else delete go.dataset.r5;
      } else go.hidden = true;
    }
    if (capGo) capGo.hidden = !href;
  };
  const reveal = (node: HTMLElement) => {
    layer.append(node);
    const old = [...layer.children].slice(0, -1);
    if (reduce.matches) { old.forEach((o) => o.remove()); return; }
    const a = node.animate([{ clipPath: 'inset(100% 0 0 0)' }, { clipPath: 'inset(0 0 0 0)' }], { duration: 320, easing: EASE });
    if (node instanceof HTMLImageElement) node.animate([{ transform: 'scale(1.04)' }, { transform: 'scale(1)' }], { duration: 520, easing: EASE });
    a.finished.then(() => old.forEach((o) => o.remove())).catch(() => {});
  };
  const show = async (src: HTMLElement | null) => {
    if (src === current) return;
    current = src;
    const my = ++token;
    if (!src) {
      caption(null);
      const kids = [...layer.children] as HTMLElement[];
      if (!kids.length) return;
      if (reduce.matches) return kids.forEach((k) => k.remove());
      const top = kids[kids.length - 1]!;
      top.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }], { duration: 300, easing: EASE, fill: 'forwards' }).finished.then(() => { if (my === token) kids.forEach((k) => k.remove()); }).catch(() => {});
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
    } else {
      node = document.createElement('div');
      node.className = 'win__panel';
      node.innerHTML = `<p class="q">${d.peekNo ?? ''}　コラム</p><p class="qt"></p>`;
      node.querySelector('.qt')!.textContent = d.peekTitle ?? '';
    }
    if (my !== token) return;
    caption(src); // 写真の準備ができてから、説明と同時に切り替える
    reveal(node);
  };
  const soon = (src: HTMLElement | null) => { clearTimeout(timer); if (!pc.matches) return; timer = window.setTimeout(() => show(src), src ? 90 : 160); };
  pc.addEventListener('change', () => { if (!pc.matches) { clearTimeout(timer); token++; current = undefined; [...layer.children].forEach((k) => k.remove()); caption(null); } });
  document.querySelectorAll<HTMLElement>('[data-row], [data-peek-item]').forEach((r) => {
    r.addEventListener('pointerenter', () => soon(r));
    r.addEventListener('focusin', () => soon(r));
  });
  document.querySelectorAll<HTMLElement>('.rows, [data-peek-group]').forEach((g) => {
    g.addEventListener('pointerleave', (e) => { if (win.contains(e.relatedTarget as Node)) return; soon(base); });
    g.addEventListener('focusout', (e) => { if (!g.contains(e.relatedTarget as Node)) soon(base); });
  });
  win.addEventListener('pointerleave', (e) => { if (!(e.relatedTarget as Element | null)?.closest?.('.rows, [data-peek-group]')) soon(base); });
  const secs = [...document.querySelectorAll<HTMLElement>('[data-peek-section]')];
  if (secs.length) {
    const io = new IntersectionObserver((list) => {
      for (const e of list) if (e.isIntersecting) { const el = e.target as HTMLElement; base = el.dataset.peekSection === 'cover' ? null : el; soon(base); }
    }, { rootMargin: '-45% 0px -45% 0px' });
    secs.forEach((s) => io.observe(s));
  }
})();

/* 5. tick numbers once */
const rafs: number[] = [];
(() => {
  const els = [...document.querySelectorAll<HTMLElement>('[data-tick]')];
  if (!els.length || reduce.matches) return;
  els.forEach((el) => {
    const to = Number(el.dataset.tick);
    const t0 = performance.now();
    const dur = 640;
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / dur);
      el.textContent = String(Math.round(to * (1 - Math.pow(1 - t, 3))));
      if (t < 1) rafs.push(requestAnimationFrame(step));
    };
    el.textContent = '0';
    rafs.push(requestAnimationFrame(step));
  });
})();

/* 6. rings：見えたら描く。行に触れると、その記録の線が青くなる */
(() => {
  const svgs = [...document.querySelectorAll<SVGElement>('[data-rings-draw] svg')];
  if (svgs.length && !reduce.matches && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-draw'); io.unobserve(e.target); } }), { threshold: 0.3 });
    svgs.forEach((s) => io.observe(s));
  }
  const live = document.querySelector<SVGElement>('[data-rings-live] svg');
  if (!live) return;
  const label = document.querySelector<HTMLElement>('[data-rings-label]');
  const label0 = label?.textContent ?? '';
  const on = (no: string | null) => {
    live.querySelectorAll('.is-on').forEach((p) => p.classList.remove('is-on'));
    live.classList.toggle('is-focus', !!no);
    if (no) live.querySelector(`[data-no="${no}"]`)?.classList.add('is-on');
    if (label) label.textContent = no ? `No.${no.padStart(3, '0')} の線` : label0;
  };
  document.querySelectorAll<HTMLElement>('[data-row]').forEach((r) => {
    const no = r.querySelector('.row__no')?.textContent?.replace(/^0+/, '') ?? null;
    r.addEventListener('pointerenter', () => on(no));
    r.addEventListener('focusin', () => on(no));
    r.addEventListener('pointerleave', () => on(null));
  });
})();

/* 7. works list view: 写真 / 行 */
(() => {
  const sw = document.querySelector<HTMLElement>('[data-view-switch]');
  if (!sw) return;
  sw.hidden = false;
  const root = document.querySelector<HTMLElement>('[data-view-root]')!;
  const btns = [...sw.querySelectorAll<HTMLButtonElement>('button')];
  const set = (v: string) => {
    if (v !== 'photo' && v !== 'rows') return;
    root.dataset.view = v;
    btns.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    try { sessionStorage.setItem('trunk-e-view', v); } catch {}
  };
  btns.forEach((b) => b.addEventListener('click', () => set(b.dataset.v!)));
  try { const v = sessionStorage.getItem('trunk-e-view'); if (v) set(v); } catch {}
})();

/* 8. 途中で動き抑制に切り替えたら、走っている動きを止めて最終状態へ */
reduce.addEventListener('change', () => {
  if (!reduce.matches) return;
  rafs.forEach((id) => cancelAnimationFrame(id));
  document.querySelectorAll<HTMLElement>('[data-tick]').forEach((el) => (el.textContent = el.dataset.tick!));
  document.getAnimations().forEach((a) => { try { a.finish(); } catch { a.cancel(); } });
});
