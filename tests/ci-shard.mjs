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
// BUG-142, second sighting (CI 52156964241: all 14 tests passed in ≈ 2 s, then the process didn't exit for 600 s, and
// neither the inspector nor the report answered): at a timeout the Linux thread states are recorded first (/proc, before
// any signal), and the verdict says which case it is: the tests finished but the process didn't exit, or it never reached
// its test summary. A timeout always stays a failure (no auto-pass, no retry: the owner's call).
import { spawn } from 'node:child_process';
import { globSync, readFileSync, readdirSync, readlinkSync, mkdtempSync, rmSync } from 'node:fs';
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

// x86_64 syscall numbers that a blocked thread is typically in (names only; the raw number is printed as well)
const SYSCALLS_X64 = { 0: 'read', 1: 'write', 3: 'close', 7: 'poll', 20: 'writev', 23: 'select', 35: 'nanosleep', 60: 'exit', 61: 'wait4',
  202: 'futex', 230: 'clock_nanosleep', 231: 'exit_group', 232: 'epoll_wait', 247: 'waitid', 270: 'pselect6', 271: 'ppoll', 281: 'epoll_pwait', 441: 'epoll_pwait2' };
const STATES = { R: 'running', S: 'sleeping', D: 'uninterruptible', T: 'stopped', t: 'traced', Z: 'zombie', X: 'dead', I: 'idle' };

/**
 * BUG-142: the Linux thread states of a stuck process and its descendants, from /proc (proc: a fake tree in tests). Per
 * thread: name, state, wchan, the syscall it is in (number, name on x86_64, first argument) and the kernel stack if readable
 * (often root-only); per process: where fd 1 and 2 point. → text, or '' when there is no /proc/<pid> (not Linux, or gone).
 */
export function threadStates(pid, { proc = '/proc', arch = process.arch, depth = 3 } = {}) {
  const rd = (f) => { try { return readFileSync(f, 'utf8').trim(); } catch { return null; } };
  const link = (f) => { try { return readlinkSync(f); } catch { return '?'; } };
  const one = (p, level) => {
    const base = join(proc, String(p), 'task');
    let tids; try { tids = readdirSync(base).sort((a, b) => a - b); } catch { return ''; }
    const pad = '  '.repeat(level);
    let out = `${pad}    process ${p} (${rd(join(proc, String(p), 'cmdline'))?.replace(/\0/g, ' ').trim().slice(0, 120) || '?'}): fd 1 → ${link(join(proc, String(p), 'fd', '1'))}, fd 2 → ${link(join(proc, String(p), 'fd', '2'))}\n`;
    const kids = [];
    for (const tid of tids) {
      const d = join(base, tid), stat = rd(join(d, 'stat'));
      const st = stat ? stat.slice(stat.lastIndexOf(')') + 2).split(' ')[0] : '?';
      const wchan = rd(join(d, 'wchan')), sys = rd(join(d, 'syscall')), stack = rd(join(d, 'stack'));
      let sc = 'unreadable';
      if (sys === 'running') sc = 'running (user space)';
      else if (sys) { const [n, a1] = sys.split(' '); sc = n === '-1' ? 'none (blocked outside a syscall)' : `${n}${arch === 'x64' && SYSCALLS_X64[n] ? ` ${SYSCALLS_X64[n]}` : ''}(${a1 ?? ''}, …)`; }
      out += `${pad}      thread ${tid} (${rd(join(d, 'comm')) ?? '?'}): ${st}${STATES[st] ? ` ${STATES[st]}` : ''}, wchan ${wchan && wchan !== '0' ? wchan : '-'}, syscall ${sc}\n`;
      if (stack) out += stack.split('\n').slice(0, 12).map((l) => `${pad}        ${l}\n`).join('');
      for (const k of (rd(join(d, 'children')) ?? '').split(/\s+/).filter(Boolean)) kids.push(k);
    }
    if (level < depth) for (const k of kids) out += one(k, level + 1);
    return out;
  };
  return one(pid, 0);
}

/** The node test runner's summary at the end of a file's output (spec reporter) → { tests, pass, fail, cancelled } or null. */
export function testSummary(output) {
  const n = (k) => { const m = new RegExp(`^ℹ ${k} (\\d+)$`, 'm').exec(output); return m ? Number(m[1]) : null; };
  if (n('tests') === null || !/^ℹ duration_ms [\d.]+$/m.test(output)) return null;
  return { tests: n('tests'), pass: n('pass'), fail: n('fail'), cancelled: n('cancelled') };
}

