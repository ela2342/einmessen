#!/usr/bin/env node
// einmessen test runner. No npm, no dependencies.
//   nix shell nixpkgs#nodejs --command node tests/run.js [static|unit|sim|py|all ...]
// Tiers (docs/test-plan.md §1): static = node --check + Python syntax, unit = tests/unit, sim = tests/sim
// (node:test), py = tests/py (unittest, native numpy via `nix develop ~/hacks/rew-api`).
// Python: set EINMESSEN_PYTHON to a python3 with numpy/scipy to skip `nix develop` (faster).
// Exit code 0 only if every selected tier passed.
import { spawnSync } from 'node:child_process';
import { readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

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
      if (run('nix', ['shell', '--impure', '--expr', expr, '--command', 'python3', '-I', '-B', rel(f)], { env }) !== 0) worst = 1;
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
      'import gc; gc.collect()',
      'for u in unraisable: print("UNRAISABLE", u)',
      'sys.exit(0 if r.wasSuccessful() and not unraisable else 1)',
    ].join('\n');
    console.log(`python test dirs: ${dirs.join(', ')}`);
    const [cmd, ...pre] = python();
    return run(cmd, [...pre, '-I', '-B', '-W', 'error::ResourceWarning', '-c', boot, ...files.map(rel)]);
  },
};

// Hangs become failures with a file name (team-lead 2026-12-23):
//   per test  --test-timeout (a test that never settles fails with its name; the longest QE test, the 10-min soak, takes ~25 s);
//   per tier  a watchdog on the whole node --test run; on expiry every file is re-run alone with its own limit and the
//             culprit (e.g. an open handle that keeps the file's process alive after its tests passed) is named as TIMEOUT.
const TEST_TIMEOUT_MS = 120_000, TIER_TIMEOUT_MS = 15 * 60_000, FILE_TIMEOUT_MS = 5 * 60_000;
function nodeTests(dir) {
  const files = walk(join(ROOT, 'tests', dir), (n) => n.endsWith('.test.js'));
  if (!files.length) { console.log(`EMPTY: no tests in tests/${dir}`); return EMPTY; }
  const args = (fs) => ['--test', '--test-reporter=spec', `--test-timeout=${TEST_TIMEOUT_MS}`, ...fs.map(rel)];
  const r = spawnSync(process.execPath, args(files), { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'], timeout: TIER_TIMEOUT_MS, killSignal: 'SIGKILL' });
  if (r.error && r.error.code !== 'ETIMEDOUT') { console.error(`cannot run node: ${r.error.message}`); return 127; }
  if (!(r.error && r.error.code === 'ETIMEDOUT')) return r.status ?? 1;
  console.error(`\nTIMEOUT: tier ${dir} did not finish within ${TIER_TIMEOUT_MS / 60000} min; re-running each file alone (limit ${FILE_TIMEOUT_MS / 60000} min) to find it`);
  let bad = 0;
  for (const f of files) {
    const q = spawnSync(process.execPath, args([f]), { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], timeout: FILE_TIMEOUT_MS, killSignal: 'SIGKILL', encoding: 'utf8' });
    if (q.error && q.error.code === 'ETIMEDOUT') { console.error(`TIMEOUT ${rel(f)} (no exit within ${FILE_TIMEOUT_MS / 60000} min: hanging test or open handle)`); bad++; }
    else if (q.status !== 0) { console.error(`FAIL ${rel(f)}`); bad++; }
  }
  void bad; return 1;   // the tier timed out: always a failure, even if every file passes alone (flaky interaction)
}

let sel = process.argv.slice(2);
if (!sel.length || sel.includes('all')) sel = TIERS;
const unknown = sel.filter((t) => !TIERS.includes(t) && !EXTRA_TIERS.includes(t));
if (unknown.length) { console.error(`unknown tier(s): ${unknown.join(', ')}; use ${[...TIERS, ...EXTRA_TIERS].join('|')}|all`); process.exit(2); }

const results = [];
for (const t of sel) {
  console.log(`\n=== tier ${t} ===`);
  const t0 = Date.now(), status = tiers[t]();
  results.push({ t, status, s: ((Date.now() - t0) / 1000).toFixed(1) });
}
console.log('\n=== summary ===');
for (const r of results) console.log(`${r.status === 0 ? 'PASS ' : r.status === EMPTY ? 'EMPTY' : 'FAIL '} ${r.t.padEnd(7)} ${r.s} s`);
console.log(`node ${process.version}`);
process.exit(results.every((r) => r.status === 0) ? 0 : 1);
