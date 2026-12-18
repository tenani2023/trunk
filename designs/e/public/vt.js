/* E案：誌面をめくる遷移（View Transitions・ページをまたぐ）。head で同期に読む（pagereveal が最初の描画より前に登録されるように）。
 * 一覧 → 詳細：押した行の写真（[data-vt-img]）と、詳細の大きな写真（[data-vt-hero]）に同じ名前 hero を付けて、写真が一覧から記事へ変形する。
 * 詳細 → 一覧（戻る）：逆向き。名前は遷移が終わったら外す。 */
(function () {
  if (!('onpagereveal' in window)) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var K = 'e-vt';
  // 遷移の途中で次の移動が始まったとき（連打・戻る）の中断は、エラーとして扱わない
  addEventListener('unhandledrejection', function (e) { var r = e.reason; if (r && /Transition was (aborted|skipped)/.test(String(r.message || ''))) e.preventDefault(); });
  function path(u) { try { return new URL(u, location.href).pathname.replace(/\/$/, '') || '/'; } catch (e) { return ''; } }
  function vis(el) { if (!el) return false; var r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; }
  function named() { return document.querySelectorAll('[data-vt-on]'); }
  function clear() { named().forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-on'); }); }
  function name(el) { el.style.viewTransitionName = 'hero'; el.setAttribute('data-vt-on', ''); }
  function rowImg(p) {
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
    var el = hero && vis(hero) ? hero : rowImg(to);
    try { sessionStorage.setItem(K, JSON.stringify({ from: path(location.href), to: to, on: !!el })); } catch (e) {}
    if (el) name(el);
  });
  addEventListener('pagereveal', function (ev) {
    if (!ev.viewTransition) return;
    quiet(ev.viewTransition);
    document.documentElement.setAttribute('data-vt-in', '');
    var s = null;
    try { s = JSON.parse(sessionStorage.getItem(K) || 'null'); sessionStorage.removeItem(K); } catch (e) {}
    var run = function () {
      if (!s || !s.on || s.to !== path(location.href)) return;
      var hero = document.querySelector('main [data-vt-hero]');
      var el = hero || rowImg(s.from);
      if (el) name(el);
      if (hero) document.documentElement.setAttribute('data-vt-hero', '');
    };
    // 本文は描画の前に読み終わっている（<link rel="expect" href="#vt-ready" blocking="render">）ので、ここで名前を付ける
    if (document.getElementById('vt-ready') || document.readyState !== 'loading') run();
    else document.addEventListener('DOMContentLoaded', run, { once: true });
    ev.viewTransition.finished.then(clear, clear);
  });
  addEventListener('pageshow', clear);
})();
