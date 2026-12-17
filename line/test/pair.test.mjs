/**
 * 施術前後の比較の2つの経路（R4-B）。生成した Markdown の frontmatter を読み、テンプレートと同じ表示条件（shouldShowPair）で確かめる。
 *  (a) デモ: 同じ原本を前後に使う表示確認（demo-same-source）。isDemo かつ隔離ビルドだけ
 *  (b) 実運用: 同じ方・同じ施術の異なる前後写真を担当が確認（confirmed-same-person）。isDemo でないときだけ
 *  禁止: 原本の違うデモ、確認のない実運用、同じ写真の実運用、種類の無い比較、スタイルイメージ
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { workMarkdown } from '../core/markdown.mjs';
import { classifyPair, shouldShowPair, PAIR_KIND, DEMO_BEFORE_ALT } from '../core/pair-kind.mjs';

const post = { id: 'P1', slug: 'line-test', created_at: '2026-12-18T00:00:00Z' };
const draft = { title: 't', lead: 'l', judgment: 'j' };
const baseData = (pair) => ({ treatments: ['cut'], hairstyle: 'bob', staffId: 'aoi', consent: { scope: 'face' }, pair });
const confirmed = { beforeId: 'Ib', afterId: 'Ia', confirmed: true, sameAngle: true };

/** frontmatter の before を JSON として取り出す（workMarkdown は JSON 表記で書く） */
function beforeOf(md) {
  const m = /^before: (.+)$/m.exec(md);
  return m ? JSON.parse(m[1]) : undefined;
}
function render({ pair = confirmed, isDemo, after = 'sha256:a', before = 'sha256:b' }) {
  const md = workMarkdown({
    post, snap: { draft, data: baseData(pair) }, revision: 1, isDemo,
    images: { after: [{ rel: 'a.jpg', alt: 'a', source: after }], before: { rel: 'b.jpg', alt: '同じ方の施術前', source: before } },
  });
  return { md, before: beforeOf(md), cover: { source: after }, isDemo };
}
const shown = (r, stageBuild) => shouldShowPair({ kind: 'case', isDemo: r.isDemo, before: r.before }, r.cover, { stageBuild });

test('(a) デモ: 同じ原本 → demo-same-source。表示は隔離ビルドだけ。代替テキストに「実際の施術前ではない」', () => {
  const r = render({ isDemo: true, after: 'raw:X', before: 'raw:X' });
  assert.equal(r.before.pairKind, PAIR_KIND.DEMO);
  assert.equal(r.before.alt, DEMO_BEFORE_ALT);
  assert.match(r.before.alt, /実際の施術前ではありません/);
  assert.equal(shown(r, true), true, '隔離ビルド（stage）では表示確認として出す');
  assert.equal(shown(r, false), false, '通常ビルドでは出さない');
  // 同じ frontmatter でも isDemo を外したら出さない（デモの組を実例として出さない）
  assert.equal(shouldShowPair({ kind: 'case', isDemo: false, before: r.before }, r.cover, { stageBuild: true }), false);
});

test('(b) 実運用: 異なる原本・担当の確認あり → confirmed-same-person。isDemo でないときだけ表示', () => {
  const r = render({ isDemo: false });
  assert.equal(r.before.pairKind, PAIR_KIND.REAL);
  assert.equal(r.before.pairConfirmed, true);
  assert.equal(r.before.alt, '同じ方の施術前');
  assert.equal(shown(r, false), true);
  assert.equal(shown(r, true), true);
  assert.equal(shouldShowPair({ kind: 'case', isDemo: true, before: r.before }, r.cover, { stageBuild: true }), false, '実運用の組はデモでは出さない');
});

test('禁止: 原本の違うデモ（別人の可能性）は書き出さない・表示しない', () => {
  const r = render({ isDemo: true, after: 'raw:X', before: 'sha256:other' });
  assert.equal(r.before, undefined);
  assert.doesNotMatch(r.md, /before:/);
  // 手で書いた frontmatter でも、原本が違えばデモの比較は出ない
  assert.equal(shouldShowPair({ kind: 'case', isDemo: true, before: { pairConfirmed: true, pairKind: PAIR_KIND.DEMO, source: 'sha256:other' } }, { source: 'raw:X' }, { stageBuild: true }), false);
});

