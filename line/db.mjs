/**
 * SQLite（node:sqlite の DatabaseSync）。非公開領域にだけ置く。
 * 同意記録・入力者・原本の場所・下書き・監査ログはここにあり、公開サイト（src/）には出さない。
 */
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

-- LINE の userId とスタッフの対応。担当者（staff_id）と入力者（この行の line_user_id）は別に記録する。
CREATE TABLE IF NOT EXISTS staff_users (
  line_user_id TEXT PRIMARY KEY,
  staff_id     TEXT NOT NULL,
  label        TEXT NOT NULL,
  can_publish  INTEGER NOT NULL DEFAULT 0,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at   TEXT NOT NULL,
  revoked_at   TEXT
);

-- 会話の状態（1ユーザー1セッション）。seq は質問ごとに増え、古いボタンを見分ける。
CREATE TABLE IF NOT EXISTS sessions (
  line_user_id TEXT PRIMARY KEY,
  flow         TEXT,
  step         TEXT,
  post_id      TEXT,
  ctx          TEXT NOT NULL DEFAULT '{}',
  seq          INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL
);

-- 投稿（事例・コラム）。id と slug は固定。revision は内容の版、version は楽観ロック用。
CREATE TABLE IF NOT EXISTS posts (
  id             TEXT PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('case','column')),
  slug           TEXT NOT NULL UNIQUE,
  status         TEXT NOT NULL,
  revision       INTEGER NOT NULL DEFAULT 0,
  version        INTEGER NOT NULL DEFAULT 1,
  staff_id       TEXT NOT NULL,
  input_staff_id TEXT NOT NULL,
  input_user_id  TEXT NOT NULL,
  data           TEXT NOT NULL DEFAULT '{}',
  draft          TEXT,
  resume         TEXT,
  live_revision  INTEGER,
  verified_at    TEXT,
  last_error     TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL
);

-- 確認画面を出した版の控え。掲載はこの控えから書き出す（確認後の書き換えを防ぐ）。
CREATE TABLE IF NOT EXISTS post_revisions (
  post_id    TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  revision   INTEGER NOT NULL,
  draft      TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  PRIMARY KEY (post_id, revision)
);

CREATE TABLE IF NOT EXISTS images (
  id            TEXT PRIMARY KEY,
  post_id       TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  role          TEXT NOT NULL CHECK (role IN ('after','before')),
  ord           INTEGER NOT NULL,
  original_path TEXT,
  clean_path    TEXT,
  hidden_path   TEXT,
  format        TEXT NOT NULL,
  width         INTEGER NOT NULL,
  height        INTEGER NOT NULL,
  sha256        TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'active',
  created_at    TEXT NOT NULL
);

-- 同意（掲載許可）の記録。非公開。撤回日時も残す。
CREATE TABLE IF NOT EXISTS consents (
  id                 TEXT PRIMARY KEY,
  post_id            TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  scope              TEXT NOT NULL CHECK (scope IN ('face','face-hidden','back-only','unconfirmed')),
  minor              INTEGER,
  guardian           TEXT,
  purpose            TEXT NOT NULL,
  confirmer_staff_id TEXT NOT NULL,
  confirmer_user_id  TEXT NOT NULL,
  confirmed_at       TEXT NOT NULL,
  withdrawn_at       TEXT
);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id    TEXT PRIMARY KEY,
  user_hash   TEXT,
  type        TEXT,
  ts          INTEGER,
  redelivery  INTEGER NOT NULL DEFAULT 0,
  status      TEXT NOT NULL,
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  ts         TEXT NOT NULL,
  actor      TEXT,
  staff_id   TEXT,
  action     TEXT NOT NULL,
  post_id    TEXT,
  detail     TEXT
);

-- 送信した返信（MockLineClient の送信箱。模擬画面が読む）
CREATE TABLE IF NOT EXISTS outbox (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL,
  via        TEXT NOT NULL,
  message    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 模擬画面の利用者側の発言（模擬LINEプラットフォームの記録。実運用では存在しない）
CREATE TABLE IF NOT EXISTS mock_transcript (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    TEXT NOT NULL,
  kind       TEXT NOT NULL,
  payload    TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- 送信予定（トランザクションの中で記録し、コミット後に送る = outbox パターン）。
-- send_key は重複排除のキー（実LINEの push では X-Line-Retry-Key に使う UUID）。
-- held = 下書きの生成など後続の処理（tasks）の結果を足してから送る。
CREATE TABLE IF NOT EXISTS outbound (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id    TEXT,
  user_id     TEXT NOT NULL,
  reply_token TEXT,
  messages    TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('held','pending','sending','sent','failed')),
  send_key    TEXT NOT NULL UNIQUE,
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  created_at  TEXT NOT NULL,
  sent_at     TEXT
);

-- コミット後に行う外部処理（AI の下書きなど）。結果は別のトランザクションで反映し、held の送信に足す。
CREATE TABLE IF NOT EXISTS tasks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     TEXT NOT NULL,
  outbound_id INTEGER,
  type        TEXT NOT NULL,
  payload     TEXT NOT NULL,
  status      TEXT NOT NULL CHECK (status IN ('pending','done','dropped')),
  created_at  TEXT NOT NULL,
  finished_at TEXT
);

-- 小さな設定値（許可撤回の世代 revocation_epoch、デモ配信中の出力が作られた世代 dist_epoch など）
CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- R4-C: スタッフの相談メモ（個人情報を伏せた短い文と話題だけ。元の文は残さない）
CREATE TABLE IF NOT EXISTS consult_memos (
  id         TEXT PRIMARY KEY,
  staff_id   TEXT NOT NULL,
  input_user TEXT,
  topics     TEXT NOT NULL,
  text       TEXT NOT NULL,
  redactions TEXT,
  created_at TEXT NOT NULL
);

