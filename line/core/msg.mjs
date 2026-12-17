/**
 * LINE メッセージの組み立て（Messaging API と同じ形式。模擬画面も同じ JSON を描画する）。
 * クイックリプライのラベルは20文字・最大13個、postback の data は300文字までという LINE の上限に合わせる。
 */

export const LABEL_MAX = 20;
export const QUICK_MAX = 13;

/** @param {string} s */
export const clip = (s, n = LABEL_MAX) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

/** postback data（a=操作, p=投稿, r=版, q=質問番号, v=値） */
export function encodeData(o) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v != null && v !== '') sp.set(k, String(v));
  const s = sp.toString();
  if (s.length > 300) throw new Error('postback data too long');
  return s;
}
export function decodeData(s) {
  const sp = new URLSearchParams(String(s ?? ''));
  return Object.fromEntries(sp.entries());
}

/**
 * @param {string} text
 * @param {Array<{label: string, data?: string, type?: 'camera'|'cameraRoll'}>} [items]
 */
export function text(text, items) {
  /** @type {any} */
  const m = { type: 'text', text: text.slice(0, 5000) };
  if (items?.length) m.quickReply = { items: items.slice(0, QUICK_MAX).map(quickItem) };
  return m;
}

function quickItem(i) {
  if (i.type === 'camera') return { type: 'action', action: { type: 'camera', label: clip(i.label) } };
  if (i.type === 'cameraRoll') return { type: 'action', action: { type: 'cameraRoll', label: clip(i.label) } };
  return { type: 'action', action: { type: 'postback', label: clip(i.label), data: i.data, displayText: i.display ?? i.label } };
}

export const flex = (altText, contents, items) => {
  /** @type {any} */
  const m = { type: 'flex', altText: altText.slice(0, 400), contents };
  if (items?.length) m.quickReply = { items: items.slice(0, QUICK_MAX).map(quickItem) };
  return m;
};

export const t = (text, o = {}) => ({ type: 'text', text: String(text), wrap: true, ...o });
export const box = (layout, contents, o = {}) => ({ type: 'box', layout, contents, ...o });
export const img = (url, o = {}) => ({ type: 'image', url, size: 'full', aspectMode: 'cover', aspectRatio: '4:5', ...o });
export const sep = (o = {}) => ({ type: 'separator', ...o });
export const btn = (label, data, o = {}) => ({ type: 'button', action: { type: 'postback', label: clip(label), data, displayText: label }, height: 'sm', ...o });
export const uriBtn = (label, uri, o = {}) => ({ type: 'button', action: { type: 'uri', label: clip(label), uri }, height: 'sm', ...o });

/** 小さな表（左にラベル、右に値） */
export const row = (k, v) =>
  box('baseline', [t(k, { size: 'xs', color: '#8a8d84', flex: 2 }), t(v, { size: 'sm', color: '#232521', flex: 5 })], { spacing: 'sm' });
