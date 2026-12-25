#!/usr/bin/env node
// einmessen test runner. No npm, no dependencies.
//   nix shell nixpkgs#nodejs --command node tests/run.js [static|unit|sim|py|all ...]
// Tiers (docs/test-plan.md §1): static = node --check + Python syntax, unit = tests/unit, sim = tests/sim
// (node:test), py = tests/py (unittest, native numpy via `nix develop ~/hacks/rew-api`).
// Python: set EINMESSEN_PYTHON to a python3 with numpy/scipy to skip `nix develop` (faster).
// Exit code 0 only if every selected tier passed.
import { spawnSync, spawn } from 'node:child_process';
import { readdirSync, statSync, existsSync, readFileSync, unlinkSync, mkdirSync, appendFileSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir, tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SKIP_DIRS = new Set(['node_modules', '.git', '__pycache__', '.claude']);
const SKIP_PATHS = new Set(['tests/fixtures/rew', 'tests/reports']);   // generated data
const TIERS = ['static', 'unit', 'sim', 'py'];
const EXTRA_TIERS = ['e2e'];   // not part of `all`: needs the nix Playwright browsers and the :8766 test server
const EMPTY = 3;   // a tier without tests is never green (orchestrator, 2026-12-22)

function walk(dir, pred, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(name) && !SKIP_PATHS.has(rel(p))) walk(p, pred, out); }
    else if (pred(name)) out.push(p);
  }
  return out;
}
const rel = (p) => relative(ROOT, p);

function python() {
  if (process.env.EINMESSEN_PYTHON) return [process.env.EINMESSEN_PYTHON];
  return ['nix', 'develop', join(homedir(), 'hacks/rew-api'), '--command', 'python3'];
}

function run(cmd, args, opts = {}) {
  // stdin ignored: `nix develop` swallows stdin otherwise
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], ...opts });
  if (r.error) { console.error(`cannot run ${cmd}: ${r.error.message}`); return 127; }
  return r.status ?? 1;
}

