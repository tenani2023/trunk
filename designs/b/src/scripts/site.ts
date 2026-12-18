export {};
/**
 * 出現（IntersectionObserver）と目次（メニュー）の開閉。
 * JS が無いときは、出現の対象は最初から見えていて、目次は #menu へのリンク（:target）で開く。
 */
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
document.documentElement.classList.add('ready');

// ---- reveal
const targets = [...document.querySelectorAll<HTMLElement>('[data-reveal]')];
if (reduce.matches || !('IntersectionObserver' in window)) targets.forEach((t) => t.classList.add('is-in'));
else {
  const io = new IntersectionObserver(
    (entries) => {
      // 同じ瞬間に入った要素は、上から 90ms ずつ遅らせる
      const inn = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
      inn.forEach((e, i) => {
        const el = e.target as HTMLElement;
        if (!el.style.getPropertyValue('--d') || el.style.getPropertyValue('--d') === '0s') el.style.setProperty('--d', `${Math.min(i, 4) * 0.09}s`);
        el.classList.add('is-in');
        io.unobserve(el);
      });
    },
    { rootMargin: '0px 0px -6% 0px', threshold: 0.01 },
  );
  targets.forEach((t) => io.observe(t));
}

// ---- menu（目次）。JS が無いときは #menu の :target で開く。JS があるときは状態を一つにまとめる
const menu = document.getElementById('menu');
const opener = document.querySelector<HTMLAnchorElement>('[data-r5="menu-open"]');
const closer = document.querySelector<HTMLAnchorElement>('[data-r5="menu-close"]');
if (menu && opener && closer) {
  let open = false;
  // ビューア（#viewer）は自分で inert を管理するので触らない
  const background = () => [...document.body.children].filter((el) => el !== menu && el.id !== 'viewer' && el.tagName !== 'SCRIPT' && !el.contains(menu)) as HTMLElement[];
  const set = (v: boolean, focus = true) => {
    open = v;
    menu.classList.toggle('is-open', v);
    menu.inert = !v;
    menu.setAttribute('aria-hidden', String(!v));
    opener.setAttribute('aria-expanded', String(v));
    document.documentElement.style.overflow = v ? 'hidden' : '';
    document.documentElement.classList.toggle('is-modal', v);
    // 目次の外（本文・フッター）を操作できないようにする。ヘッダーの中の目次は外さない
    background().forEach((el) => (el.inert = v));
    menu.parentElement && [...menu.parentElement.children].forEach((el) => { if (el !== menu && el.tagName === 'HEADER') (el as HTMLElement).inert = v; });
    if (location.hash === '#menu') history.replaceState(history.state, '', location.pathname + location.search);
    if (focus) (v ? closer : opener).focus({ preventScroll: true });
  };
  menu.classList.add('is-js');
  opener.setAttribute('role', 'button');
  opener.setAttribute('aria-controls', 'menu');
  closer.setAttribute('role', 'button');
  set(location.hash === '#menu', location.hash === '#menu');
  const act = (v: boolean) => (e: Event) => { e.preventDefault(); set(v); };
  opener.addEventListener('click', act(true));
  closer.addEventListener('click', act(false));
  // role="button" のリンクは Space でも押せるように
  [opener, closer].forEach((el) => el.addEventListener('keydown', (e) => { if (e.key === ' ') { e.preventDefault(); el.click(); } }));
  addEventListener('hashchange', () => { if (location.hash === '#menu') set(true); else if (open) set(false, false); });
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') set(false);
    if (e.key === 'Tab') {
      const f = [...menu.querySelectorAll<HTMLElement>('a[href], button')].filter((x) => x.offsetParent !== null);
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
    }
  });
  // 目次の中のリンクで移るときは、閉じた状態で履歴に残す
  menu.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => a.addEventListener('click', () => { if (a !== closer && open) set(false, false); }));
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted) set(false, false); });
}

// ---- header: 写真の上を通るときだけ壁色の下地を敷く
const hd = document.querySelector<HTMLElement>('.hd');
if (hd) {
  let last = -1;
  const on = () => { const y = scrollY; if ((y > 8) !== (last > 8)) hd.classList.toggle('is-scrolled', y > 8); last = y; };
  on();
  addEventListener('scroll', on, { passive: true });
}
