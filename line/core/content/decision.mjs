/**
 * 新しい記事か、既存記事の更新か（R4-C）。
 *
 * 使うもの: 検索意図の重複判定（intent.mjs）＋既存ページの成績（Search Console・GA4。あれば）＋記事の新しさ。
 * 欠測は欠測として扱う（0 とみなさない）。判断の理由はすべて文で返す。
 *
 *   同じ問いの既存記事がある  → update（優先度: 検索で表示されているのにクリックが少ない／古い → 高、最近更新した → 低）
 *   近い問いの記事だけがある → new（近い記事へ相互にリンクする）
 *   どちらも無い             → new
 */
import { findIntentMatches } from './intent.mjs';

const DAY = 86_400_000;
/** 欠測（null）は「不明（欠測）」と書く。0 回にしない */
const shown = (v) => (v == null ? '不明（欠測）' : `${v}回`);

/** 成績の取り出し（欠測なら missing: true。データはあるが行が無いなら found: false） */
export function pagePerformance(slug, { search, analytics } = {}) {
  const path = `/journal/${slug}`;
  const same = (p) => {
    try {
      return new URL(p, 'https://x').pathname.replace(/\/$/, '') === path;
    } catch {
      return false;
    }
  };
  const out = {};
  if (!search || search.missing) out.search = { missing: true, reason: search?.reason ?? '未接続' };
  else {
    const row = (search.pages ?? []).find((p) => same(p.page));
    out.search = row ? { missing: false, found: true, real: search.real === true, impressions: row.impressions, clicks: row.clicks, ctr: row.ctr ?? null, position: row.position ?? null } : { missing: false, found: false, real: search.real === true, truncated: !!search.truncated };
  }
  if (!analytics || analytics.missing) out.analytics = { missing: true, reason: analytics?.reason ?? '未接続' };
  else {
    const row = (analytics.pages ?? []).find((p) => same(p.page));
    out.analytics = row ? { missing: false, found: true, real: analytics.real === true, views: row.views, sessions: row.sessions ?? null } : { missing: false, found: false, real: analytics.real === true, truncated: !!analytics.truncated };
  }
  return out;
}

/**
 * @param {{ question: string, articles: {slug: string, title: string, date?: string, updated?: string}[], search?: any, analytics?: any, now?: number, staleDays?: number, recentDays?: number }} o
 * @returns {{ action: 'update'|'new', priority: 'high'|'normal'|'low', target: any, related: any[], reasons: string[], missing: string[], intent: any }}
 */
export function decideArticle({ question, articles, search, analytics, now = Date.now(), staleDays = 365, recentDays = 60 }) {
  const matches = findIntentMatches(question, articles);
  const same = matches.find((m) => m.verdict === 'same') ?? null;
  const related = matches.filter((m) => m.verdict === 'related').slice(0, 3).map((m) => ({ slug: m.article.slug, title: m.article.title, score: m.score, reasons: m.reasons }));
  const reasons = [];
  const missing = [];
  if (!same) {
    reasons.push(related.length
      ? `同じ問いの記事は無い。近い記事（${related.map((r) => `「${r.title}」`).join('、')}）とは問いが違うため新しい記事にし、相互にリンクする`
      : '同じ問い・近い問いの既存記事は無い → 新しい記事');
    return { action: 'new', priority: 'normal', target: null, related, reasons, missing, intent: null };
  }
  const a = same.article;
  reasons.push(`既存記事「${a.title}」と同じ問い（一致度 ${same.score.toFixed(2)}／${same.reasons.slice(0, 2).join('／')}）→ 新しい記事にせず更新`);
  const perf = pagePerformance(a.slug, { search, analytics });
  let priority = 'normal';
  if (perf.search.missing) {
    missing.push('検索（Search Console）');
    reasons.push(`検索の成績：欠測（${perf.search.reason}）。0 とはみなさず、判断に使っていません`);
  } else if (!perf.search.found) {
    reasons.push(`検索の成績：取得したデータにこのページの行なし${perf.search.truncated ? '（データが途中までのため不明）' : '（期間中の表示の記録なし）'}`);
  } else {
    const s = perf.search;
    const ctr = s.impressions.current != null && s.clicks.current != null && s.impressions.current > 0 ? s.clicks.current / s.impressions.current : null;
    reasons.push(`検索の成績${s.real ? '' : '（テストデータ）'}：表示 ${shown(s.impressions.current)}（前期間 ${shown(s.impressions.previous)}）・クリック ${shown(s.clicks.current)}`);
    if (ctr != null && s.impressions.current >= 50 && ctr < 0.02) {
      priority = 'high';
      reasons.push('表示されているのにクリックが少ない → 冒頭の答えと題名を見直す更新を優先');
    }
  }
  if (perf.analytics.missing) {
    missing.push('アクセス解析（GA4）');
    reasons.push(`閲覧：欠測（${perf.analytics.reason}）。0 とはみなしません`);
  } else if (perf.analytics.found) {
    const v = perf.analytics;
    reasons.push(`閲覧${v.real ? '' : '（テストデータ）'}：${shown(v.views.current)}（前期間 ${shown(v.views.previous)}）${v.sessions ? `・セッション ${v.sessions.current ?? '不明（欠測）'}` : ''}（検索のクリックとは別の数）`);
  } else reasons.push('閲覧：取得したデータにこのページの行なし');
  const last = Date.parse(a.updated ?? a.date ?? '');
  if (Number.isFinite(last)) {
    const age = Math.floor((now - last) / DAY);
    if (age >= staleDays) {
      priority = 'high';
      reasons.push(`最終更新から ${age}日 → 内容の確認を優先`);
    } else if (age <= recentDays) {
      if (priority !== 'high') priority = 'low';
      reasons.push(`最終更新から ${age}日（最近更新済み。急ぎではない）`);
    } else reasons.push(`最終更新から ${age}日`);
  } else {
    missing.push('記事の日付');
    reasons.push('記事の日付：不明');
  }
  return { action: 'update', priority, target: { slug: a.slug, title: a.title }, related, reasons, missing, intent: { score: same.score, reasons: same.reasons } };
}