test('禁止: 担当の確認が無い・「違う／わからない」・画像に結びついていない実運用は書き出さない', () => {
  for (const pair of [null, { ...confirmed, confirmed: null }, { ...confirmed, confirmed: false }, { ...confirmed, afterId: null }]) {
    const r = render({ isDemo: false, pair });
    assert.equal(r.before, undefined, JSON.stringify(pair));
  }
  // 手で書いた frontmatter で pairConfirmed が無ければ出ない
  assert.equal(shouldShowPair({ kind: 'case', isDemo: false, before: { pairConfirmed: false, pairKind: PAIR_KIND.REAL, source: 'sha256:b' } }, { source: 'sha256:a' }, { stageBuild: false }), false);
});

test('禁止: 実運用で前後が同じ写真・原本の識別子が無い・種類の無い比較・スタイルイメージ', () => {
  assert.equal(render({ isDemo: false, after: 'sha256:a', before: 'sha256:a' }).before, undefined, '同じ写真は実際の前後ではない');
  assert.equal(render({ isDemo: false, after: '', before: 'sha256:b' }).before, undefined, '識別子が無ければ判定できない');
  assert.equal(render({ isDemo: true, after: '', before: '' }).before, undefined);
  assert.equal(shouldShowPair({ kind: 'case', isDemo: false, before: { pairConfirmed: true, source: 'sha256:b' } }, { source: 'sha256:a' }, { stageBuild: false }), false, 'pairKind の無い比較は出さない');
  assert.equal(shouldShowPair({ kind: 'case', isDemo: false, before: { pairConfirmed: true, pairKind: PAIR_KIND.REAL, source: 'sha256:a' } }, { source: 'sha256:a' }, { stageBuild: false }), false, '実運用の種類でも同じ写真なら出さない');
  assert.equal(shouldShowPair({ kind: 'sample', isDemo: false, before: { pairConfirmed: true, pairKind: PAIR_KIND.REAL, source: 'sha256:b' } }, { source: 'sha256:a' }, { stageBuild: false }), false, 'スタイルイメージには出さない');
});

test('classifyPair は理由を返す（説明できる判定）', () => {
  assert.match(classifyPair({ isDemo: true, pair: confirmed, before: { source: 'a' }, cover: { source: 'b' } }).reason, /同じ原本のときだけ/);
  assert.match(classifyPair({ isDemo: false, pair: { ...confirmed, confirmed: false }, before: { source: 'a' }, cover: { source: 'b' } }).reason, /確認していない/);
});

// サイトのテンプレート（src/pages/works/[slug].astro）が shouldShowPair と同じ条件で表示を分けていること（R4 で統合）
// （条件は shouldShowPair と同じ: 実運用は isDemo でなく source が異なる、デモは isDemo・隔離ビルド・source が一致。種類が無ければ出さない）
test('サイトのテンプレートが before.pairKind で表示を分ける', async () => {
  const { readFileSync } = await import('node:fs');
  const path = await import('node:path');
  const { PROJECT_ROOT } = await import('../config.mjs');
  const src = readFileSync(path.join(PROJECT_ROOT, 'src/pages/works/[slug].astro'), 'utf8');
  assert.match(src, /pairKind/);
  assert.match(src, /confirmed-same-person/);
  assert.match(src, /demo-same-source/);
  assert.match(src, /pk === 'confirmed-same-person' && !d\.isDemo && !!bs && !!cs && bs !== cs/);
  assert.match(src, /pk === 'demo-same-source' && d\.isDemo && stageBuild && !!bs && bs === cs/);
  assert.doesNotMatch(src, /!d\.isDemo \|\| \(stageBuild/); // 旧条件（種類を見ない）が残っていない
});