const tiers = {
  static() {
    const js = ['src', 'tests', 'spike'].flatMap((d) => walk(join(ROOT, d), (n) => /\.(m?js)$/.test(n)));
    if (existsSync(join(ROOT, 'sw.js'))) js.push(join(ROOT, 'sw.js'));
    let bad = 0;
    for (const f of js) {
      const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' });
      if (r.status !== 0) { bad++; console.error(`FAIL node --check ${rel(f)}\n${r.stderr}`); }
    }
    console.log(`node --check: ${js.length - bad}/${js.length} files ok`);
    const py = ['src', 'tests'].flatMap((d) => walk(join(ROOT, d), (n) => n.endsWith('.py')));
    let pyStatus = 0;
    if (py.length) {
      // compile() instead of py_compile: same syntax check, no __pycache__ written
      const [cmd, ...pre] = python();
      pyStatus = run(cmd, [...pre, '-I', '-B', '-c',
        [
          'import sys, ast',
          'bad = 0',
          'for p in sys.argv[1:]:',
          '    s = open(p, encoding="utf-8").read()',
          '    try:',
          '        compile(s, p, "exec")',
          '        # design code also runs in Pyodide 0.27 = CPython 3.12: reject newer-only syntax',
          '        if p.startswith("src/design/"): ast.parse(s, p, feature_version=(3, 12))',
          '    except SyntaxError as e:',
          '        bad += 1; print("FAIL", p, e)',
          'print(f"python syntax: {len(sys.argv)-1-bad}/{len(sys.argv)-1} files ok (src/design/ checked against 3.12)")',
          'sys.exit(1 if bad else 0)',
        ].join('\n'),
        ...py.map(rel)]);
    } else console.log('python syntax: no files');
    return bad === 0 && pyStatus === 0 ? 0 : 1;
  },
  e2e() {
    // Replayable E2E in simulated mode (tests/e2e/*.py): Python Playwright + Chromium from nixpkgs, no npm, offline once cached.
    const files = walk(join(ROOT, 'tests/e2e'), (n) => n.endsWith('.py'));
    if (!files.length) { console.log('EMPTY: no tests in tests/e2e'); return EMPTY; }
    const up = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', 'http://127.0.0.1:8766/index.html'], { encoding: 'utf8' });
    if (up.stdout !== '200') { console.error('e2e: start the test server first: python3 -I tests/serve.py  (http://127.0.0.1:8766, no-store)'); return 1; }
    const b = spawnSync('nix', ['build', '--no-link', '--print-out-paths', 'nixpkgs#playwright-driver.browsers'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
    if (b.status !== 0) return 1;
    const env = { ...process.env, PLAYWRIGHT_BROWSERS_PATH: b.stdout.trim() };
    const expr = 'let p = (builtins.getFlake "nixpkgs").legacyPackages.${builtins.currentSystem}; in p.python3.withPackages (ps: [ps.playwright])';
    let worst = 0;
    for (const f of files) {
      console.log(`--- ${rel(f)}`);
      const q = spawnSync('nix', ['shell', '--impure', '--expr', expr, '--command', 'python3', '-I', '-B', rel(f)],
        { cwd: ROOT, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
      process.stdout.write(q.stdout || ''); process.stderr.write(q.stderr || '');
      const fails = (q.stdout || '').split('\n').filter((l) => l.startsWith('FAIL  ')).map((l) => `${rel(f)}  ${l.slice(6, 220)}`);
      for (const n of fails) FAILURES.push({ tier: 'e2e', name: n });
      if (q.status !== 0) {
        worst = 1;
        if (!fails.length) { const last = (q.stderr || q.stdout || '').trim().split('\n').filter(Boolean).pop() || `exit ${q.status}`; FAILURES.push({ tier: 'e2e', name: `${rel(f)}  crashed: ${last.slice(0, 200)}` }); }
      }
    }
    return worst;
  },
  unit: () => nodeTests('unit'),
  sim: () => nodeTests('sim'),
  py() {
    const files = walk(join(ROOT, 'tests/py'), (n) => /^test_.*\.py$/.test(n));
    if (!files.length) { console.log('EMPTY: no python tests'); return EMPTY; }
    // Each directory under tests/py (tests/py, tests/py/unit [worker-design], tests/py/validation [QE]) is discovered
    // as its own top level, so no __init__.py is needed; tests/py is on sys.path for `import helpers`.
    // Test module names must be unique across directories (checked).
    const dirs = [...new Set(files.map((f) => rel(dirname(f))))];
    const boot = [
      'import sys, os, unittest, collections',
      "sys.path.insert(0, 'tests/py')",
      // warnings raised in finalizers (e.g. an unclosed file) are only printed as "Exception ignored": count them as failures
      'unraisable = []',
      'sys.unraisablehook = lambda u: unraisable.append(f"{u.exc_type.__name__}: {u.exc_value} ({u.object!r})")',
      'names = collections.Counter(os.path.basename(f) for f in sys.argv[1:])',
      'dup = [n for n, c in names.items() if c > 1]',
      "if dup: print('duplicate python test module names:', dup); sys.exit(2)",
      'suite = unittest.TestSuite()',
      "for d in sorted({os.path.dirname(f) for f in sys.argv[1:]}):",
      "    suite.addTests(unittest.defaultTestLoader.discover(d, pattern='test_*.py', top_level_dir=d))",
      'r = unittest.TextTestRunner(verbosity=2).run(suite)',
      "print(f'python: {r.testsRun} run, {len(r.failures)} failures, {len(r.errors)} errors, {len(r.skipped)} skipped')",
      'for t, why in r.skipped: print(f"SKIP {t.id()}: {why}")',
      'for t, tb in r.failures + r.errors: print(f"PYFAIL {t.id()} :: {tb.strip().splitlines()[-1][:160]}")',
      'import gc; gc.collect()',
      'for u in unraisable: print("UNRAISABLE", u)',
      'sys.exit(0 if r.wasSuccessful() and not unraisable else 1)',
    ].join('\n');
    console.log(`python test dirs: ${dirs.join(', ')}`);
    const [cmd, ...pre] = python();
    const q = spawnSync(cmd, [...pre, '-I', '-B', '-W', 'error::ResourceWarning', '-c', boot, ...files.map(rel)],
      { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
    if (q.error) { console.error(`cannot run ${cmd}: ${q.error.message}`); return 127; }
    process.stdout.write(q.stdout || ''); process.stderr.write(q.stderr || '');
    for (const l of `${q.stdout}\n${q.stderr}`.split('\n')) {
      if (l.startsWith('PYFAIL ')) FAILURES.push({ tier: 'py', name: l.slice(7) });
      if (l.startsWith('UNRAISABLE ')) FAILURES.push({ tier: 'py', name: l });
    }
    return q.status ?? 1;
  },
};

// Hangs become failures with a file name (team-lead 2026-12-23):
//   per test  --test-timeout (a test that never settles fails with its name; the longest QE test, the 10-min soak, takes ~25 s);
//   per tier  a watchdog on the whole node --test run; on expiry every file is re-run alone with its own limit and the
//             culprit (e.g. an open handle that keeps the file's process alive after its tests passed) is named as TIMEOUT.
const TEST_TIMEOUT_MS = 120_000, TIER_TIMEOUT_MS = 15 * 60_000, FILE_TIMEOUT_MS = 5 * 60_000;

// worker-engine 2026-12-24: spawnSync's timeout SIGKILL hits only the direct child, so `node --test`'s per-file processes
// lived on as orphans (ppid 1). Run test processes in their OWN process group (detached) and kill the whole group — on a
// timeout, and after every exit too (a leftover grandchild never survives the tier). Ctrl-C on the runner kills them as well.
const GROUPS = new Set();
const killGroup = (pid) => { try { process.kill(-pid, 'SIGKILL'); } catch { /* group already gone */ } };
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { for (const pid of GROUPS) killGroup(pid); process.exit(130); });
function runGroup(cmd, args, { timeoutMs, capture = false } = {}) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd: ROOT, detached: true, stdio: capture ? ['ignore', 'pipe', 'pipe'] : ['ignore', 'inherit', 'inherit'] });
    GROUPS.add(child.pid);
    let out = '', err = '', timedOut = false;
    if (capture) { child.stdout.on('data', (d) => { out += d; }); child.stderr.on('data', (d) => { err += d; }); }
    const timer = setTimeout(() => { timedOut = true; killGroup(child.pid); }, timeoutMs);
    child.on('error', (e) => { clearTimeout(timer); GROUPS.delete(child.pid); resolve({ status: 127, error: e, timedOut, stdout: out, stderr: err }); });
    child.on('exit', (code) => { clearTimeout(timer); killGroup(child.pid); GROUPS.delete(child.pid); resolve({ status: code ?? 1, timedOut, stdout: out, stderr: err }); });
  });
}

