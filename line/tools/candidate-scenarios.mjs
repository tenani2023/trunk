/**
 * コラム候補の3条件（同じカテゴリ「縮毛矯正・ストレート」、同じ相談メモ）で、候補の順序・根拠・新規か更新かが
 * どう変わるかを示す。すべてテストデータ（line/fixtures/scenarios/*）。実測値ではない。
 *   search    … 検索の実績あり（Search Console の UI エクスポート形式の CSV を取り込む）
 *   missing   … 検索・解析とも欠測
 *   duplicate … search ＋ 同じ問いの既存記事（試験用の記事）とその閲覧（GA4 のエクスポート形式の CSV）
 * node line/tools/candidate-scenarios.mjs で Markdown の表を出力する。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TopicPlanner } from '../core/topics.mjs';
import { PROJECT_ROOT } from '../config.mjs';

const DIR = path.join(PROJECT_ROOT, 'line/fixtures/scenarios');
export const SCENARIOS = [
  { id: 'search', label: '検索実績あり' },
  { id: 'missing', label: '欠測（検索・解析なし）' },
  { id: 'duplicate', label: '既存記事と重複（＋閲覧）' },
];

export function runScenarios({ topic = 'straight', month = 12 } = {}) {
  return SCENARIOS.map((s) => {
    const planner = new TopicPlanner({
      root: PROJECT_ROOT,
      fixturesDir: path.join(DIR, s.id),
      livePosts: () => ({ cases: [], articles: [] }),
      extraJournalDirs: s.id === 'duplicate' ? [path.join(DIR, s.id, 'journal')] : [],
    });
    const r = planner.candidates({ staffId: 'rin', topic, month, allow: () => true });
    return { ...s, list: r.list, sources: r.sources };
  });
}

export function scenariosMarkdown(results = runScenarios()) {
  const out = [
    '| 条件 | 順位 | 候補 | 新規/更新 | 今書く理由（カード） | 根拠（「根拠を見る」） |',
    '|---|---|---|---|---|---|',
  ];
  for (const r of results) {
    for (const c of r.list) {
      out.push(`| ${r.label} | ${c.no} | ${c.title} | ${c.mode === 'update' ? `更新（${c.target.slug}）` : '新規'} | ${c.whyNow} | ${c.why.join('<br>')} |`);
    }
    out.push(`| ${r.label} | — | 取得元 | | | ${r.sources.join('<br>')} |`);
  }
  return `${out.join('\n')}\n\n※ すべてテストデータ（line/fixtures/scenarios）。実測値ではありません。同じ相談メモ・同じカテゴリで、検索データ・既存記事の有無だけを変えています。\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  process.stdout.write(scenariosMarkdown());
}
