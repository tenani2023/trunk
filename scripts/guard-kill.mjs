#!/usr/bin/env node
// PreToolUse hook (Bash / PowerShell): block process kills that are not scoped to a known PID.
//
// Why (R4): during R3-F1 a subagent ran `taskkill //F //IM node.exe`, which stopped every Node
// process on the machine (other projects, editors' language servers, dev servers). Processes this
// project starts are recorded by `scripts/proc.mjs` and stopped by PID only. Name / image / pattern
// kills are refused here before they run.
//
// Allowed:  taskkill /PID 1234 [/T] [/F]   Stop-Process -Id 1234   kill 1234   node scripts/proc.mjs stop <name>
// Blocked:  taskkill /IM …   Stop-Process -Name …   … | Stop-Process   pkill …   killall …
//           wmic process … delete|terminate   kill %… / kill $(pgrep …)   Invoke-CimMethod … Terminate
// Exit 2 + stderr = block (Claude Code shows the message to the model).
import { readFileSync } from 'node:fs';

let input = '';
try { input = readFileSync(0, 'utf8'); } catch { process.exit(0); }
let cmd = '';
try { cmd = String(JSON.parse(input)?.tool_input?.command ?? ''); } catch { process.exit(0); }
if (!cmd) process.exit(0);

const c = cmd.replace(/\s+/g, ' ');
const rules = [
  [/\btaskkill(?:\.exe)?\b(?![^;&|\n]*\/\/?pid\b)[^;&|\n]*/i, 'taskkill without /PID (image-name or filter kill)'],
  [/\btaskkill(?:\.exe)?\b[^;&|\n]*\/\/?(?:im|fi)\b/i, 'taskkill /IM or /FI (kills by image name or filter)'],
  [/\bStop-Process\b(?![^;|\n]*-Id\s+\d)[^;|\n]*/i, 'Stop-Process without -Id <number>'],
  [/\|\s*(?:Stop-Process|spps|kill)\b/i, 'piping a process list into Stop-Process/kill'],
  [/\bStop-Process\b[^;|\n]*-Name\b/i, 'Stop-Process -Name'],
  [/(?:^|[\s;&|(])(?:pkill|killall)\b/i, 'pkill / killall'],
  [/\bwmic\b[^;&|\n]*\bprocess\b[^;&|\n]*\b(?:delete|terminate|call)\b/i, 'wmic process delete/terminate'],
  [/\bInvoke-CimMethod\b[^;|\n]*Terminate/i, 'Invoke-CimMethod Terminate'],
  [/(?:^|[\s;&|(])kill\s+(?:-\w+\s+)*(?:%|\$\(|`)/i, 'kill with a job spec or command substitution'],
];
for (const [re, why] of rules) {
  if (re.test(c)) {
    process.stderr.write(
      `Blocked by scripts/guard-kill.mjs: ${why}.\n` +
      'Never stop processes by name/image/pattern on this machine (other projects and tools run Node too).\n' +
      'Stop only processes this project started, by PID: `node scripts/proc.mjs list` / `node scripts/proc.mjs stop <name>`,\n' +
      'or `taskkill /PID <pid> /T /F` for a PID you started yourself and verified. If a port is busy, use another free port.\n',
    );
    process.exit(2);
  }
}
process.exit(0);
