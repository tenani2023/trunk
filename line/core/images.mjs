/**
 * 画像の受付と派生画像。
 *  - 種類はファイル先頭のバイト列で判定（jpeg/png/webp のみ）。拡張子や申告は信用しない
 *  - サイズ上限、sharp による実デコード、極端な寸法の拒否
 *  - 原本は .private/uploads に保管（外へ出さない・AI にも送らない）
 *  - 公開用は再エンコードで EXIF・GPS・ICC などのメタデータをすべて落とした派生画像（.private/derived）
 *  - 「顔を隠す」は担当が選んだ範囲（プリセット）をぼかし・モザイク・切り取りした派生画像を作り、確認後に使う
 */
import { createHash, randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PROJECT_ROOT } from '../config.mjs';
import { photoSource } from './photo-source.mjs';

const require = createRequire(path.join(PROJECT_ROOT, 'package.json'));
/** @type {import('sharp')} */
export const sharp = require('sharp');

export class ImageError extends Error {}

/** 1辺と総画素数の上限。展開すると巨大になる画像（いわゆる解凍爆弾）を、全体をデコードする前に断る */
export const MAX_SIDE = 12000;
export const MAX_PIXELS = 40_000_000;
/** すべての sharp 呼び出しに付ける（メタデータを偽った画像でも、この画素数を超えたらデコードしない） */
const LIMIT = { limitInputPixels: MAX_PIXELS, failOn: /** @type {const} */ ('error') };

/** @param {Buffer} buf @returns {'jpeg'|'png'|'webp'|null} */
export function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** 顔を隠す方法（担当が選ぶ）。範囲は写真に対する割合 */
export const HIDE_PRESETS = {
  'blur-upper': { label: '目元から上をぼかす', region: { left: 0, top: 0, width: 1, height: 0.48 }, effect: 'blur' },
  'mosaic-face': { label: '顔の範囲をモザイク', region: { left: 0.22, top: 0.06, width: 0.56, height: 0.46 }, effect: 'mosaic' },
  'crop-lower': { label: '首から下だけにする', region: { left: 0, top: 0.42, width: 1, height: 0.58 }, effect: 'crop' },
};

/** sharp の例外を、スタッフに伝える理由に変える（画素数の上限は「大きすぎます」） */
const decodeError = (e) =>
  new ImageError(/pixel limit/i.test(String(e?.message)) ? '写真が大きすぎます。' : '写真が壊れているようです。撮り直してもう一度送ってください。');

export class ImageStore {
  /** @param {import('../config.mjs').LineConfig} config */
  constructor(config) {
    this.config = config;
  }

  /**
   * 受け付けて原本と公開用（メタデータ除去）を保存する。
   * @param {Buffer} buf
   * @param {string} postId
   * @param {{ id?: string }} [o]  id を渡すと、その画像IDで保存する（イベントIDから決めた ID。やり直しても同じファイルになる）
   */
  async accept(buf, postId, o = {}) {
    if (!buf?.length) throw new ImageError('画像を読み込めませんでした。');
    if (buf.length > this.config.maxImageBytes) throw new ImageError(`画像が大きすぎます（${Math.round(this.config.maxImageBytes / 1024 / 1024)}MBまで）。`);
    const format = sniff(buf);
    if (!format) throw new ImageError('JPEG・PNG・WebP の写真だけ受け付けます。');
    // 1) ヘッダーだけ読んで寸法を確かめる（ここでは画素を展開しない）
    let meta;
    try {
      meta = await sharp(buf, LIMIT).metadata();
    } catch (e) {
      throw decodeError(e);
    }
    if (meta.format !== format) throw new ImageError('写真の形式を確認できませんでした。');
    const { width = 0, height = 0 } = meta;
    if (width < 200 || height < 200) throw new ImageError('写真が小さすぎます（200px以上）。');
    if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) throw new ImageError('写真が大きすぎます。');
    // 2) 寸法が範囲内のときだけ、実際に全体をデコードして壊れていないか確かめる
    try {
      await sharp(buf, LIMIT).raw().toBuffer({ resolveWithObject: true });
    } catch (e) {
      throw decodeError(e);
    }

