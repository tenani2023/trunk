/**
 * スマホ用プレビュー（未掲載の版を、公開ページと同じ並び・同じ色で表示する）。
 * URL は投稿ID・版ごとの署名つき（推測できない）。ローカルのみ。
 * 公開ページのビルドは時間がかかるため、確認用はこの軽量版で描く。最終的な見た目は「デモ反映」で確認する。
 */
import { createHmac } from 'node:crypto';
import { concernLabel, hairstyleLabel, staffById, treatmentLabel, yen, journalTopicLabel, findMenuItem } from '../site-data.mjs';
import { bodyMarkdown } from './markdown.mjs';
import { pairValid, FOCUS } from './case-images.mjs';
import { classifyPair, PAIR_KIND } from './pair-kind.mjs';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const token = (secret, ...parts) => createHmac('sha256', secret).update(parts.join(':')).digest('hex').slice(0, 24);

const CSS = `
:root{--paper:#f4f2ed;--paper-2:#eae7df;--ink:#232521;--ink-2:#5b5e57;--ink-3:#8a8d84;--moss:#5e664f;--line:rgba(35,37,33,.16)}
*{box-sizing:border-box;margin:0;padding:0}
body{background:var(--paper);color:var(--ink);font-family:'Noto Sans JP Variable','Noto Sans JP','Hiragino Sans','Yu Gothic',system-ui,sans-serif;font-size:16px;line-height:1.85;-webkit-text-size-adjust:100%}
.bar{position:sticky;top:0;z-index:2;background:#232521;color:#f4f2ed;font-size:12px;letter-spacing:.06em;padding:8px 16px;display:flex;justify-content:space-between}
.hd{display:flex;justify-content:space-between;align-items:center;padding:14px 20px;border-bottom:1px solid var(--line)}
.logo{font-family:'Instrument Serif',Georgia,serif;font-size:24px;letter-spacing:.04em}
.wrap{padding:0 20px}
.crumb{font-size:12px;color:var(--ink-3);padding:14px 20px 10px}
.cover{width:100%;aspect-ratio:4/5;object-fit:cover;display:block;background:var(--paper-2)}
.more{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.more img{width:100%;aspect-ratio:4/5;object-fit:cover;display:block}
.ba{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}
.ba figure{position:relative}.ba img{width:100%;aspect-ratio:4/5;object-fit:cover;display:block}
.ba figcaption{position:absolute;left:6px;top:6px;background:rgba(244,242,237,.9);font-size:11px;padding:0 6px}
.meta{font-size:13px;letter-spacing:.08em;color:var(--ink-2);margin-top:22px}
h1{font-size:26px;font-weight:500;line-height:1.45;letter-spacing:.03em;margin-top:8px}
.lead{font-size:17px;line-height:1.9;margin-top:12px}
dl.story{border-top:1px solid var(--line);margin-top:24px}
dl.story div{padding:16px 0;border-bottom:1px solid var(--line)}
dl.story dt{font-size:13px;letter-spacing:.1em;color:var(--moss);font-weight:500}
dl.story dd{line-height:1.95;margin-top:4px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px;font-size:13px}
.chips span{border:1px solid var(--line);border-radius:99px;padding:2px 12px}
dl.facts{margin-top:18px}
dl.facts div{display:grid;grid-template-columns:6.5em 1fr;gap:12px;padding:10px 0;border-bottom:1px solid var(--line)}
dl.facts dt{font-size:13px;color:var(--ink-2)}
.num{font-family:'Instrument Serif',Georgia,serif;font-size:22px}
.cta{display:block;text-align:center;background:var(--ink);color:var(--paper);padding:14px;margin:24px 0 40px;text-decoration:none;letter-spacing:.08em}
.q{font-family:'Instrument Serif',Georgia,serif;font-style:italic;color:var(--moss);font-size:88px;line-height:.8;margin-top:24px}
.answer{display:grid;grid-template-columns:2.2em 1fr;border-top:1px solid var(--ink);padding-top:16px;margin-top:14px;font-size:17px;line-height:1.95}
.answer .a{font-family:'Instrument Serif',Georgia,serif;font-style:italic;color:var(--moss);font-size:30px;line-height:1}
.by{font-size:13px;color:var(--ink-2);margin-top:22px;padding-bottom:16px;border-bottom:1px solid var(--line)}
.prose{margin-top:20px;font-size:17px;line-height:2}
.prose h2{font-size:20px;font-weight:500;line-height:1.5;margin:2em 0 .8em;padding-top:.8em;border-top:1px solid var(--line)}
.prose p+p{margin-top:1em}
.prose ul{list-style:none;background:var(--paper-2);padding:1em 1.2em;margin:1em 0}
.prose li::before{content:'— ';color:var(--moss)}
.note{font-size:12px;color:var(--ink-3);margin:24px 0}
`;

