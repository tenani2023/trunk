/* E案：ページをまたぐ遷移（View Transitions）。head で同期に読む。
 * 一覧 → 詳細：押したカードの写真（a[data-vt] の [data-vt-img]）と、詳細の写真（[data-vt-hero]）に同じ名前を付け、写真がそのまま詳細へつながる。
 * 詳細 → 一覧（戻る）：逆向き。名前は遷移のあとで外す。未対応のブラウザでは何もしない（紙の色が同じなので白く瞬かない）。 */
(function () {
  if (!('onpagereveal' in window)) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var K = 'e7-vt';
  addEventListener('unhandledrejection', function (e) { var r = e.reason; if (r && /Transition was (aborted|skipped)/.test(String(r.message || ''))) e.preventDefault(); });
  function path(u) { try { return new URL(u, location.href).pathname.replace(/\/$/, '') || '/'; } catch (e) { return ''; } }
  function vis(el) { if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }
  function name(el) { el.style.viewTransitionName = 'photo'; el.setAttribute('data-vt-on', ''); }
  function clear() { document.querySelectorAll('[data-vt-on]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-on'); }); }
  function cardImg(p) {
    var links = document.querySelectorAll('a[data-vt]');
    for (var i = 0; i < links.length; i++) {
      if (path(links[i].href) !== p) continue;
      var img = links[i].querySelector('[data-vt-img]');
      if (vis(img)) return img;
    }
    return null;
  }
  function quiet(vt) { ['ready', 'finished', 'updateCallbackDone'].forEach(function (k) { if (vt[k]) vt[k].catch(function () {}); }); }
  addEventListener('pageswap', function (ev) {
    if (!ev.viewTransition) return;
    quiet(ev.viewTransition);
    clear();
    var to = ev.activation && ev.activation.entry ? path(ev.activation.entry.url) : '';
    var hero = document.querySelector('main [data-vt-hero]');
    var el = cardImg(to) || (hero && vis(hero) ? hero : null);
    try { sessionStorage.setItem(K, JSON.stringify({ from: path(location.href), on: !!el })); } catch (e) {}
    if (el) name(el);
  });
  addEventListener('pagereveal', function (ev) {
    if (!ev.viewTransition) return;
    quiet(ev.viewTransition);
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(K) || 'null'); sessionStorage.removeItem(K); } catch (e) {}
    if (s && s.on) {
      var el = cardImg(s.from) || document.querySelector('main [data-vt-hero]');
      if (el && vis(el)) name(el);
    }
    ev.viewTransition.finished.then(clear, clear);
  });
})();
