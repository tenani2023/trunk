/**
 * 作業環境の安全（R4 最優先）: 試験が起動した子プロセス・サーバーを、停止のときに PID／ハンドルで確実に止める。
 *  - 反映（astro build）の子プロセスは Publisher が記録し、停止（stop）でその PID だけを止める（名前・パターンでは止めない）
 *  - 中断したジョブは失敗にせず待機中に戻す（次の起動でやり直す）
 *  - この試験が別に起動した無関係の子プロセスは、停止の巻き添えにならない（自分の finally でハンドルから止める）
 *  - 停止は待ち時間に上限がある（ハングしない）
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { harness } from './helpers.mjs';
import { caseToPreview } from './flows.mjs';
import { killChildTree } from '../core/publish.mjs';

const alive = (pid) => {
  try {
    process.kill(pid, 0); // シグナル0 = 存在の確認だけ（止めない）
    return true;
  } catch (e) {
    return e.code === 'EPERM';
  }
};
const waitFor = async (fn, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return fn();
};

test('停止すると、反映の子プロセス（このアプリが起動したもの）だけを PID で止め、ジョブは待機中に戻る。無関係のプロセスは残る', { timeout: 120_000 }, async () => {
  const h = await harness({ keep: true });
  // 無関係の子プロセス（この試験が自分で起動し、自分で止める）
  const bystander = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', windowsHide: true });
  const pids = [];
  let stopped = false;
  try {
    // ビルドの代わりに、終わらない Node のコマンドを走らせる
    h.app.publisher.hooks.buildArgs = () => ['-e', 'setInterval(() => {}, 1000)'];
    h.app.publisher.hooks.onSpawn = (pid) => pids.push(pid);
    await caseToPreview(h, 'aoi', { treat: ['カット'], style: 'ボブ' });
    await h.tap('aoi', '掲載する');
    assert.ok(await waitFor(() => pids.length === 1), 'ビルドの子プロセスが起動した');
    assert.equal(alive(pids[0]), true);
    assert.deepEqual(h.app.publisher.childPids(), pids, '起動した子を記録している');

    const t0 = Date.now();
    await h.stop();
    stopped = true;
    assert.ok(Date.now() - t0 < 30_000, '停止は待ち時間の上限内に終わる');
    assert.ok(await waitFor(() => !alive(pids[0])), 'ビルドの子プロセスは止まった');
    assert.equal(alive(bystander.pid), true, '無関係のプロセスは止めない');
    const db = new DatabaseSync(path.join(h.dataDir, 'line.sqlite'));
    const job = db.prepare(`SELECT status, log FROM jobs ORDER BY id DESC LIMIT 1`).get();
    db.close();
    assert.equal(job.status, 'queued', '中断したジョブは次の起動でやり直す');
    assert.match(job.log, /停止のため中断/);
  } finally {
    if (!stopped) await h.stop().catch(() => {});
    killChildTree(bystander); // 自分が起動したものを、ハンドル（PID）で止める
    await waitFor(() => !alive(bystander.pid), 5000);
    rmSync(h.dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  assert.equal(alive(bystander.pid), false);
});

test('killChildTree: 終わった子・PID の無いものには何もしない', () => {
  assert.doesNotThrow(() => killChildTree(/** @type {any} */ ({ pid: undefined, exitCode: null, signalCode: null })));
  assert.doesNotThrow(() => killChildTree(/** @type {any} */ ({ pid: 1, exitCode: 0, signalCode: null })));
});
