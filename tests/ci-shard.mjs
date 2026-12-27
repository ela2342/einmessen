#!/usr/bin/env node
// BUG-142 (CI run 52053073766, unit shard 4: silent for 28 min until the 30-min job timeout, two orphan node processes left;
// the per-test timeout never fired): one CI shard, run FILE BY FILE, so a file that never finishes fails fast WITH ITS NAME
// and a JS stack instead of a silent job.
//
//   node tests/ci-shard.mjs --shard=4/4 [--concurrency=2] [--file-timeout-s=600] [--test-timeout-ms=300000] 'tests/unit/**/*.test.js'
//
// The shard is node --test --test-shard's: the matching files sorted, index % total === shard − 1. Each file runs as its own
// `node --test --test-isolation=none --test-force-exit --test-timeout=<ms> --test-reporter=spec <file>` (the flags CI used
// for the whole shard; isolation none: the file runs IN that one process, so the report shows its own stack), `concurrency`
// at a time; its output is printed in one block when it ends, with a ▶ start and a ■ end line (time,
// exit). A file past --file-timeout-s: a diagnostic report is requested (SIGUSR2 → the JS stacks of the stuck process,
// printed into the log), then the file's process group is killed; it counts as failed with "timed out". Exit 1 on any failure.
import { spawn } from 'node:child_process';
import { globSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export function parseArgs(argv) {
  const o = { shard: null, concurrency: 2, fileTimeoutS: 600, testTimeoutMs: 300000, patterns: [] };
  for (const a of argv) {
    const m = /^--([a-z-]+)=(.*)$/.exec(a);
    if (!m) { o.patterns.push(a); continue; }
    if (m[1] === 'shard') { const [i, n] = m[2].split('/').map(Number); if (!(n >= 1 && i >= 1 && i <= n)) throw new Error(`bad --shard ${m[2]}`); o.shard = { index: i, total: n }; }
    else if (m[1] === 'concurrency') o.concurrency = Math.max(1, Number(m[2]));
    else if (m[1] === 'file-timeout-s') o.fileTimeoutS = Number(m[2]);
    else if (m[1] === 'test-timeout-ms') o.testTimeoutMs = Number(m[2]);
    else throw new Error(`unknown option --${m[1]}`);
  }
  if (!o.patterns.length) throw new Error('no file pattern');
  if (!(o.fileTimeoutS > 0)) throw new Error('--file-timeout-s must be > 0');
  return o;
}

/** The files of one shard, as node --test --test-shard picks them (sorted, index % total === index − 1). */
export function shardFiles(patterns, shard, cwd = process.cwd()) {
  const files = [...new Set(patterns.flatMap((p) => globSync(p, { cwd })))].sort();
  return shard ? files.filter((_, i) => i % shard.total === shard.index - 1) : files;
}

/**
 * A busy (spinning) process's JS stack via the inspector: SIGUSR1 starts it from its own thread even while JS runs (the
 * diagnostic report on SIGUSR2 runs on the event loop: an idle hang only), Debugger.pause interrupts the running code and
 * the paused event carries its call frames. → text, or '' (no inspector URL / nothing to pause within the bound).
 */
async function busyStack(pid, urlOf, ms = 3000) {
  try { process.kill(pid, 'SIGUSR1'); } catch { return ''; }
  const until = Date.now() + ms;
  let url = null; while (!(url = urlOf()) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
  if (!url || typeof WebSocket !== 'function') return '';
  return await new Promise((resolve) => {
    const ws = new WebSocket(url), done = (t) => { clearTimeout(tm); try { ws.close(); } catch { /* closed */ } resolve(t); };
    const tm = setTimeout(() => done(''), Math.max(500, until - Date.now()));
    ws.onopen = () => { ws.send(JSON.stringify({ id: 1, method: 'Debugger.enable' })); ws.send(JSON.stringify({ id: 2, method: 'Debugger.pause' })); };
    const urls = new Map();                                            // scriptId → url (Debugger.enable announces every script)
    ws.onmessage = (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.method === 'Debugger.scriptParsed') { urls.set(m.params.scriptId, m.params.url); return; }
      if (m.method !== 'Debugger.paused') return;
      done((m.params.callFrames ?? []).slice(0, 25).map((f) => `    at ${f.functionName || '(anonymous)'} (${f.url || urls.get(f.location.scriptId) || '?'}:${f.location.lineNumber + 1}:${f.location.columnNumber + 1})\n`).join(''));
    };
    ws.onerror = () => done('');
  });
}

/** Run one file; → { file, ms, code, signal, timedOut, output, stuck }. */
export function runFile(file, { cwd = process.cwd(), fileTimeoutS, testTimeoutMs, node = process.execPath, reportDir, onStart = () => {} }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    // --inspect-port=0: if a timeout starts the inspector (SIGUSR1), it takes a free port (two stuck files never collide)
    const args = [`--report-on-signal`, `--report-signal=SIGUSR2`, `--report-directory=${reportDir}`, '--inspect-port=127.0.0.1:0',
      '--test', '--test-isolation=none', '--test-force-exit', `--test-timeout=${testTimeoutMs}`, '--test-reporter=spec', file];
    // detached: the file's own process group, so a timeout kills it and everything it spawned (no orphans)
    const p = spawn(node, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    onStart(p.pid);
    const chunks = [];
    let stderr = '';
    p.stdout.on('data', (d) => chunks.push(d)); p.stderr.on('data', (d) => { chunks.push(d); stderr += d; });
    let timedOut = false, killTimer = null, stuck = '';
    const timer = setTimeout(async () => {
      timedOut = true;
      try { process.kill(-p.pid, 'SIGUSR2'); } catch { /* gone */ }        // idle: the processes write their reports
      stuck = await busyStack(p.pid, () => (/Debugger listening on (ws:\/\/\S+)/.exec(stderr) || [])[1]);   // busy: the inspector
      killTimer = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, 1500);
    }, fileTimeoutS * 1000);
    p.on('close', (code, signal) => {
      clearTimeout(timer); clearTimeout(killTimer);
      const output = Buffer.concat(chunks).toString('utf8').replace(/^(Debugger listening on|For help, see:|Debugger attached|Writing Node\.js report|Node\.js report completed).*\n/gm, '');
      resolve({ file, ms: Date.now() - t0, code, signal, timedOut, output, stuck });
    });
  });
}

