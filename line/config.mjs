/**
 * スタッフ用LINE（R3-B）の設定と非公開領域のパス。
 *
 * 非公開領域は既定で <repo>/.private（.gitignore 済み）。テストは LINE_DATA_DIR で別ディレクトリを使う。
 * ここに置くもの: SQLite（同意記録・下書き・監査ログ）、原本、派生画像、テスト用の鍵、デモ反映の stage/dist。
 * src/ には何も書かない。
 */
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * @typedef {object} LineConfig
 * @property {string} root            リポジトリのルート
 * @property {string} dataDir         非公開領域
 * @property {string} dbPath
 * @property {string} uploadsDir      原本（外へ出さない）
 * @property {string} incomingDir     受信直後の一時置き場（早期取得した画像）
 * @property {string} derivedDir      メタデータ除去・顔を隠した派生画像
 * @property {string} mockContentDir  模擬LINEプラットフォームが保持する画像（LINE の content API の代わり）
 * @property {string} stageDir        デモ反映用の隔離コピー（src/content + src/assets/works + 公開済み投稿）
 * @property {string} distDir         デモ反映のビルド出力
 * @property {string} astroCacheDir
 * @property {string} channelSecret   テスト用のチャネルシークレット（初回起動時に生成）
 * @property {string} mediaSecret     プレビュー・画像URLの署名鍵
 * @property {number} port            LINE サーバー
 * @property {number} demoPort        デモ反映の配信
 * @property {string} publicBase      プレビュー等のURLの基点
 * @property {string} demoBase        デモ反映のURLの基点
 * @property {number} maxImageBytes
 * @property {number} settleMs        順不同対策: ユーザーごとのキューで待つ時間
 * @property {boolean} markDemo       true = LINE 投稿を isDemo: true で書き出す（ローカル模擬の既定）
 * @property {boolean} mockEnabled    模擬LINE画面と /mock/* を有効にする（LINE_MOCK=0 で無効。実接続時は無効にする）
 * @property {number} maxDraftsPerWeek  記事の下書きを AI で作る上限（直近7日・全員で。大量生成をしない。LINE_MAX_DRAFTS_PER_WEEK）
 * @property {number} followupMax     コラムの追加質問の上限（1〜3。LINE_FOLLOWUP_MAX）
 * @property {string} metricsDir      Search Console・GA4 の取得結果の置き場（.private/metrics。line/tools/fetch-metrics.mjs が書く）
 * @property {object} [quality]       品質評価の設定の上書き（quality.mjs の QUALITY_DEFAULTS）
 */

/** @param {Partial<LineConfig> & {dataDir?: string}} [over] @returns {LineConfig} */
export function loadConfig(over = {}) {
  const dataDir = path.resolve(over.dataDir ?? process.env.LINE_DATA_DIR ?? path.join(PROJECT_ROOT, '.private'));
  mkdirSync(dataDir, { recursive: true });
  const secrets = loadSecrets(dataDir);
  const port = over.port ?? Number(process.env.LINE_PORT ?? 8787);
  const demoPort = over.demoPort ?? Number(process.env.LINE_DEMO_PORT ?? 8788);
  /** @type {LineConfig} */
  const cfg = {
    root: PROJECT_ROOT,
    dataDir,
    dbPath: path.join(dataDir, 'line.sqlite'),
    uploadsDir: path.join(dataDir, 'uploads'),
    incomingDir: path.join(dataDir, 'uploads', '_incoming'),
    derivedDir: path.join(dataDir, 'derived'),
    mockContentDir: path.join(dataDir, 'mock-content'),
    stageDir: path.join(dataDir, 'stage'),
    distDir: path.join(dataDir, 'demo-dist'),
    astroCacheDir: path.join(dataDir, 'astro-cache'),
    // 実チャネルにつなぐときは環境変数で渡す（ファイルには書かない）。無ければローカルのテスト用シークレット
    channelSecret: process.env.LINE_CHANNEL_SECRET || secrets.channelSecret,
    mediaSecret: secrets.mediaSecret,
    port,
    demoPort,
    publicBase: `http://127.0.0.1:${port}`,
    demoBase: `http://127.0.0.1:${demoPort}`,
    maxImageBytes: 10 * 1024 * 1024,
    settleMs: 120,
    markDemo: true,
    mockEnabled: process.env.LINE_MOCK !== '0',
    maxDraftsPerWeek: Number(process.env.LINE_MAX_DRAFTS_PER_WEEK ?? 5),
    followupMax: Math.max(1, Math.min(3, Number(process.env.LINE_FOLLOWUP_MAX ?? 3))),
    metricsDir: path.join(dataDir, 'metrics'),
    ...over,
  };
  for (const d of [cfg.uploadsDir, cfg.incomingDir, cfg.derivedDir, cfg.mockContentDir]) mkdirSync(d, { recursive: true });
  return cfg;
}

/**
 * テスト用のチャネルシークレット。初回に生成して .private/secrets.json に保存する（コミットしない）。
 * 実チャネルの値は使わない。実接続時は環境変数 LINE_CHANNEL_SECRET で渡す（README 参照）。
 */
function loadSecrets(dataDir) {
  const file = path.join(dataDir, 'secrets.json');
  if (existsSync(file)) {
    const s = JSON.parse(readFileSync(file, 'utf8'));
    if (s.channelSecret && s.mediaSecret) return s;
  }
  const s = {
    note: 'ローカル模擬用の鍵。実LINEチャネルの値ではありません。コミットしないこと。',
    channelSecret: randomBytes(16).toString('hex'),
    mediaSecret: randomBytes(32).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  writeFileSync(file, JSON.stringify(s, null, 2), { mode: 0o600 });
  return s;
}