/** Run one file; → { file, ms, code, signal, timedOut, output, stuck }. */
export function runFile(file, { cwd = process.cwd(), fileTimeoutS, testTimeoutMs, node = process.execPath, reportDir, onStart = () => {}, proc = '/proc' }) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    // --inspect-port=0: if a timeout starts the inspector (SIGUSR1), it takes a free port (two stuck files never collide)
    const args = [`--report-on-signal`, `--report-signal=SIGUSR2`, `--report-directory=${reportDir}`, '--inspect-port=127.0.0.1:0',
      '--test', '--test-isolation=none', '--test-force-exit', `--test-timeout=${testTimeoutMs}`, '--test-reporter=spec', file];
    // detached: the file's own process group, so a timeout kills it and everything it spawned (no orphans)
    // NODE_TEST_CONTEXT unset: run under a test runner itself (ci-shard's own tests), the child would report in the runner's
    // binary protocol instead of the spec text (and its summary) that CI shows
    const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
    const p = spawn(node, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    onStart(p.pid);
    const chunks = [];
    let stderr = '';
    p.stdout.on('data', (d) => chunks.push(d)); p.stderr.on('data', (d) => { chunks.push(d); stderr += d; });
    let timedOut = false, killTimer = null, stuck = '', threads = '';
    const timer = setTimeout(async () => {
      timedOut = true;
      threads = threadStates(p.pid, { proc });                           // first, before any signal changes them
      try { process.kill(-p.pid, 'SIGUSR2'); } catch { /* gone */ }        // idle: the processes write their reports
      stuck = await busyStack(p.pid, () => (/Debugger listening on (ws:\/\/\S+)/.exec(stderr) || [])[1]);   // busy: the inspector
      killTimer = setTimeout(() => { try { process.kill(-p.pid, 'SIGKILL'); } catch { /* gone */ } }, 1500);
    }, fileTimeoutS * 1000);
    p.on('close', (code, signal) => {
      clearTimeout(timer); clearTimeout(killTimer);
      const output = Buffer.concat(chunks).toString('utf8').replace(/^(Debugger listening on|For help, see:|Debugger attached|Writing Node\.js report|Node\.js report completed).*\n/gm, '');
      resolve({ file, pid: p.pid, ms: Date.now() - t0, code, signal, timedOut, output, stuck, threads, summary: testSummary(output) });
    });
  });
}

/**
 * The JS stacks from the diagnostic reports in dir (SIGUSR2 goes to the whole process group: one report per Node process that
 * still ran its event loop) → { text, pids } (pids: the processes that wrote one; AD: only the file's OWN report says its
 * event loop was idle, a child's report says nothing about it).
 */
export function reportStacks(dir) {
  let out = '';
  const pids = new Set();
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    try {
      const r = JSON.parse(readFileSync(join(dir, f), 'utf8'));
      if (Number.isInteger(r.header?.processId)) pids.add(r.header.processId);
      out += `  process ${r.header?.processId} (${(r.header?.commandLine ?? []).slice(-1)[0] ?? '?'}):\n`;
      const msg = (r.javascriptStack?.message ?? '').trim(); if (msg) out += `    ${msg}\n`;
      for (const s of r.javascriptStack?.stack ?? []) out += `    ${s.trim()}\n`;
      const handles = (r.libuv ?? []).filter((h) => h.is_active && h.type !== 'signal').map((h) => h.type);
      if (handles.length) out += `    active handles: ${[...new Set(handles)].map((t) => `${t}×${handles.filter((x) => x === t).length}`).join(', ')}\n`;
    } catch (e) { out += `  (report ${f} unreadable: ${e.message})\n`; }
  }
  return { text: out, pids };
}

/** The timeout's verdict and what answered (BUG-142): which case it is, then the evidence. */
export function timeoutText(r, fileTimeoutS, reports = { text: '', pids: new Set() }) {
  const s = r.summary;
  let t = s
    ? `✖ TIMED OUT: ${r.file}: its tests finished (tests ${s.tests}, pass ${s.pass}, fail ${s.fail}${s.cancelled ? `, cancelled ${s.cancelled}` : ''}), but the process did not exit within ${fileTimeoutS} s (BUG-142). At the timeout:\n`
    : `✖ TIMED OUT: ${r.file} did not finish within ${fileTimeoutS} s, before its test summary: a test, a hook or the file's own code was still running (BUG-142). At the timeout:\n`;
  if (r.stuck) t += `  running JS (the inspector's pause):\n${r.stuck}`;
  else if (reports.pids.has(r.pid)) t += `  no JS was running, and its event loop wrote its diagnostic report (idle: waiting on a promise, a timer or I/O):\n`;
  else t += `  neither the inspector's pause nor its own diagnostic report answered: the main thread of process ${r.pid} was blocked outside JS (a native or system call; see the thread states)${reports.pids.size ? '; the reports below are from its child processes' : ''}\n`;
  t += reports.text;
  t += r.threads ? `  thread states (/proc, taken before any signal):\n${r.threads}` : '  thread states: not available (no /proc for the process on this system)\n';
  return t;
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
      if (r.timedOut) log(timeoutText(r, o.fileTimeoutS, reportStacks(reportDir)));
      log(`■ ${file}: ${ok ? 'ok' : r.timedOut ? (r.summary ? 'TIMED OUT (tests finished, the process did not exit)' : 'TIMED OUT') : `FAILED (exit ${r.code}${r.signal ? `, ${r.signal}` : ''})`} in ${(r.ms / 1000).toFixed(1)} s\n`);
      rmSync(reportDir, { recursive: true, force: true });
      results.push({ ...r, ok });
    }
  };
  await Promise.all(Array.from({ length: Math.min(o.concurrency, files.length) }, worker));
  const bad = results.filter((r) => !r.ok);
  log(`ci-shard: ${results.length - bad.length}/${results.length} files ok in ${((Date.now() - t0) / 1000).toFixed(0)} s` +
      `${bad.length ? `; FAILED: ${bad.map((r) => `${r.file}${r.timedOut ? (r.summary ? ' (timed out after its tests finished)' : ' (timed out)') : ''}`).join(', ')}` : ''}\n`);
  return bad.length ? 1 : 0;
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2)).then((c) => process.exit(c), (e) => { console.error(e); process.exit(2); });
