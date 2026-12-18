/**
 * B — LAYERS の起動。ページは静的（MPA）。どのページも、ここで DOM の目印を探して動きを付ける。
 * 動きを抑える設定では、慣性スクロール・積層・ひらく額・カーソル・開幕を使わない（止まった版）。
 */
import { ScrollTrigger, initScroll, measureSheets, motion, markEntered, naturalTop } from './core';
import * as core from './core';
import { initLoader } from './loader';
import { initStack } from './stack';
import { initApertures } from './aperture';
import { initReveals, fitText } from './reveal';
import { initIndexLists } from './indexList';
import { initDecks } from './deck';
import { initCursor, initMagnetic } from './pointer';
import { initMenu } from './menu';
import { initVT } from './vt';
import { initFV } from './fv';
import { initMarquees, initFooterMark } from './misc';
import { initKeep } from './keep';

(window as unknown as { __bReady: boolean }).__bReady = true;

initMenu();
initVT();
initKeep();

if (motion) {
  initScroll();
  fitText();
  measureSheets();
  initStack();
  initApertures();
  initReveals();
  initFV();
  initIndexLists();
  initDecks();
  initMarquees();
  initFooterMark();
  initCursor();
  initMagnetic();
  initLoader();
  ScrollTrigger.addEventListener('refreshInit', () => { fitText(); measureSheets(); });
  ScrollTrigger.refresh();
  document.fonts.ready.then(() => ScrollTrigger.refresh());
  addEventListener('load', () => ScrollTrigger.refresh());
} else {
  fitText();
  addEventListener('resize', fitText);
  document.fonts.ready.then(fitText);
  markEntered();
  initIndexLists();
  document.querySelectorAll('[data-split], [data-rules], [data-unveil]').forEach((el) => el.classList.add('is-in'));
}
document.documentElement.classList.add('ready');
// 確認用（録画の台本が、紙の本来の位置へ移るために使う）。開発時か ?capture を付けたときだけ公開する
if (import.meta.env.DEV || new URLSearchParams(location.search).has('capture')) {
  (window as unknown as { __b: unknown }).__b = { get lenis() { return core.lenis; }, naturalTop };
}
