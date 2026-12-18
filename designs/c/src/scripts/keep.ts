// 「気になる」：歩きながら選んだスタイルを 3 点まで覚えておき、出口と予約のページで「くらべて相談に」使う。
// 端末の中（localStorage）にスタイルの id だけを置く。送信はしない。
export interface KeepItem { id: string; no: string; title: string; img: string; price?: string; length: string; minutes?: number; care?: string; why?: Record<string, string> }
const askNow = () => { try { return { id: sessionStorage.getItem('c-ask') || '', label: sessionStorage.getItem('c-ask-l') || '' }; } catch { return { id: '', label: '' }; } };
const KEY = 'trunk-c-keep';
const MAX = 3;

export const getKeep = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => typeof x === 'string').slice(0, MAX) : []; } catch { return []; }
};
const setKeep = (ids: string[]) => {
  try { localStorage.setItem(KEY, JSON.stringify(ids.slice(-MAX))); } catch { /* 保存できない環境では、このページの間だけ */ }
  dispatchEvent(new CustomEvent('keep-change'));
};

let toastEl: HTMLElement | null = null;
let toastTimer = 0;
export function toast(msg: string, action?: { label: string; run: () => void }) {
  if (!toastEl) {
    toastEl = document.createElement('p');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    document.body.append(toastEl);
  }
  toastEl.textContent = msg;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'toast__a'; b.textContent = action.label;
    b.addEventListener('click', () => { action.run(); toastEl?.classList.remove('is-on'); });
    toastEl.append(b);
  }
  toastEl.classList.add('is-on');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl?.classList.remove('is-on'), 3200);
}

export const toggleKeep = (id: string, titleOf?: (id: string) => string | undefined) => {
  const ids = getKeep();
  if (ids.includes(id)) { setKeep(ids.filter((x) => x !== id)); return; }
  if (ids.length >= MAX) {
    const old = ids[0]!;
    toast(`3点まで。「${titleOf?.(old) ?? 'いちばん先の1点'}」を外して入れ替えました。`, { label: '元に戻す', run: () => setKeep(ids) });
  } else toast(`気になるに入れました（${ids.length + 1}/3）。出口と予約のページで、くらべられます。`);
  setKeep([...ids, id]);
};

/** [data-keep="id"] のボタンを結ぶ（押した状態を同期） */
export function bindKeep(scope: ParentNode = document, data?: Record<string, KeepItem>) {
  const btns = Array.from(scope.querySelectorAll<HTMLButtonElement>('[data-keep]'));
  const sync = () => { const ids = getKeep(); btns.forEach((b) => b.setAttribute('aria-pressed', String(ids.includes(b.dataset.keep!)))); };
  btns.forEach((b) => b.addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    toggleKeep(b.dataset.keep!, (id) => data?.[id]?.title);
    b.classList.remove('is-pop'); void b.offsetWidth; b.classList.add('is-pop');
  }));
  addEventListener('keep-change', sync);
  addEventListener('storage', sync);
  sync();
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const x = document.createElement(tag);
  if (cls) x.className = cls;
  if (text != null) x.textContent = text;
  return x;
};

/** 選んだスタイルを描く。data-keep-mode="compare" なら、同じ項目を同じ位置にそろえた比較表 */
export function renderKeep(box: HTMLElement, data: Record<string, KeepItem>, empty: HTMLElement | null) {
  const compare = box.dataset.keepMode === 'compare';
  const wrap = box.closest<HTMLElement>('[data-keep-wrap]');
  const memoBtn = wrap?.querySelector<HTMLButtonElement>('[data-memo]');
  const draw = () => {
    const items = getKeep().map((id) => data[id]).filter(Boolean) as KeepItem[];
    if (compare) {
      const ask = askNow();
      const h = wrap?.querySelector('[data-keep-theme]');
      if (h) h.textContent = ask.label ? `「${ask.label}」で選んだ ${items.length} 点` : `選んだ ${items.length} 点`;
      const t = el('div', 'cmp');
      t.style.setProperty('--n', String(items.length));
      items.forEach((it) => {
        const col = el('a', 'cmp__c');
        (col as HTMLAnchorElement).href = `/works/${it.id}`;
        col.setAttribute('data-r5', 'work-link');
        const im = el('img'); im.src = it.img; im.alt = ''; im.width = 80; im.height = 100; im.loading = 'lazy';
        col.append(im, el('span', 'cmp__no', `No.${it.no}`), el('span', 'cmp__t', it.title));
        const dl = el('dl', 'cmp__dl');
        const row = (k: string, v?: string) => { const d = el('div'); d.append(el('dt', '', k), el('dd', '', v || '—')); dl.append(d); };
        if (ask.id) row(`${ask.label}に`, it.why?.[ask.id] || '写真の記録からは言えません。相談のときに確かめます。');
        row('長さ', it.length); row('料金', it.price); row('時間', it.minutes ? `約${it.minutes}分` : undefined); row('お手入れ', it.care || '相談のときに確認');
        col.append(dl);
        t.append(col);
      });
      box.replaceChildren(t, el('p', 'cmp__note', '写真はスタイルイメージ（実際の施術例ではありません）。料金は目安です。このサイトから予約は送信されません。'));
    } else {
      box.replaceChildren(...items.map((it) => {
        const a = el('a', 'kp');
        (a as HTMLAnchorElement).href = `/works/${it.id}`;
        a.setAttribute('data-r5', 'work-link');
        const im = el('img'); im.src = it.img; im.alt = ''; im.width = 64; im.height = 80; im.loading = 'lazy';
        const t = el('span', 'kp__t');
        t.append(el('small', '', `No.${it.no}・${it.length}`), document.createTextNode(it.title));
        if (it.price) t.append(el('small', 'kp__p', it.price));
        a.append(im, t);
        return a;
      }));
    }
    box.hidden = items.length === 0;
    if (empty) empty.hidden = items.length > 0;
    wrap?.classList.toggle('has-keep', items.length > 0);
    const n = wrap?.querySelector('[data-keep-n]');
    if (n) n.textContent = String(items.length);
  };
  // 相談メモ：選んだスタイルと、選んでいる相談を文字にしてコピー（送信はしない）
  memoBtn?.addEventListener('click', async () => {
    const items = getKeep().map((id) => data[id]).filter(Boolean) as KeepItem[];
    const ask = askNow();
    const text = ['TRUNK 相談メモ（デモサイトから作成。写真はスタイルイメージ）', ask.label ? `相談したいこと：${ask.label}` : '', ...items.map((it) => `・No.${it.no} ${it.title}（${it.length}${it.price ? '／' + it.price : ''}${it.minutes ? '／約' + it.minutes + '分' : ''}）${ask.id && it.why?.[ask.id] ? '\n　' + it.why[ask.id] : ''}`), `${location.origin}/works`].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(text); toast('相談メモをコピーしました。予約の窓口で貼り付けて使えます。'); }
    catch { toast('コピーできませんでした。選んだスタイルの番号を控えてください。'); }
  });
  addEventListener('keep-change', draw);
  addEventListener('storage', draw);
  draw();
}
