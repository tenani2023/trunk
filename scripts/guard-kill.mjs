#!/usr/bin/env node
// PreToolUse hook (Bash / PowerShell): block process kills that are not scoped to explicit PIDs.
//
// Why (R4): during R3-F1 a subagent ran `taskkill //F //IM node.exe`, which stopped every Node process on the
// machine (other projects, editors, dev servers). Processes this project starts are recorded by
// `scripts/proc.mjs` and stopped by PID only. Everything else is refused here before it runs.
//
// How: the command is split into simple commands (newlines, ; & && || |), quoted strings and comments are
// set aside so that text which is only printed/searched does not trigger, and each command is checked by its
// verb (including aliases and full paths). Quoted text is still checked when it is handed to another shell
// (powershell -Command "…", bash -c '…', cmd /c, Invoke-Expression, Start-Process …); -EncodedCommand is refused.
//
// Allowed:  taskkill /PID 1234 [/PID 5678] [/T] [/F]      Stop-Process -Id 1234[,5678] [-Force]
//           kill [-9|-TERM|-s TERM] 1234 5678 (positive PIDs only)      node scripts/proc.mjs stop <name>
// Blocked:  taskkill /IM | /FI | without /PID   Stop-Process / spps / kill (PowerShell) by -Name, by pipeline,
//           by variable ($_ …)   pkill / killall (any path)   kill -1 / kill 0 / kill %job / kill $(…)
//           wmic process … delete|terminate|call   Invoke-CimMethod … Terminate   (Get-Process …).Kill()
// Exit 2 + stderr = block (Claude Code shows the message to the model).
import { readFileSync } from 'node:fs';

/** Split a command line into simple commands; return [{ text (quotes blanked), quoted: [strings] }] */
export function split(cmd) {
  const out = [];
  let cur = '', quoted = [], q = null, buf = '', i = 0;
  const flush = () => { if (cur.trim() || quoted.length) out.push({ text: cur, quoted }); cur = ''; quoted = []; };
  while (i < cmd.length) {
    const c = cmd[i];
    if (q) {
      if (c === q && cmd[i - 1] !== '\\' && cmd[i - 1] !== '`') { quoted.push(buf); cur += ' "" '; q = null; buf = ''; }
      else buf += c;
      i++; continue;
    }
    if (c === '"' || c === "'") { q = c; buf = ''; i++; continue; }
    if (c === '#' && (i === 0 || /\s/.test(cmd[i - 1]))) { while (i < cmd.length && cmd[i] !== '\n') i++; continue; }
    if (c === '\n' || c === ';' || c === '|' || c === '&') { flush(); i++; continue; }
    // PowerShell script blocks run their contents: treat { } as boundaries too
    if (c === '{' || c === '}') { flush(); i++; continue; }
    cur += c; i++;
  }
  if (q) quoted.push(buf);
  flush();
  return out;
}

const NUM_LIST = /^\d+(?:\s*,\s*\d+)*$/;
const verbOf = (t) => (t.trim().split(/\s+/)[0] ?? '').replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();

/** @returns {string|null} reason when the simple command kills processes without explicit PIDs */
export function check(text) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const words = t.split(' ');
  const verb = verbOf(t);
  const rest = words.slice(1);
  if (verb === 'taskkill') {
    if (/(^|\s)[/-]{1,2}(im|fi)\b/i.test(t)) return 'taskkill /IM or /FI (kills by image name or filter)';
    const pids = [...t.matchAll(/[/-]{1,2}pid\s+(\S+)/gi)].map((m) => m[1]);
    if (!pids.length || pids.some((p) => !/^\d+$/.test(p))) return 'taskkill without explicit numeric /PID';
    return null;
  }
  if (['stop-process', 'spps'].includes(verb) || (verb === 'kill' && /(^|\s)-(name|id|inputobject|processname)\b/i.test(t))) {
    if (/(^|\s)-(name|processname|inputobject)\b/i.test(t)) return 'Stop-Process by name or input object';
    const m = t.match(/(?:^|\s)-id\s+([^-][^\s]*(?:\s*,\s*\S+)*)/i);
    if (!m || !NUM_LIST.test(m[1].trim())) return 'Stop-Process without explicit numeric -Id';
    return null;
  }
  if (verb === 'pkill' || verb === 'killall') return 'pkill / killall';
  if (verb === 'kill') {
    if (rest.length && /^-[lL]$/.test(rest[0])) return null; // `kill -l` lists signals
    // one leading signal option (-9, -TERM, -SIGTERM, -s TERM); everything after it must be a PID > 1
    let k = 0;
    if (rest[k] === '-s' || rest[k] === '-n') k += 2;
    else if (rest[k] && /^-(\d+|[A-Z]+|SIG[A-Z]+)$/.test(rest[k])) k += 1;
    const args = rest.slice(k);
    if (!args.length) return null;
    if (args.some((a) => !/^\d+$/.test(a) || Number(a) <= 1)) return 'kill with something other than explicit PIDs (> 1)';
    return null;
  }
  if (verb === 'wmic' && /\bprocess\b/i.test(t) && /\b(delete|terminate|call)\b/i.test(t)) return 'wmic process delete/terminate';
  if (/invoke-cimmethod/i.test(t) && /terminate/i.test(t)) return 'Invoke-CimMethod Terminate';
  if (/\)\s*\.\s*kill\s*\(/i.test(t) || /\.kill\s*\(\s*\)/i.test(t)) return '.Kill() on a process object';
  if (/-encodedcommand\b|\s-enc\s/i.test(t)) return 'PowerShell -EncodedCommand (cannot be inspected)';
  return null;
}

const SHELLS = /(^|[\s(])(powershell|pwsh|cmd|bash|sh|zsh|wsl|invoke-expression|iex|start-process|saps)(\.exe)?\b|-command\b|\/c\b|-c\b/i;

export function inspect(cmd, depth = 0) {
  for (const seg of split(cmd)) {
    const why = check(seg.text);
    if (why) return why;
    // quoted text handed to another shell is a command too
    if (depth < 3 && seg.quoted.length && SHELLS.test(seg.text)) {
      for (const qq of seg.quoted) { const w = inspect(qq, depth + 1); if (w) return w; }
    }
  }
  return null;
}

// ---- hook entry
if (process.argv[1] && /guard-kill\.mjs$/.test(process.argv[1])) {
  let input = '';
  try { input = readFileSync(0, 'utf8'); } catch { process.exit(0); }
  let cmd = '';
  try { cmd = String(JSON.parse(input)?.tool_input?.command ?? ''); } catch { process.exit(0); }
  const why = cmd ? inspect(cmd) : null;
  if (why) {
    process.stderr.write(
      `Blocked by scripts/guard-kill.mjs: ${why}.\n` +
      'Never stop processes by name/image/pattern on this machine (other projects and tools run Node too).\n' +
      'Stop only processes this project started, by PID: `node scripts/proc.mjs list` / `node scripts/proc.mjs stop <name>`,\n' +
      'or `taskkill /PID <pid> /T /F` for a PID you started yourself and verified. If a port is busy, use another free port.\n',
    );
    process.exit(2);
  }
  process.exit(0);
}
