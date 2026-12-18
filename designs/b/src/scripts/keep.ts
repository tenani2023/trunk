/**
 * 相談の束。[data-keep="<slug>"] のボタンで写真を束に加える・外す。
 * 加えるときは、その写真の紙焼きが画面の隅の束へ弧を描いて飛び、束そのものが「加えました・取り消す」に広がる
 * （動きを抑える設定では飛ばない）。束の中では、上で写真を見比べ、選んだ一枚の「どこが好き？」を下の全幅で選ぶ。
 * 印は写真に付箋として貼られ、写真の縮小と印が並ぶ「相談シート」と相談の文（定型文）ができる。文字の入力欄は置かない。
 */
import { gsap, motion, lenis } from './core';

export type Item = { no: string; title: string; tex: string; href: string; staff: string | null; price: string | null; hs: string };
export const TAGS = ['前髪', '長さ', '動き', '色', '質感', '手入れの楽さ'];
export const UNSURE = 'まだ分からない';
export const KEY = 'b-keep', TKEY = 'b-keep-tags', XKEY = 'b-keep-extra';
/** 自由入力の代わりに、押して足せる「ひとこと」（個人情報を入力させない） */
export const EXTRAS = ['朝のセットは短くしたい', '仕事で結べる長さがいい', '色は控えめがいい', '前回の髪型で困ったことがある', 'まだ迷っています'];
export const TROUBLE = '前回の髪型で困ったことがある';
export const TROUBLES = ['広がった', 'セットが難しかった', '結べなかった', '伸びると形が崩れた'];
const read = <T,>(k: string, d: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') ?? d; } catch { return d; } };
const write = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
export const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
export const readKeep = () => ({ kept: read<string[]>(KEY, []), tags: read<Record<string, string[]>>(TKEY, {}), extras: read<string[]>(XKEY, []) });
export const extrasText = (x: string[]) => {
  const sub = x.filter((t) => TROUBLES.includes(t));
  const main = x.filter((t) => !TROUBLES.includes(t)).map((t) => (t === TROUBLE && sub.length ? `前回の髪型で、${sub.join('・')}ことがあります` : t));
  return main.length ? `ほかに、${main.join('。')}。` : '';
};
const real = (tags: Record<string, string[]>, s: string) => (tags[s] ?? []).filter((t) => t !== UNSURE);

/** 写真に貼る付箋 */
export const notesHTML = (t: string[], fresh = '') => t.map((g, i) => `<span class="kpn__note${g === fresh ? ' is-new' : ''}" style="--n:${i}">${esc(g)}</span>`).join('');
/** 相談の文を文ごとに。前の文になかった文は、付箋と同じ黄色でしばらく光る（印と言葉の因果を見せる） */
const sentences = (t: string) => t.split(/(?<=。)/).filter(Boolean);

/** 相談の文（定型文）：同じ印が複数の写真にあれば「迷っている」、別々の印は「組み合わせ」、印のない写真は「相談して決めたい」 */
export function memoOf(kept: string[], tags: Record<string, string[]>, data: Record<string, Item>): string {
  if (!kept.length) return '';
  const no = (s: string) => data[s]!.no;
  const liked = kept.filter((s) => real(tags, s).length);
  const unsure = kept.filter((s) => !liked.includes(s));
  const byTag = new Map<string, string[]>();
  liked.forEach((s) => real(tags, s).forEach((t) => byTag.set(t, [...(byTag.get(t) ?? []), s])));
  const out: string[] = [];
  [...byTag].filter(([, ss]) => ss.length >= 2).forEach(([t, ss]) => out.push(`${t}は、写真${ss.map(no).join('と')}で迷っています。`));
  const singles = liked.map((s) => [s, real(tags, s).filter((t) => byTag.get(t)!.length === 1)] as const).filter(([, ts]) => ts.length);
  if (singles.length >= 2) out.push(`${singles.map(([s, ts]) => `${ts.join('と')}は写真${no(s)}`).join('、')}を参考に、組み合わせられるか相談したいです。`);
  else if (singles.length === 1) out.push(`${singles[0]![1].join('と')}は、写真${no(singles[0]![0])}を参考にしたいです。`);
  if (unsure.length) out.push(`写真${unsure.map(no).join('・')}も候補ですが、好きなところは相談して決めたいです。`);
  return out.join('');
}

/** 相談シートの上段：写真の縮小と印（押すとその写真の印へ） */
export function comboHTML(kept: string[], tags: Record<string, string[]>, data: Record<string, Item>, goto = true): string {
  return kept.map((s, i) => {
    const t = real(tags, s);
    const inner = `<img src="${data[s]!.tex}" alt="" width="28" height="35"><span class="t-no">${data[s]!.no}</span>${t.length ? esc(t.join('・')) : '相談して決める'}`;
    return `${i ? '<span class="kpn__plus" aria-hidden="true">＋</span>' : ''}${goto ? `<button type="button" data-keep-goto="${s}">${inner}</button>` : `<span class="kpn__cb">${inner}</span>`}`;
  }).join('');
}

export function initKeep() {
  const dataEl = document.getElementById('b-plates');
  const fabBox = document.querySelector<HTMLElement>('[data-keep-fab]');
  const fab = document.querySelector<HTMLButtonElement>('[data-keep-open]');
  const panel = document.querySelector<HTMLElement>('[data-keep-panel]');
  if (!dataEl || !fab || !fabBox || !panel) return;
  const data: Record<string, Item> = JSON.parse(dataEl.textContent || '{}');
  const cards = fab.querySelector<HTMLElement>('[data-keep-cards]')!;
  const count = fab.querySelector<HTMLElement>('[data-keep-count]')!;
  const kLabel = fab.querySelector<HTMLElement>('[data-keep-k]')!;
  const undoBtn = fabBox.querySelector<HTMLButtonElement>('[data-keep-undo]')!;
  const live = fabBox.querySelector<HTMLElement>('[data-keep-live]')!;
  const count2 = panel.querySelector<HTMLElement>('[data-keep-count2]')!;
  const list = panel.querySelector<HTMLElement>('[data-keep-list]')!;
  const editor = panel.querySelector<HTMLElement>('[data-keep-editor]')!;
  const combo = panel.querySelector<HTMLElement>('[data-keep-combo]')!;
  const memo = panel.querySelector<HTMLElement>('[data-keep-memo]')!;
  const rsv = panel.querySelector<HTMLAnchorElement>('[data-keep-reserve]')!;
  const exBox = panel.querySelector<HTMLElement>('[data-keep-extras]');
  let { kept, tags, extras } = readKeep();
  kept = kept.filter((s) => data[s]);
  let sel = kept[kept.length - 1] ?? '';
  let undo: (() => void) | null = null;
  let msgT = 0;

  const reserveUrl = () => {
    const u = new URL(rsv.getAttribute('href')!.split('?')[0]!, location.href);
    return u.pathname + (kept.length ? `?works=${kept.map(encodeURIComponent).join(',')}` : '');
  };

  let prevMemo: string[] = [];
  let freshTag = '';
  const renderSheet = () => {
    combo.innerHTML = comboHTML(kept, tags, data);
    const now = sentences(memoOf(kept, tags, data) + extrasText(extras));
    const fresh = prevMemo.length ? now.filter((x) => !prevMemo.includes(x)) : [];
    memo.innerHTML = now.map((x) => `<span class="${fresh.includes(x) ? 'kpn__s is-new' : 'kpn__s'}">${esc(x)}</span>`).join('');
    prevMemo = now;
    if (exBox) exBox.innerHTML = EXTRAS.map((x) => `<button type="button" data-keep-extra="${esc(x)}" aria-pressed="${extras.includes(x)}">${esc(x)}</button>`).join('')
      + (extras.includes(TROUBLE) ? `<span class="kpn__sub"><span class="t-xs t-sub">どんなこと？</span>${TROUBLES.map((x) => `<button type="button" data-keep-extra="${esc(x)}" aria-pressed="${extras.includes(x)}">${esc(x)}</button>`).join('')}</span>` : '');
    document.querySelectorAll<HTMLElement>('[data-keep-liked]').forEach((el) => { const s = el.dataset.keepLiked!; const r = kept.includes(s) ? real(tags, s) : []; el.textContent = r.length ? `${r.join('・')}が好き` : ''; });
    // チップの直下に、相談の文のうちこの写真に関わる文を（変わった文は付箋と同じ黄色で）
    const fb = editor.querySelector<HTMLElement>('[data-keep-fb]');
    if (fb && sel) {
      // この写真の分だけを短く（全体の文は下の「美容師に伝える内容」に）
      const r = real(tags, sel), no = data[sel]!.no;
      const line = r.length ? `写真${no}は、${r.join('・')}を参考にしたい。` : (tags[sel] ?? []).includes(UNSURE) ? `写真${no}は、相談して決めたい。` : '';
      fb.innerHTML = line ? `<span class="${freshTag || fresh.length ? 'is-new' : ''}">${esc(line)}</span>` : '';
    }
    kept.forEach((s) => { const n = list.querySelector<HTMLElement>(`[data-keep-notes="${s}"]`); if (n) n.innerHTML = notesHTML(tags[s] ?? [], s === sel ? freshTag : ''); });
    freshTag = '';
  };
  const renderEditor = () => {
    if (!sel || !kept.includes(sel)) sel = kept[kept.length - 1] ?? '';
    list.querySelectorAll<HTMLButtonElement>('[data-keep-pick]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.keepPick === sel)));
    if (!sel) { editor.innerHTML = ''; return; }
    const d = data[sel]!, t = tags[sel] ?? [];
    editor.innerHTML = `<p class="kpn__et"><img class="kpn__emini" src="${d.tex}" alt="" width="36" height="45"><span><span class="t-no">${d.no}</span>の、好きなところ<span class="t-xs t-sub">（いくつでも・選ばなくても大丈夫）</span></span></p>`
      + `<div class="kpn__tags">${[...TAGS, UNSURE].map((g) => `<button type="button" class="kpn__tag${g === UNSURE ? ' kpn__tag--u' : ''}" data-keep-tag="${sel}" data-tag="${g}" aria-pressed="${t.includes(g)}">${g}</button>`).join('')}</div>`
      + `<p class="kpn__fb" data-keep-fb aria-live="polite"></p>`;
  };
  const render = () => {
    fabBox.hidden = kept.length === 0;
    document.documentElement.classList.toggle('has-keep', kept.length > 0);
    count.textContent = count2.textContent = String(kept.length);
    cards.innerHTML = kept.slice(-3).map((s) => `<img src="${data[s]!.tex}" alt="" width="40" height="50">`).join('');
    document.querySelectorAll<HTMLButtonElement>('[data-keep]').forEach((b) => {
      const on = kept.includes(b.dataset.keep!);
      b.setAttribute('aria-pressed', String(on));
      const l = b.querySelector<HTMLElement>('[data-keep-label]');
      if (l) l.textContent = on ? (b.dataset.on ?? '束に入っています') : (b.dataset.off ?? '相談の束へ');
    });
    list.innerHTML = kept.map((s, i) => {
      const d = data[s]!;
      return `<li style="--r:${[-1.5, 1.2, -0.6, 1.8][i % 4]}deg"><button type="button" class="kpn__pick" data-keep-pick="${s}" aria-pressed="false"><span class="kpn__ph"><img src="${d.tex}" alt="" width="240" height="300"><span class="kpn__notes" data-keep-notes="${s}"></span></span>`
        + `<span class="kpn__cap"><span class="t-no">${d.no}</span>${esc(d.hs)}</span><span class="kpn__editing">この写真を編集中</span><span class="sr">${esc(d.title)}の好きなところを選ぶ</span></button>`
        + `<button type="button" class="kpn__rm" data-keep-rm="${s}" aria-label="${esc(d.title)}を束から外す">×</button></li>`;
    }).join('');
    renderEditor();
    renderSheet();
    rsv.href = reserveUrl();
    // フッターの呼びかけも、束の状態に合わせる
    const call = document.querySelector<HTMLElement>('[data-keep-call]');
    const fan = document.querySelector<HTMLElement>('[data-keep-ftfan]');
    const ftBtn = document.querySelector<HTMLAnchorElement>('[data-keep-ftbtn]');
    if (call) call.innerHTML = kept.length ? `この${kept.length}枚から、<br>相談しましょう。` : '写真を一枚、<br>見せてください。';
    if (fan) fan.innerHTML = kept.slice(-4).map((s, i) => `<img src="${data[s]!.tex}" alt="" width="90" height="112" style="--k:${i}">`).join('');
    if (ftBtn) { ftBtn.href = reserveUrl(); const t = ftBtn.querySelector('.btn__t'); if (t) t.textContent = kept.length ? 'この束で相談・予約について' : '予約・相談について'; }
  };

  const vis = (el: Element | null | undefined) => !!el && el.getBoundingClientRect().width > 0;
  const bump = () => { fabBox.classList.remove('is-bump'); void fabBox.offsetWidth; fabBox.classList.add('is-bump'); };
  const fly = (src: HTMLElement | null, url: string) => {
    if (!motion || !src) { bump(); return; }
    const r = src.getBoundingClientRect();
    const t = fab.getBoundingClientRect();
    const w = Math.max(r.width, 60), h = w * 1.25;
    const img = document.createElement('img');
    img.src = url;
    const x0 = r.left + r.width / 2 - w / 2, y0 = r.top + r.height / 2 - h / 2;
    Object.assign(img.style, { position: 'fixed', left: `${x0}px`, top: `${y0}px`, width: `${w}px`, height: `${h}px`, objectFit: 'cover', zIndex: '95', pointerEvents: 'none', border: '6px solid #f8f6f1', boxShadow: '0 20px 40px -18px rgba(0,0,0,.5)' });
    document.body.appendChild(img);
    const dx = t.left + 26 - (x0 + w / 2), dy = t.top + t.height / 2 - (y0 + h / 2), s = 40 / w;
    gsap.timeline({ onComplete: () => { img.remove(); bump(); } })
      .to(img, { x: Math.max(dx * 0.85, innerWidth - 70 - (x0 + w / 2)), y: Math.min(dy * 0.15, 0) - 60, rotation: -12, scale: Math.max(s * 1.6, 0.42), duration: 0.42, ease: 'power2.out' })
      .to(img, { x: dx, y: dy, rotation: 10, scale: s, duration: 0.55, ease: 'power3.in' });
  };
  /** 束そのものが知らせになる：一時的に「加えました」＋「取り消す」 */
  const say = (msg: string, label: string, u: (() => void) | null) => {
    live.textContent = msg;
    kLabel.textContent = label;
    fabBox.classList.add('is-notice');
    undoBtn.hidden = !u; undo = u;
    fabBox.classList.remove('is-mini');
    clearTimeout(msgT);
    msgT = window.setTimeout(() => { kLabel.textContent = '相談の束'; undoBtn.hidden = true; undo = null; fabBox.classList.remove('is-notice'); }, 4200);
  };

  const add = (s: string, from: HTMLElement | null) => {
    kept = [...kept, s]; sel = s; fabBox.hidden = false;
    fly(from, data[s]!.tex);
    write(KEY, kept); render();
    say(`写真${data[s]!.no}を相談の束に加えました。${kept.length}枚です。`, `${data[s]!.no} を加えました`, () => remove(s, false));
  };
  const remove = (s: string, notify = true) => {
    kept = kept.filter((x) => x !== s); write(KEY, kept); render();
    if (notify && kept.length) say(`写真${data[s]!.no}を束から外しました。`, `${data[s]!.no} を外しました`, () => add(s, null));
    else { kLabel.textContent = '相談の束'; undoBtn.hidden = true; }
  };

  document.addEventListener('click', (e) => {
    const el = e.target as Element;
    const b = el.closest<HTMLButtonElement>('[data-keep]');
    if (b) {
      e.preventDefault();
      const s = b.dataset.keep!;
      if (kept.includes(s)) { remove(s); return; }
      const cands = [
        b.closest<HTMLElement>('[data-keep-src]')?.querySelector<HTMLElement>('[data-keep-img]'),
        document.querySelector<HTMLElement>(`[data-keep-img="${s}"]`),
        b.closest<HTMLElement>('[data-index-list]')?.querySelector<HTMLElement>('.il__frame'),
        b,
      ];
      add(s, cands.find(vis) ?? null);
      return;
    }
    const pk = el.closest<HTMLButtonElement>('[data-keep-pick]');
    if (pk) { sel = pk.dataset.keepPick!; renderEditor(); renderSheet(); editor.querySelector<HTMLElement>('.kpn__tag')?.focus({ preventScroll: true }); return; }
    const tg = el.closest<HTMLButtonElement>('[data-keep-tag]');
    if (tg) {
      const s = tg.dataset.keepTag!, g = tg.dataset.tag!;
      const cur = new Set(tags[s] ?? []);
      if (cur.has(g)) cur.delete(g);
      else { cur.add(g); if (g === UNSURE) TAGS.forEach((x) => cur.delete(x)); else cur.delete(UNSURE); }
      freshTag = cur.has(g) ? g : '';
      tags = { ...tags, [s]: [...TAGS, UNSURE].filter((x) => cur.has(x)) };
      write(TKEY, tags);
      editor.querySelectorAll<HTMLButtonElement>('[data-keep-tag]').forEach((x) => x.setAttribute('aria-pressed', String(cur.has(x.dataset.tag!))));
      renderSheet();
      return;
    }
    const ex = el.closest<HTMLButtonElement>('[data-keep-extra]');
    if (ex) { const x = ex.dataset.keepExtra!; extras = extras.includes(x) ? extras.filter((y) => y !== x && !(x === TROUBLE && TROUBLES.includes(y))) : [...extras, x]; write(XKEY, extras); renderSheet(); return; }
    if (el.closest('[data-keep-see]')) { panel.querySelector('.kpn__sh')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    const rm = el.closest<HTMLButtonElement>('[data-keep-rm]');
    if (rm) { remove(rm.dataset.keepRm!); if (!kept.length) close(); return; }
    if (el.closest('[data-keep-undo]') && undo) { const u = undo; undo = null; u(); return; }
    const go = el.closest<HTMLElement>('[data-keep-goto]');
    if (go) { sel = go.dataset.keepGoto!; renderEditor(); renderSheet(); editor.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); editor.querySelector<HTMLElement>('.kpn__tag')?.focus({ preventScroll: true }); }
  });

  let last: HTMLElement | null = null;
  const others = () => Array.from(document.body.children).filter((c) => c !== panel && c.tagName !== 'SCRIPT') as HTMLElement[];
  const open = () => {
    last = document.activeElement as HTMLElement;
    panel.hidden = false; lenis?.stop();
    others().forEach((o) => (o.inert = true));
    panel.querySelector<HTMLElement>('[data-keep-close]')?.focus();
  };
  const close = () => {
    panel.hidden = true; lenis?.start();
    others().forEach((o) => (o.inert = false));
    last?.focus?.();
  };
  fab.addEventListener('click', open);
  panel.querySelector('[data-keep-close]')!.addEventListener('click', close);
  panel.addEventListener('click', (e) => { if (e.target === panel) close(); });
  panel.querySelector('[data-keep-clear]')!.addEventListener('click', () => { kept = []; write(KEY, kept); render(); close(); });
  addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) close(); });
  const sync = () => { const r = readKeep(); kept = r.kept.filter((s) => data[s]); tags = r.tags; extras = r.extras; render(); };
  addEventListener('storage', sync);
  addEventListener('pageshow', sync);
  document.addEventListener('b:keep-refresh', render);
  document.addEventListener('b:keep-open', open);
  render();
  // SP：下へ読み進める間は束を小さな丸に畳み、上へ戻ると札を出す
  let lastY = scrollY;
  addEventListener('scroll', () => {
    const y = scrollY;
    if (Math.abs(y - lastY) > 12) { if (undoBtn.hidden) fabBox.classList.toggle('is-mini', y > lastY && innerWidth < 900); lastY = y; }
  }, { passive: true });
}
