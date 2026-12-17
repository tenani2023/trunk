// node --test tests/guard-kill.test.mjs — the broad-kill guard (R4)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../scripts/guard-kill.mjs';

const blocked = [
  'taskkill //F //IM node.exe',
  'taskkill /im node.exe /f',
  'taskkill /F /FI "IMAGENAME eq node.exe"',
  'taskkill /F /T',
  'taskkill /PID $pid /F',
  'Stop-Process -Name node -Force',
  'spps -Name node',
  'kill -Name node',
  'Get-Process node | Stop-Process',
  'Get-Process node | Stop-Process -Force',
  'Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like "*serve*" } | ForEach-Object { Stop-Process -Id $_.ProcessId }',
  'Stop-Process -n node\nWrite-Output "-Id 123"',
  'pkill -f astro',
  '/usr/bin/pkill node',
  'killall node',
  'kill -9 -1',
  'kill 0',
  'kill $(pgrep node)',
  'kill %1',
  'wmic process where name="node.exe" delete',
  'Invoke-CimMethod -InputObject $p -MethodName Terminate',
  '(Get-Process node).Kill()',
  'powershell -NoProfile -Command "Stop-Process -Name node"',
  'pwsh -c "Get-Process node | Stop-Process"',
  "bash -c 'pkill node'",
  'cmd /c "taskkill /IM node.exe /F"',
  'powershell -EncodedCommand AAAA',
  'cd x && taskkill /IM node.exe',
];
const allowed = [
  'taskkill /PID 1234 /T /F',
  'taskkill //PID 1234 //T //F',
  'taskkill /PID 12 /PID 34 /F',
  'Stop-Process -Id 4321 -Force',
  'Stop-Process -Id 1,2,3',
  'kill 1234',
  'kill -9 1234 5678',
  'kill -l',
  'node scripts/proc.mjs stop site',
  'git status',
  'echo "taskkill /IM node.exe is forbidden" > notes.txt',
  'Write-Output "Stop-Process -Name node"',
  'grep -rn "pkill" scripts',
  '# Stop-Process -Name node (comment)\ngit log',
  'pnpm test:e2e',
];

test('blocks broad / name-based / pattern kills', () => {
  for (const c of blocked) assert.ok(inspect(c), `should block: ${c}`);
});
test('allows PID-scoped kills and harmless text', () => {
  for (const c of allowed) assert.equal(inspect(c), null, `should allow: ${c}`);
});
