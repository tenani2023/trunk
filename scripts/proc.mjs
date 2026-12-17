#!/usr/bin/env node
// Owned-process manager for this project (R4).
//
// Every long-running process this project starts for development or review (static servers, the mock LINE
// server, preview) is started through here. Its PID, start time, command line and port are recorded in
// .private/run/<name>.json. `stop` only ever stops a PID from that record, and only after checking that the
// live process with that PID is still the one we started (same command line marker). Nothing is stopped by
// name, image or pattern, and a busy port is never "freed" by killing its owner: we take another free port.
//
//   node scripts/proc.mjs start <name> [--port N] -- <command> [args...]
//        <command> may contain {PORT}; it is replaced by the chosen free port (N if free, else the next free one).
//   node scripts/proc.mjs stop <name>        stop the recorded process tree (PID-scoped)
//   node scripts/proc.mjs stop-all           stop every process recorded by this project
//   node scripts/proc.mjs list               show records and whether each PID is alive and still ours
//   node scripts/proc.mjs port [N]           print a free port (N if free)
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, openSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUN = path.join(ROOT, '.private', 'run');
const MARK = 'TRUNK_PROC_NAME';

export function freePort(preferred = 0) {
  const tryPort = (p) => new Promise((res) => {
    const s = net.createServer();
    s.once('error', () => res(null));
    s.listen(p, '127.0.0.1', () => { const got = s.address().port; s.close(() => res(got)); });
  });
  return (async () => {
    if (preferred) for (let p = preferred; p < preferred + 50; p++) { const got = await tryPort(p); if (got) return got; }
    return tryPort(0);
  })();
}

const recPath = (name) => path.join(RUN, `${name.replace(/[^\w.-]/g, '_')}.json`);
const readRec = (name) => (existsSync(recPath(name)) ? JSON.parse(readFileSync(recPath(name), 'utf8')) : null);

/** The live command line of a PID (Windows: CIM; elsewhere: /proc or ps). null if the PID is gone. */
function liveCommandLine(pid) {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(pid)}").CommandLine`], { encoding: 'utf8' }).trim();
      return out || null;
    }
    if (existsSync(`/proc/${pid}/cmdline`)) return readFileSync(`/proc/${pid}/cmdline`, 'utf8').replace(/\0/g, ' ').trim();
    return execFileSync('ps', ['-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).trim() || null;
  } catch { return null; }
}

/** Is the recorded PID alive and still the process we started? */
export function ownership(rec) {
  if (!rec?.pid) return { alive: false, ours: false };
  const cl = liveCommandLine(rec.pid);
  if (!cl) return { alive: false, ours: false };
  // the recorded marker (script path / first args) must appear in the live command line
  return { alive: true, ours: rec.match.every((m) => cl.includes(m)), commandLine: cl };
}

export async function start(name, argv, { port: preferred = 0, cwd = ROOT, env = {} } = {}) {
  mkdirSync(RUN, { recursive: true });
  const old = readRec(name);
  if (old && ownership(old).ours) return { ...old, reused: true };
  const port = argv.some((a) => a.includes('{PORT}')) ? await freePort(preferred) : null;
  const args = argv.map((a) => a.replaceAll('{PORT}', String(port)));
  const log = path.join(RUN, `${name}.log`);
  const fd = openSync(log, 'a');
  const child = spawn(args[0], args.slice(1), { cwd, env: { ...process.env, ...env, [MARK]: name, ...(port ? { PORT: String(port) } : {}) }, detached: true, stdio: ['ignore', fd, fd], windowsHide: true });
  child.unref();
  // markers that identify OUR process in its command line: the script/entry arguments
  const match = args.slice(1).filter((a) => /[\\/]|\.m?js$|^[\w-]+$/.test(a)).slice(0, 3).map((a) => path.basename(a));
  const rec = { name, pid: child.pid, port, args, cwd, match, log, startedAt: new Date().toISOString() };
  writeFileSync(recPath(name), JSON.stringify(rec, null, 2));
  return rec;
}

export function stop(name) {
  const rec = readRec(name);
  if (!rec) return { name, stopped: false, reason: 'no record' };
  const own = ownership(rec);
  if (!own.alive) { rmSync(recPath(name), { force: true }); return { name, stopped: false, reason: 'not running (record removed)' }; }
  if (!own.ours) return { name, stopped: false, reason: `PID ${rec.pid} is now a different process — left untouched: ${own.commandLine}` };
  if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(rec.pid), '/T', '/F'], { stdio: 'ignore' });
  else process.kill(-rec.pid, 'SIGTERM');
  rmSync(recPath(name), { force: true });
  return { name, stopped: true, pid: rec.pid };
}

export function list() {
  if (!existsSync(RUN)) return [];
  return readdirSync(RUN).filter((f) => f.endsWith('.json')).map((f) => {
    const rec = JSON.parse(readFileSync(path.join(RUN, f), 'utf8'));
    const own = ownership(rec);
    return { name: rec.name, pid: rec.pid, port: rec.port, alive: own.alive, ours: own.ours, startedAt: rec.startedAt };
  });
}

// ---- CLI
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, name, ...rest] = process.argv.slice(2);
  const out = (o) => console.log(JSON.stringify(o, null, 2));
  if (cmd === 'start') {
    const dd = rest.indexOf('--');
    const opts = rest.slice(0, dd < 0 ? 0 : dd);
    const argv = dd < 0 ? rest : rest.slice(dd + 1);
    const pi = opts.indexOf('--port');
    out(await start(name, argv, { port: pi >= 0 ? Number(opts[pi + 1]) : 0 }));
  } else if (cmd === 'stop') out(stop(name));
  else if (cmd === 'stop-all') out(list().map((r) => stop(r.name)));
  else if (cmd === 'list') out(list());
  else if (cmd === 'port') console.log(await freePort(Number(name ?? 0)));
  else { console.error('usage: proc.mjs start <name> [--port N] -- <cmd...> | stop <name> | stop-all | list | port [N]'); process.exit(1); }
}