const TEST_CONCURRENCY = Math.max(1, Number.parseInt(process.env.EINMESSEN_TEST_CONCURRENCY ?? '', 10) || 4);

async function nodeTests(dir) {
  const files = walk(join(ROOT, 'tests', dir), (n) => n.endsWith('.test.js'));
  if (!files.length) { console.log(`EMPTY: no tests in tests/${dir}`); return EMPTY; }
  const tap = join(tmpdir(), `einmessen-${dir}-${process.pid}.tap`);
  const args = (fs, withTap = true) => ['--test', '--test-reporter=spec', '--test-reporter-destination=stdout',
    ...(withTap ? ['--test-reporter=tap', `--test-reporter-destination=${tap}`] : []), `--test-timeout=${TEST_TIMEOUT_MS}`,
    // a failing test that leaves an adapter/timer open must not keep the process alive until the 15-min tier watchdog
    // (whose SIGKILL then orphans child node processes): exit as soon as all tests have finished (worker-engine 2026-12-24)
    // load (team-lead 2026-12-25): node --test runs one file per core by default (17 here) — cap it at 4, override for a quiet machine
    `--test-concurrency=${TEST_CONCURRENCY}`, '--test-force-exit', ...fs.map(rel)];
  const r = await runGroup(process.execPath, args(files), { timeoutMs: TIER_TIMEOUT_MS });
  if (r.error) { console.error(`cannot run node: ${r.error.message}`); return 127; }
  if (!r.timedOut) { collectTapFailures(dir, tap); return r.status ?? 1; }
  console.error(`\nTIMEOUT: tier ${dir} did not finish within ${TIER_TIMEOUT_MS / 60000} min; re-running each file alone (limit ${FILE_TIMEOUT_MS / 60000} min) to find it`);
  let bad = 0;
  for (const f of files) {
    const q = await runGroup(process.execPath, args([f], false), { timeoutMs: FILE_TIMEOUT_MS, capture: true });
    if (q.timedOut) { const m = `TIMEOUT ${rel(f)} (no exit within ${FILE_TIMEOUT_MS / 60000} min: hanging test or open handle)`; console.error(m); FAILURES.push({ tier: dir, name: m }); bad++; }
    else if (q.status !== 0) { console.error(`FAIL ${rel(f)}`); FAILURES.push({ tier: dir, name: `FAIL ${rel(f)} (alone)` }); bad++; }
  }
  void bad; return 1;   // the tier timed out: always a failure, even if every file passes alone (flaky interaction)
}


