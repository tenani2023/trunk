/* E案：行→ページの View Transition（同期読み込み。pagereveal が初回描画より前に登録されるように head で読む）
 * 一覧側：押した行に entry、PC は窓・SP は行の写真に win の名前を付ける。
 * 詳細側：窓と見出しに固定の名前（data-vt-static）があるので、ここでは何もしない。 */
(function () {
  if (!('onpagereveal' in window)) return;
  var big = matchMedia('(min-width: 1024px)');
  function clear() {
    document.querySelectorAll('[data-vt-on]').forEach(function (el) { el.style.viewTransitionName = ''; el.removeAttribute('data-vt-on'); });
  }
  function name(el, n) { if (el) { el.style.viewTransitionName = n; el.setAttribute('data-vt-on', ''); } }
  function norm(u) { try { return new URL(u, location.href).pathname.replace(/\/$/, ''); } catch (e) { return ''; } }
  function rowFor(url) {
    var p = norm(url);
    var list = document.querySelectorAll('[data-vt-key]');
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (norm(a.href) === p && a.getClientRects().length) return a;
    }
    return null;
  }
  function mark(a) {
    if (!a || document.querySelector('[data-vt-static]')) return;
    name(a, 'entry');
    var stage = document.querySelector('[data-window] [data-window-stage]');
    if (big.matches && stage) name(stage, 'win');
    else name(a.querySelector('[data-vt-thumb]') || a.querySelector('[data-vt-photo]'), 'win');
  }
  addEventListener('pageswap', function (ev) {
    if (!ev.viewTransition || !ev.activation || !ev.activation.entry) return;
    clear();
    mark(rowFor(ev.activation.entry.url));
  });
  addEventListener('pagereveal', function (ev) {
    if (!ev.viewTransition) return;
    var nav = window.navigation;
    var from = nav && nav.activation && nav.activation.from && nav.activation.from.url;
    var run = function () { if (from) mark(rowFor(from)); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true }); else run();
    ev.viewTransition.finished.then(clear, clear);
  });
  addEventListener('pageshow', clear);
})();