const page = (title, bar, body) => `<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><link rel="stylesheet" href="/vendor/noto/index.css"><link rel="stylesheet" href="/vendor/serif/400.css"><link rel="stylesheet" href="/vendor/serif/400-italic.css"><title>${esc(title)}｜プレビュー</title><style>${CSS}</style></head><body><div class="bar"><span>プレビュー（未掲載）</span><span>${esc(bar)}</span></div><header class="hd"><span class="logo">TRUNK</span><span style="font-size:12px;color:#5b5e57">美容室</span></header>${body}</body></html>`;

/**
 * @param {object} o
 * @param {any} o.post
 * @param {{revision: number, draft: any, data: any}} o.snap
 * @param {(imageId: string) => string} o.mediaUrl
 * @param {any[]} o.images
 */
export function renderCasePreview({ snap, mediaUrl, images, isDemo = true }) {
  const { draft: d, data } = snap;
  const order = data.afterOrder ?? images.filter((i) => i.role === 'after').map((i) => i.id);
  const after = order.map((id) => images.find((i) => i.id === id)).filter(Boolean);
  // 比較はサイトと同じ規則（pair-kind.mjs）で出す: デモは同じ原本のときだけ、実運用は確認済みで原本が別のときだけ
  const candidate = pairValid(data) ? images.find((i) => i.id === data.pair.beforeId) : null;
  const srcOf = (img) => img && (data.pins?.[img.id]?.source ?? img.source ?? undefined);
  const pair = candidate ? classifyPair({ isDemo, pair: data.pair, before: { source: srcOf(candidate) }, cover: { source: srcOf(after[0]) } }) : { kind: null, reason: '' };
  const before = pair.kind ? candidate : null;
  const pairNote = candidate && !pair.kind
    ? `<p class="note">${isDemo ? '比較は表示しません（デモでは同じ原本の場合だけ）。' : `比較は表示しません（${esc(pair.reason)}）。`}</p>`
    : pair.kind === PAIR_KIND.DEMO ? '<p class="note">比較はデモの表示確認です（仕上がりと同じ写真。実際の施術前ではありません）。</p>' : '';
  const staff = staffById(data.staffId);
  const price = data.price?.decision === 'approved' ? data.price : null;
  const media = before
    ? `<img class="cover" src="${mediaUrl(after[0].id)}" alt=""><div class="ba"><figure><img src="${mediaUrl(before.id)}" alt=""><figcaption>施術前</figcaption></figure><figure><img src="${mediaUrl(after[0].id)}" alt=""><figcaption>仕上がり</figcaption></figure></div>`
    : `<img class="cover" src="${mediaUrl(after[0]?.id)}" alt="">`;
  // 2枚目以降はスタッフが選んだ切り取りの位置（サイトの photos[].focus と同じ object-position）
  const pos = (id) => (data.focus?.[id] ? ` style="object-position:${FOCUS[data.focus[id]]}"` : '');
  const more = after.length > 1 ? `<div class="more">${after.slice(1).map((i) => `<img src="${mediaUrl(i.id)}"${pos(i.id)} alt="">`).join('')}</div>` : '';
  const body = `<p class="crumb">トップ ／ 施術事例 ／ ${esc(treatmentLabel(data.treatments[0]))}</p>
  <div>${media}${more}</div>${pairNote}
  <div class="wrap">
    <p class="meta">${data.treatments.map((t) => esc(treatmentLabel(t))).join(' ＋ ')}　／　${esc(hairstyleLabel(data.hairstyle))}</p>
    <h1>${esc(d.title)}</h1>
    <p class="lead">${esc(d.lead)}</p>
    <dl class="story">
      ${d.request ? `<div><dt>ご希望</dt><dd>${esc(d.request)}</dd></div>` : ''}
      <div><dt>担当の判断</dt><dd>${esc(d.judgment)}</dd></div>
      ${d.finish ? `<div><dt>仕上がり</dt><dd>${esc(d.finish)}</dd></div>` : ''}
      ${d.care ? `<div><dt>お手入れ</dt><dd>${esc(d.care)}</dd></div>` : ''}
    </dl>
    ${data.concerns?.length ? `<div class="chips">${data.concerns.map((c) => `<span>${esc(concernLabel(c))}</span>`).join('')}</div>` : ''}
    <dl class="facts">
      ${data.price?.decision === 'approved' && data.price.menu?.length ? `<div><dt>メニュー</dt><dd>${esc(data.price.menu.join('、'))}</dd></div>` : ''}
      ${price?.price ? `<div><dt>料金の目安</dt><dd><span class="num">${esc(yen(price.price))}</span>（税込）</dd></div>` : ''}
      ${price?.minutes ? `<div><dt>時間の目安</dt><dd>約 <span class="num">${price.minutes}</span> 分</dd></div>` : ''}
      ${staff ? `<div><dt>担当</dt><dd>${esc(staff.name)}（${esc(staff.role)}）</dd></div>` : ''}
    </dl>
    <a class="cta" href="#">この事例を見せて相談する</a>
    <p class="note">掲載範囲：${esc({ face: '顔出し可', 'face-hidden': '顔を隠す', 'back-only': '後ろ姿のみ' }[data.consent?.scope] ?? '')}${pair.kind === PAIR_KIND.REAL ? '・施術前は担当が同一の方・同一施術と確認済み' : ''}。このページは確認用で、公開されていません。</p>
  </div>`;
  return page(d.title, `版 ${snap.revision}`, body);
}

