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

// ---- menu
const menu = document.getElementById('menu');
const opener = document.querySelector<HTMLAnchorElement>('[data-r5="menu-open"]');
const closer = document.querySelector<HTMLAnchorElement>('[data-r5="menu-close"]');
if (menu && opener && closer) {
  let open = false;
  const set = (v: boolean) => {
    open = v;
    menu.classList.toggle('is-open', v);
    menu.setAttribute('aria-hidden', String(!v));
    opener.setAttribute('aria-expanded', String(v));
    document.documentElement.style.overflow = v ? 'hidden' : '';
    if (v) { menu.inert = false; closer.focus({ preventScroll: true }); }
    else { menu.inert = true; opener.focus({ preventScroll: true }); }
  };
  menu.inert = true;
  menu.setAttribute('aria-hidden', 'true');
  menu.classList.add('is-js');
  opener.setAttribute('role', 'button');
  opener.setAttribute('aria-controls', 'menu');
  opener.setAttribute('aria-expanded', 'false');
  closer.setAttribute('role', 'button');
  opener.addEventListener('click', (e) => { e.preventDefault(); set(true); });
  closer.addEventListener('click', (e) => { e.preventDefault(); set(false); });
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
  // 目次の中のリンクで同じページ内に移るときは閉じる
  menu.querySelectorAll<HTMLAnchorElement>('a[href]').forEach((a) => a.addEventListener('click', () => { if (a !== closer && open) { menu.classList.remove('is-open'); document.documentElement.style.overflow = ''; } }));
  addEventListener('pageshow', (e) => { if ((e as PageTransitionEvent).persisted && open) { open = false; menu.classList.remove('is-open'); menu.inert = true; document.documentElement.style.overflow = ''; } });
}

// ---- header: 写真の上を通るときだけ壁色の下地を敷く
const hd = document.querySelector<HTMLElement>('.hd');
if (hd) {
  let last = -1;
  const on = () => { const y = scrollY; if ((y > 8) !== (last > 8)) hd.classList.toggle('is-scrolled', y > 8); last = y; };
  on();
  addEventListener('scroll', on, { passive: true });
}
