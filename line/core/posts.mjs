/**
 * 投稿（事例・コラム）の保存。投稿IDと slug は作成時に固定し、内容の版（revision）と
 * 楽観ロック用の version を分けて持つ。状態は 下書き → 確認待ち → 掲載待ち → 反映確認済み | 失敗 → 取り下げ。
 */
import { randomBytes } from 'node:crypto';
import { now, audit, tx } from '../db.mjs';

export const STATUS = {
  draft: '下書き',
  review: '確認待ち',
  queued: '掲載待ち',
  live: '反映確認済み',
  failed: '失敗',
  withdrawn: '取り下げ',
};

export class ConflictError extends Error {
  constructor() {
    super('version conflict');
  }
}

const parse = (row) => row && {
  ...row,
  data: JSON.parse(row.data ?? '{}'),
  draft: row.draft ? JSON.parse(row.draft) : null,
  resume: row.resume ? JSON.parse(row.resume) : null,
};

export class Posts {
  /** @param {import('node:sqlite').DatabaseSync} db */
  constructor(db) {
    this.db = db;
  }

  /**
   * @param {{ kind: 'case'|'column', staff: {userId: string, staffId: string}, slug?: string, data?: object }} o
   */
  create({ kind, staff, slug, data = {} }) {
    const id = 'P' + randomBytes(5).toString('hex');
    const s = slug ?? `${kind === 'case' ? 'line' : 'line-q'}-${id.slice(1, 9)}`;
    const t = now();
    this.db.prepare(
      `INSERT INTO posts (id, kind, slug, status, revision, version, staff_id, input_staff_id, input_user_id, data, created_at, updated_at)
       VALUES (?,?,?,?,0,1,?,?,?,?,?,?)`,
    ).run(id, kind, s, 'draft', staff.staffId, staff.staffId, staff.userId, JSON.stringify(data), t, t);
    audit(this.db, { actor: staff.userId, staffId: staff.staffId, action: 'post.create', postId: id, detail: { kind } });
    return this.get(id);
  }

  get(id) {
    return parse(this.db.prepare('SELECT * FROM posts WHERE id = ?').get(id));
  }
  bySlug(slug) {
    return parse(this.db.prepare('SELECT * FROM posts WHERE slug = ?').get(slug));
  }

  /**
   * 楽観ロックつき更新。読み込んだときの version と違えば ConflictError。
   * @param {any} post  get() の戻り値（version を含む）
   * @param {Record<string, any>} patch  data/draft/resume は JSON 化する
   */
  update(post, patch) {
    const cols = [];
    const vals = [];
    for (const [k, v] of Object.entries(patch)) {
      cols.push(`${k} = ?`);
      vals.push(['data', 'draft', 'resume'].includes(k) ? (v == null ? null : JSON.stringify(v)) : v);
    }
    cols.push('version = version + 1', 'updated_at = ?');
    vals.push(now());
    const r = this.db.prepare(`UPDATE posts SET ${cols.join(', ')} WHERE id = ? AND version = ?`).run(...vals, post.id, post.version);
    if (r.changes !== 1) throw new ConflictError();
    const fresh = this.get(post.id);
    Object.assign(post, fresh);
    return fresh;
  }

  /** 確認画面に出す新しい版を作る（draft の控えを残す） */
  newRevision(post, draft, by) {
    const revision = post.revision + 1;
    // 版の控えと投稿の更新は1つのトランザクションで。楽観ロックの衝突なら控えも残さない
    tx(this.db, () => {
      this.db.prepare('INSERT INTO post_revisions (post_id, revision, draft, data, created_at, created_by) VALUES (?,?,?,?,?,?)').run(
        post.id, revision, JSON.stringify(draft), JSON.stringify(post.data), now(), by,
      );
      // 新しい版は必ず「確認待ち」。公開中の版（live_revision）はそのまま残る
      this.update(post, { draft, revision, status: 'review' });
    });
    return post;
  }

  snapshot(postId, revision) {
    const r = this.db.prepare('SELECT * FROM post_revisions WHERE post_id = ? AND revision = ?').get(postId, revision);
    return r && { revision: r.revision, draft: JSON.parse(r.draft), data: JSON.parse(r.data) };
  }

  /** @param {string} staffId @param {string[]} statuses */
  list({ staffId = null, statuses, kind = null, limit = 10 }) {
    const where = [`status IN (${statuses.map(() => '?').join(',')})`];
    const args = [...statuses];
    if (staffId) { where.push('(staff_id = ? OR input_staff_id = ?)'); args.push(staffId, staffId); }
    if (kind) { where.push('kind = ?'); args.push(kind); }
    return this.db.prepare(`SELECT * FROM posts WHERE ${where.join(' AND ')} ORDER BY updated_at DESC LIMIT ${Number(limit)}`).all(...args).map(parse);
  }

  /** 公開中（live_revision があり取り下げでない）の投稿 */
  live() {
    return this.db.prepare(`SELECT * FROM posts WHERE live_revision IS NOT NULL AND status != 'withdrawn'`).all().map(parse);
  }

  images(postId, role = null) {
    const rows = role
      ? this.db.prepare(`SELECT * FROM images WHERE post_id = ? AND role = ? AND status = 'active' ORDER BY ord`).all(postId, role)
      : this.db.prepare(`SELECT * FROM images WHERE post_id = ? AND status = 'active' ORDER BY role, ord`).all(postId);
    return rows;
  }

  /** 写真を受け付けてよい許可があるか（記録あり・未確認でない・未成年なら保護者確認済み・撤回なし） */
  consentOk(postId) {
    const c = this.consent(postId);
    return !!c && c.scope !== 'unconfirmed' && (!c.minor || c.guardian === 'confirmed') && !c.withdrawn_at;
  }

  consent(postId) {
    return this.db.prepare('SELECT * FROM consents WHERE post_id = ? ORDER BY confirmed_at DESC LIMIT 1').get(postId);
  }
}