// Failing test names for the summary and tests/reports/flakes.log (team-lead 2026-12-23: make intermittent failures traceable).
const FAILURES = [], TODOS = [];
function collectTapFailures(tier, file) {
  let txt = '';
  try { txt = readFileSync(file, 'utf8'); unlinkSync(file); } catch { return; }
  const lines = txt.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(not )?ok \d+ - .*# TODO\b/.test(lines[i])) { TODOS.push({ tier, name: lines[i].replace(/^\s*(not )?ok \d+ - /, '') }); continue; }   // todo ≠ failure
    const m = /^\s*not ok \d+ - (.*)$/.exec(lines[i]);
    if (!m || /# SKIP\b/.test(m[1])) continue;
    let loc = '', why = '';
    for (let j = i + 1; j < Math.min(lines.length, i + 40) && !/^\s*(not )?ok \d+ /.test(lines[j]); j++) {
      const l = /location: '([^']+)'/.exec(lines[j]); if (l && !loc) loc = l[1].replace(ROOT + '/', '').replace(/:\d+$/, '');
      const e = /^\s*error: '?(.*?)'?$/.exec(lines[j]); if (e && !why && e[1] !== '|-') why = e[1].slice(0, 160);
      if (!why && /^\s*error: \|-$/.test(lines[j]) && lines[j + 1]) why = lines[j + 1].trim().slice(0, 160);
    }
    if (/^tests\/.*\.test\.js$/.test(m[1]) && !loc) continue;      // the per-file summary line duplicates its subtests
    FAILURES.push({ tier, name: `${loc || '?'}  ${m[1]}${why ? `  — ${why}` : ''}` });
  }
}
function logFlakes() {
  if (!FAILURES.length) return;
  const dir = join(ROOT, 'tests', 'reports');
  try { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, 'flakes.log'),
    FAILURES.map((f) => `${new Date().toISOString()}\t${f.tier}\t${f.name}`).join('\n') + '\n'); } catch (e) { console.error(`flakes.log: ${e.message}`); }
}

let sel = process.argv.slice(2);
if (!sel.length || sel.includes('all')) sel = [...TIERS, ...sel.filter((t) => EXTRA_TIERS.includes(t))];   // `all e2e` = all + e2e
const unknown = sel.filter((t) => !TIERS.includes(t) && !EXTRA_TIERS.includes(t));
if (unknown.length) { console.error(`unknown tier(s): ${unknown.join(', ')}; use ${[...TIERS, ...EXTRA_TIERS].join('|')}|all`); process.exit(2); }

const results = [];
for (const t of sel) {
  console.log(`\n=== tier ${t} ===`);
  const t0 = Date.now(), status = await tiers[t]();
  results.push({ t, status, s: ((Date.now() - t0) / 1000).toFixed(1) });
}
console.log('\n=== summary ===');
for (const r of results) console.log(`${r.status === 0 ? 'PASS ' : r.status === EMPTY ? 'EMPTY' : 'FAIL '} ${r.t.padEnd(7)} ${r.s} s`);
if (TODOS.length) {
  console.log(`\ntodo: ${TODOS.length}`);
  for (const t of TODOS) console.log(`  [${t.tier}] ${t.name}`);
}
if (FAILURES.length) {
  console.log('\nfailing tests:');
  for (const f of FAILURES) console.log(`  [${f.tier}] ${f.name}`);
  logFlakes();
  console.log('(appended to tests/reports/flakes.log)');
}
console.log(`node ${process.version}`);
process.exit(results.every((r) => r.status === 0) ? 0 : 1);
