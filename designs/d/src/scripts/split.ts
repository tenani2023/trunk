/** 共通の小道具: 字の分割と、ページの状態（スクロール・WebGL）。 */
import type Lenis from 'lenis';
import type { GL } from './gl';
export type Ctx = { lenis: Lenis | null; gl: GL | null; rm: boolean; touch: boolean };
const qa = <T extends Element = HTMLElement>(s: string, el: ParentNode = document) => [...el.querySelectorAll(s)] as T[];

/** 要素の文字を 1 字ずつ span に分ける。<br> で行（.ln）に分ける。読み上げ用に元の文を残す */
export function split(el: HTMLElement): HTMLElement[] {
  if (el.dataset.splitDone) return qa('.ch', el);
  el.dataset.splitDone = '1';
  const text = el.textContent ?? '';
  const lines: Node[][] = [[]];
  for (const n of [...el.childNodes]) {
    if (n.nodeName === 'BR') lines.push([]);
    else lines[lines.length - 1]!.push(n);
  }
  const vis = document.createElement('span');
  vis.setAttribute('aria-hidden', 'true');
  const chars: HTMLElement[] = [];
  const wrapText = (s: string, into: HTMLElement) => {
    for (const c of [...s]) {
      if (c === ' ' || c === '\u00a0') { into.append(' '); continue; }
      const sp = document.createElement('span'); sp.className = 'ch'; sp.textContent = c; into.append(sp); chars.push(sp);
    }
  };
  const walk = (n: Node, into: HTMLElement) => {
    if (n.nodeType === 3) wrapText(n.textContent ?? '', into);
    else if (n.nodeType === 1) { const c = (n as HTMLElement).cloneNode(false) as HTMLElement; into.append(c); for (const k of [...n.childNodes]) walk(k, c); }
  };
  for (const line of lines) {
    const ln = document.createElement('span'); ln.className = 'ln';
    const inner = document.createElement('span');
    for (const n of line) walk(n, inner);
    ln.append(inner); vis.append(ln);
  }
  const sr = document.createElement('span'); sr.className = 'vh'; sr.textContent = text;
  el.replaceChildren(sr, vis);
  return chars;
}