/** The JS stacks from the diagnostic reports in dir (one per stuck process), as text. */
export function reportStacks(dir) {
  let out = '';
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    try {
      const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      out += `  process ${r.header?.processId} (${(r.header?.commandLine ?? []).slice(-1)[0] ?? '?'}):\n`;
      const msg = (r.javascriptStack?.message ?? '').trim(); if (msg) out += `    ${msg}\n`;
      for (const s of r.javascriptStack?.stack ?? []) out += `    ${s.trim()}\n`;
      const handles = (r.libuv ?? []).filter((h) => h.is_active && h.type !== 'signal').map((h) => h.type);
      if (handles.length) out += `    active handles: ${[...new Set(handles)].map((t) => `${t}×${handles.filter((x) => x === t).length}`).join(', ')}\n`;
    } catch (e) { out += `  (report ${f} unreadable: ${e.message})\n`; }
  }
  return out || '  (no diagnostic report was written)\n';
}

export async function main(argv, { log = (s) => process.stdout.write(s), cwd = process.cwd() } = {}) {
  const o = parseArgs(argv), files = shardFiles(o.patterns, o.shard, cwd);
  log(`ci-shard: ${files.length} files${o.shard ? ` (shard ${o.shard.index}/${o.shard.total})` : ''}, ${o.concurrency} at a time, ${o.fileTimeoutS} s per file, ${o.testTimeoutMs / 1000} s per test\n`);
  const queue = [...files], results = [], t0 = Date.now();
  const worker = async () => {
    while (queue.length) {
      const file = queue.shift(), reportDir = mkdtempSync(join(tmpdir(), 'ci-shard-'));
      const r = await runFile(file, { cwd, fileTimeoutS: o.fileTimeoutS, testTimeoutMs: o.testTimeoutMs, reportDir,
        onStart: (pid) => log(`▶ ${file} (t+${((Date.now() - t0) / 1000).toFixed(0)} s, pid ${pid})\n`) });
      const ok = r.code === 0 && !r.timedOut;
      log(r.output.endsWith('\n') || !r.output ? r.output : r.output + '\n');
      if (r.timedOut) log(`✖ TIMED OUT: ${file} did not finish within ${o.fileTimeoutS} s (BUG-142). At the timeout:\n` +
        (r.stuck ? `  running JS (the inspector's pause):\n${r.stuck}` : '  no JS was running (idle: waiting on a promise, a timer or I/O)\n') + reportStacks(reportDir));
      log(`■ ${file}: ${ok ? 'ok' : r.timedOut ? 'TIMED OUT' : `FAILED (exit ${r.code}${r.signal ? `, ${r.signal}` : ''})`} in ${(r.ms / 1000).toFixed(1)} s\n`);
      rmSync(reportDir, { recursive: true, force: true });
      results.push({ ...r, ok });
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency, files.length) }, worker));
  const bad = results.filter((r) => !r.ok);
  log(`ci-shard: ${results.length - bad.length}/${results.length} files ok in ${((Date.now() - t0) / 1000).toFixed(0)} s` +
      `${bad.length ? `; FAILED: ${bad.map((r) => `${r.file}${r.timedOut ? ' (timed out)' : ''}`).join(', ')}` : ''}\n`);
  return bad.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