export function renderColumnPreview({ snap, caseTitles }) {
  const d = snap.draft;
  const author = staffById(d.authorId);
  const html = bodyMarkdown(d.sections)
    .split(/\n{2,}/)
    .map((b) => b.startsWith('## ') ? `<h2>${esc(b.slice(3))}</h2>` : b.startsWith('- ') ? `<ul>${b.split('\n').map((l) => `<li>${esc(l.slice(2))}</li>`).join('')}</ul>` : `<p>${esc(b)}</p>`)
    .join('');
  const menuRows = (d.relatedMenu ?? []).map((n) => ({ n, i: findMenuItem(n) })).filter((r) => r.i);
  const body = `<p class="crumb">トップ ／ コラム</p><div class="wrap">
    <p class="meta">${d.topics.map((t) => esc(journalTopicLabel(t))).join('・')}</p>
    <p class="q">Q.</p><h1>${esc(d.title)}</h1>
    <div class="answer"><span class="a">A.</span><p>${esc(d.answer || '（冒頭の答えがまだありません）')}</p></div>
    <p class="by">書いた人：${esc(author?.name ?? '')}</p>
    <div class="prose">${html}</div>
    ${caseTitles.length ? `<dl class="facts" style="margin-top:32px"><div><dt>近い事例</dt><dd>${caseTitles.map(esc).join('<br>')}</dd></div>${menuRows.map((r) => `<div><dt>${esc(r.n)}</dt><dd class="num">${esc(yen(r.i))}</dd></div>`).join('')}</dl>` : ''}
    <a class="cta" href="#">予約・相談する</a>
    <p class="note">このページは確認用で、公開されていません。</p>
  </div>`;
  return page(d.title, `版 ${snap.revision}`, body);
}
