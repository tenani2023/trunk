/**
 * SEO・AIO のコンテンツ生成の基盤（R4-C）をまとめる入口。会話（flows/column.mjs・flows/memo.mjs）と道具（line/tools）が使う。
 *
 *   insights   過去の施術事例からの知見（insights.mjs）
 *   intent     既存コラムとの検索意図の重複判定（intent.mjs）
 *   memos      スタッフの相談メモ（memos.mjs。LINE の「相談メモ」）
 *   registry   外部情報の出典台帳（adapters/external-fetcher.mjs。取得は既定で無効）
 *   decision   新規か更新か（decision.mjs）
 *   followup   担当への追加質問（followup.mjs）
 *   linking    事例・料金・スタッフとの関連（linking.mjs）
 *   quality    記事の品質評価と生成数の上限（quality.mjs）
 */
import path from 'node:path';
import { loadSiteWorks, fromLiveCases, extractInsights, materialsFor } from './insights.mjs';
import { MemoStore } from './memos.mjs';
import { evaluateArticle, GenerationLimiter } from './quality.mjs';
import { SourceRegistry } from '../../adapters/external-fetcher.mjs';

export class ContentServices {
  /**
   * @param {{ db: import('node:sqlite').DatabaseSync, root: string, livePosts: () => {cases: any[], articles: any[]}, topics: () => any, config: any }} o
   */
  constructor({ db, root, livePosts, topics, config }) {
    this.db = db;
    this.root = root;
    this.livePosts = livePosts;
    this.topics = topics;
    this.config = config;
    this.memos = new MemoStore(db);
    this.registry = new SourceRegistry(db);
    this.limiter = new GenerationLimiter(db, { maxPerWeek: config.maxDraftsPerWeek ?? 5 });
  }

  /** サイトの事例＋公開中の LINE の事例（LINE はデモ反映のあいだ isDemo） */
  works() {
    return [...loadSiteWorks([path.join(this.root, 'src/content/works')]), ...fromLiveCases(this.livePosts().cases, { isDemo: this.config.markDemo !== false })];
  }

  insights() {
    return extractInsights(this.works());
  }

  /** 話題の材料（既定は実例だけ） */
  materials(topicIds, o = {}) {
    return materialsFor(this.insights(), topicIds, o);
  }

  /** 既存記事（本文つき。重複の判定用） */
  articlesWithText() {
    return this.topics().articles().map((a) => ({
      slug: a.slug, title: a.title,
      text: [a.answer, ...(a.sections ?? []).flatMap((s) => [...(s.paras ?? []), ...(s.list ?? [])])].filter(Boolean).join('\n'),
    }));
  }

  /**
   * 下書きの品質（draft.trace に入力の控えがある）
   * @param {any} draft  @param {{ mode?: 'new'|'update', slug?: string }} o
   */
  evaluate(draft, { mode = 'new', slug = null, data = null } = {}) {
    return evaluateArticle({ draft, trace: draft.trace ?? legacyTrace(data, this.topics(), mode), mode, targetSlug: slug, existingArticles: this.articlesWithText(), config: this.config.quality ?? {} });
  }
}

/** R4-C より前の下書き（入力の控え trace が無い）: 候補の材料と補足の答えから控えを作る（スタッフの修正は含まれないため、止まることがある） */
function legacyTrace(data, topics, mode) {
  const c = data?.candidate;
  if (!c) return {};
  const m = c.materials ?? {};
  const existing = mode === 'update' && c.target ? topics.articles().find((a) => a.slug === c.target.slug) : null;
  return {
    staff: [...(m.answer ?? []), ...(m.conditions ?? []), ...(m.care ?? []), ...(m.beforeConsult ?? []), data.followUp?.a].filter(Boolean),
    works: (m.cases ?? []).map((x) => ({ slug: x.slug, title: x.title, text: [x.judgment, x.care].filter(Boolean).join('\n') })),
    existing: existing ? [existing.title, existing.answer, ...(existing.sections ?? []).flatMap((x) => [x.h ?? '', ...(x.paras ?? [])])].filter(Boolean) : [],
  };
}