-- R4-C: 外部の公開情報の出典台帳（取得した URL・発行元・取得日時・内容のハッシュ・利用条件の注記）
CREATE TABLE IF NOT EXISTS source_registry (
  url          TEXT PRIMARY KEY,
  publisher    TEXT,
  title        TEXT,
  published    TEXT,
  summary      TEXT,
  fetched_at   TEXT NOT NULL,
  sha256       TEXT NOT NULL,
  license_note TEXT,
  status       TEXT NOT NULL,
  flags        TEXT,
  bytes        INTEGER
);

-- R4-C: 記事の下書きの生成記録（大量生成を防ぐ上限の計算に使う）
CREATE TABLE IF NOT EXISTS generation_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  kind       TEXT NOT NULL,
  post_id    TEXT,
  staff_id   TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS jobs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  type        TEXT NOT NULL,
  post_id     TEXT NOT NULL,
  revision    INTEGER,
  requested_by TEXT,
  status      TEXT NOT NULL,
  log         TEXT,
  created_at  TEXT NOT NULL,
  started_at  TEXT,
  finished_at TEXT
);
`;

/** 監査ログ等に生の userId を残さないためのハッシュ */
export const hashUser = (id) => (id ? 'u_' + createHash('sha256').update(String(id)).digest('hex').slice(0, 12) : null);

/** 模擬の LINE userId（'U' + 32桁の16進） */
export const demoUserId = (key) => 'U' + createHash('md5').update(`trunk-demo-${key}`).digest('hex');

export const DEMO_USERS = [
  { key: 'aoi', staffId: 'aoi', label: '水野 あおい', canPublish: 1, status: 'active' },
  { key: 'rin', staffId: 'rin', label: '高橋 りん', canPublish: 1, status: 'active' },
  { key: 'yuto', staffId: 'yuto', label: '小林 ゆうと', canPublish: 1, status: 'active' },
  { key: 'kanata', staffId: 'kanata', label: '石井 かなた', canPublish: 0, status: 'active' },
  // 失効の例（旧端末・退職などで紐付けを外した利用者）
  { key: 'revoked', staffId: 'kanata', label: '失効した端末', canPublish: 0, status: 'revoked' },
];
export const UNKNOWN_DEMO_USER = demoUserId('unknown');

export const now = () => new Date().toISOString();

/** @param {string} file */
export function openDb(file) {
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrate(db);
  const ins = db.prepare(
    `INSERT OR IGNORE INTO staff_users (line_user_id, staff_id, label, can_publish, status, created_at, revoked_at) VALUES (?,?,?,?,?,?,?)`,
  );
  for (const u of DEMO_USERS) ins.run(demoUserId(u.key), u.staffId, u.label, u.canPublish, u.status, now(), u.status === 'revoked' ? now() : null);
  return db;
}

/** 列の追加（既存の DB を壊さずに更新する） */
function migrate(db) {
  const add = (table, col, def) => {
    const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
  };
  // 認可済みイベントの本文（処理が終わるまでの非公開の永続キュー。処理後は消す）
  add('webhook_events', 'user_id', 'TEXT');
  add('webhook_events', 'payload', 'TEXT');
  // 順不同対策: 最後に処理したイベントの時刻と、いまの質問を出したイベントの時刻
  add('sessions', 'last_ts', 'INTEGER NOT NULL DEFAULT 0');
  add('sessions', 'step_ts', 'INTEGER NOT NULL DEFAULT 0');
  // 処理済みの記録: 入力が当たった下書きと質問の版（{postId, step, seq}）
  add('webhook_events', 'applied_to', 'TEXT');
  // 模擬の送信箱: 重複排除キーと返信トークン（再起動しても「使用済み」を覚えておく）
  add('outbox', 'send_key', 'TEXT');
  add('outbox', 'reply_token', 'TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS outbox_send_key ON outbox(send_key) WHERE send_key IS NOT NULL');
  // 反映ジョブの作り直し回数（許可撤回の世代が変わったときの再ビルド）
  add('jobs', 'requeues', 'INTEGER NOT NULL DEFAULT 0');
  // 写真の原本の識別子（サイトの関連事例で同じ原本を並べないため。photo-source.mjs）
  add('images', 'source', 'TEXT');
}

/** kv の読み書き（数値） */
export const kvGet = (db, k, d = 0) => {
  const r = db.prepare('SELECT v FROM kv WHERE k = ?').get(k);
  return r ? Number(r.v) : d;
};
export const kvSet = (db, k, v) => db.prepare('INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, String(v));

/** 処理の途中での停止（テスト用の故障注入）。これを受けた側は「プロセスが落ちた」ものとして以後なにもしない */
export class SimulatedCrash extends Error {
  constructor(where) {
    super(`simulated crash: ${where}`);
    this.where = where;
  }
}

/** 小さなトランザクション helper（入れ子は SAVEPOINT） */
let sp = 0;
export function tx(db, fn) {
  const name = `sp${++sp}`;
  db.exec(`SAVEPOINT ${name}`);
  try {
    const r = fn();
    db.exec(`RELEASE ${name}`);
    return r;
  } catch (e) {
    db.exec(`ROLLBACK TO ${name}`);
    db.exec(`RELEASE ${name}`);
    throw e;
  }
}

export function audit(db, { actor = null, staffId = null, action, postId = null, detail = null }) {
  db.prepare('INSERT INTO audit (ts, actor, staff_id, action, post_id, detail) VALUES (?,?,?,?,?,?)').run(
    now(), actor ? hashUser(actor) : null, staffId, action, postId, detail == null ? null : JSON.stringify(detail),
  );
}