    const id = o.id && /^I[0-9a-f]{12}$/.test(o.id) ? o.id : 'I' + randomBytes(6).toString('hex');
    const upDir = path.join(this.config.uploadsDir, postId);
    const dvDir = path.join(this.config.derivedDir, postId);
    mkdirSync(upDir, { recursive: true });
    mkdirSync(dvDir, { recursive: true });
    const original = path.join(upDir, `${id}.${format === 'jpeg' ? 'jpg' : format}`);
    await writeFile(original, buf, { mode: 0o600 });
    const clean = path.join(dvDir, `${id}.jpg`);
    // rotate() で向きを反映してから再エンコード。withMetadata を付けないので EXIF/GPS/ICC 等はすべて落ちる
    const out = await sharp(buf, LIMIT).rotate().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true }).toFile(clean);
    return {
      id, format, original, clean, width: out.width, height: out.height,
      sha256: createHash('sha256').update(buf).digest('hex'),
      source: photoSource(buf),
    };
  }

  /**
   * 顔を隠した派生画像を作る（公開用 clean から）。
   * 毎回新しいファイル名で書き出し、上書きしない（承認・版に固定したファイルが後から変わらないように）。
   * @param {string} cleanPath @param {keyof typeof HIDE_PRESETS} preset
   * @returns {Promise<{path: string, sha256: string}>}
   */
  async hide(cleanPath, preset) {
    const p = HIDE_PRESETS[preset];
    if (!p) throw new ImageError('隠し方を選び直してください。');
    const src = sharp(cleanPath, LIMIT);
    const { width = 0, height = 0 } = await src.metadata();
    const r = {
      left: Math.round(p.region.left * width), top: Math.round(p.region.top * height),
      width: Math.max(1, Math.round(p.region.width * width)), height: Math.max(1, Math.round(p.region.height * height)),
    };
    const out = cleanPath.replace(/\.jpg$/, `.hidden-${preset}-${randomBytes(4).toString('hex')}.jpg`);
    if (p.effect === 'crop') {
      await sharp(cleanPath, LIMIT).extract(r).jpeg({ quality: 86, mozjpeg: true }).toFile(out);
    } else {
      const part = sharp(cleanPath, LIMIT).extract(r);
      const patch = p.effect === 'blur'
        ? await part.blur(Math.max(24, Math.round(width / 25))).toBuffer()
        : await sharp(await part.resize(Math.max(4, Math.round(r.width / 28)), null, { kernel: 'nearest' }).toBuffer(), LIMIT)
          .resize(r.width, r.height, { kernel: 'nearest', fit: 'fill' }).toBuffer();
      await sharp(cleanPath, LIMIT).composite([{ input: patch, left: r.left, top: r.top }]).jpeg({ quality: 86, mozjpeg: true }).toFile(out);
    }
    const data = readFileSync(out);
    return { path: out, sha256: createHash('sha256').update(data).digest('hex') };
  }

  /**
   * 切り取りの確認用（サイトの 4:5 の枠に object-position で収めたときと同じ範囲）。
   * @param {string} file @param {string} focus  "50% 20%" の形
   * @returns {Promise<Buffer>}
   */
  async cropPreview(file, focus) {
    const [fx, fy] = String(focus).split(/\s+/).map((v) => Math.min(100, Math.max(0, parseFloat(v))) / 100);
    const { width = 0, height = 0 } = await sharp(file, LIMIT).metadata();
    const ratio = 4 / 5;
    let r;
    if (width / height > ratio) {
      const w = Math.round(height * ratio);
      r = { left: Math.round((width - w) * fx), top: 0, width: w, height };
    } else {
      const h = Math.round(width / ratio);
      r = { left: 0, top: Math.round((height - h) * fy), width, height: h };
    }
    return sharp(file, LIMIT).extract(r).resize({ width: 640 }).jpeg({ quality: 82 }).toBuffer();
  }

  /** 許諾撤回: 原本・派生画像を消す（同意記録は撤回日時つきで残す） @param {string} postId */
  purge(postId) {
    rmSync(path.join(this.config.uploadsDir, postId), { recursive: true, force: true });
    rmSync(path.join(this.config.derivedDir, postId), { recursive: true, force: true });
  }
}
