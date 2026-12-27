// BUG-142 (CI unit shard 4 silent for 28 min until the job timeout; the per-test timeout never fired): tests/ci-shard.mjs runs
// a shard file by file with a per-file bound. Pinned: it picks exactly node --test-shard's files; a file that never finishes
// — a synchronous loop (no timeout can fire inside it) or a promise that never settles — fails within its bound WITH ITS
// NAME and where it was stuck, its process group is gone afterwards (no orphans), and a failing file still fails the shard.
// The fixtures are written to a temp dir (never under tests/, so no glob of the real suite finds them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, shardFiles, parseArgs, threadStates, testSummary } from '../ci-shard.mjs';

const FIX = {
  'a-ok.test.js': "import test from 'node:test'; test('ok', () => {});\n",
  'b-spin.test.js': "import test from 'node:test';\ntest('spins', () => {\n  for (;;) {}\n});\n",
  'c-pending.test.js': "import test from 'node:test'; setInterval(() => {}, 1000); await new Promise(() => {});\n",
  'd-fail.test.js': "import test from 'node:test'; import assert from 'node:assert'; test('fails', () => { assert.equal(1, 2); });\n",
};
const fixtures = () => {
  const d = mkdtempSync(join(tmpdir(), 'ci-shard-test-')); mkdirSync(join(d, 't'));
  for (const [f, s] of Object.entries(FIX)) writeFileSync(join(d, 't', f), s);
  return d;
};
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('BUG-142 ci-shard: the shard is node --test-shard\'s (sorted, index % total); the four shards of tests/unit are disjoint and complete', () => {
  const all = shardFiles(['tests/unit/**/*.test.js'], null);
  const parts = [1, 2, 3, 4].map((index) => shardFiles(['tests/unit/**/*.test.js'], { index, total: 4 }));
  assert.deepEqual(parts.flat().sort(), all);
  assert.equal(new Set(parts.flat()).size, all.length);
  parts.forEach((p, i) => assert.deepEqual(p, all.filter((_, k) => k % 4 === i)));
  assert.deepEqual(parseArgs(['--shard=2/4', '--file-timeout-s=600', 'x']).shard, { index: 2, total: 4 });
  assert.throws(() => parseArgs(['--shard=5/4', 'x']), /bad --shard/);
  assert.throws(() => parseArgs(['--nope=1', 'x']), /unknown option/);
});

test('BUG-142 ci-shard: a spinning file and a never-settling file time out with their names and where they were stuck; no process survives; a failure still fails', { timeout: 60000 }, async () => {
  const d = fixtures();
  try {
    let out = '';
    const pids = [];
    const code = await main(['--concurrency=2', '--file-timeout-s=3', '--test-timeout-ms=1500', 't/*.test.js'], { cwd: d, log: (s) => { out += s; for (const m of s.matchAll(/^▶ .*pid (\d+)\)$/gm)) pids.push(+m[1]); } });
    assert.equal(code, 1, 'the shard fails');
    assert.match(out, /■ t\/a-ok\.test\.js: ok/);
    assert.match(out, /✖ TIMED OUT: t\/b-spin\.test\.js did not finish within 3 s/);
    assert.match(out, /running JS \(the inspector's pause\):\n {4}at \(anonymous\) \(file:\/\/\S*b-spin\.test\.js:3:/, 'the spinning line is named');
    assert.match(out, /✖ TIMED OUT: t\/c-pending\.test\.js did not finish within 3 s, before its test summary/);
    assert.match(out, /■ t\/d-fail\.test\.js: FAILED \(exit 1\)/);
    assert.match(out, /FAILED: .*t\/b-spin\.test\.js \(timed out\).*t\/c-pending\.test\.js \(timed out\)/s);
    assert.equal(pids.length, 4, 'one ▶ line with its pid per file');
    await new Promise((r) => setTimeout(r, 500));
    for (const pid of pids) assert.equal(alive(pid), false, `process ${pid} is gone`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('BUG-142 ci-shard: all files ok → exit 0, one ▶ and one ■ line per file', { timeout: 60000 }, async () => {
  const d = fixtures();
  try {
    let out = '';
    const code = await main(['--file-timeout-s=30', 't/a-*.test.js'], { cwd: d, log: (s) => { out += s; } });
    assert.equal(code, 0);
    assert.equal((out.match(/^▶ /gm) || []).length, 1); assert.equal((out.match(/^■ /gm) || []).length, 1);
    assert.match(out, /ci-shard: 1\/1 files ok/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// BUG-142, second sighting (CI 52156964241: export-filters.test.js passed all 14 tests in ≈ 2 s, then didn't exit for 600 s;
// neither the inspector nor the report answered): the verdict tells "tests finished, no exit" from a hang inside a test, says
// "blocked outside JS" only when nothing answered, records the Linux thread states first, and a timeout stays a failure.
test('BUG-142 ci-shard: a file whose tests finished but whose process blocks in a native call on exit: named as such, blocked outside JS, still a failure, nothing survives', { timeout: 60000 }, async (t) => {
  const d = mkdtempSync(join(tmpdir(), 'ci-shard-test-')); mkdirSync(join(d, 'u'));
  // after the runner's summary, --test-force-exit's exit runs this handler: a synchronous native wait (no JS, no event loop)
  // AD: plus a Node child in the same process group that stays alive with a running event loop: it answers SIGUSR2 with its
  // own report, which must not make the blocked file read as idle
  writeFileSync(join(d, 'u', 'idle-child.cjs'), "setInterval(() => {}, 1000);\n");
  writeFileSync(join(d, 'u', 'e-exit-block.test.js'), "import test from 'node:test'; import { spawnSync, spawn } from 'node:child_process';\n" +
    "const kid = spawn(process.execPath, ['--report-on-signal', '--report-signal=SIGUSR2', `--report-directory=${process.report.directory}`, new URL('./idle-child.cjs', import.meta.url).pathname], { stdio: 'ignore' });\n" +
    "console.log(`child pid ${kid.pid}`);\n" +
    "test('ok', () => new Promise((r) => setTimeout(r, 300)));\nprocess.on('exit', () => { spawnSync('sleep', ['30']); });\n");
  // idle: a listening server keeps it alive, no JS runs (the inspector's pause gets nothing), but the event loop writes the report
  writeFileSync(join(d, 'u', 'f-idle.test.js'), "import test from 'node:test'; import { createServer } from 'node:net';\n" +
    "createServer().listen(0, '127.0.0.1'); test('waits', () => new Promise(() => {}));\n");
  try {
    let out = '';
    const pids = [];
    const code = await main(['--concurrency=2', '--file-timeout-s=3', '--test-timeout-ms=60000', 'u/*.test.js'], { cwd: d, log: (s) => { out += s; for (const m of s.matchAll(/^▶ .*pid (\d+)\)$/gm)) pids.push(+m[1]); } });
    assert.equal(code, 1, 'a timeout is a failure, never a pass');
    assert.match(out, /✖ TIMED OUT: u\/e-exit-block\.test\.js: its tests finished \(tests 1, pass 1, fail 0\), but the process did not exit within 3 s/);
    const filePid = Number(/^▶ u\/e-exit-block\.test\.js .*pid (\d+)\)$/m.exec(out)?.[1]), kidPid = Number(/child pid (\d+)/.exec(out)?.[1]);
    assert.ok(filePid > 0 && kidPid > 0, 'both pids are known');
    assert.match(out, new RegExp(`neither the inspector's pause nor its own diagnostic report answered: the main thread of process ${filePid} was blocked outside JS[^\\n]*; the reports below are from its child processes`));
    assert.match(out, new RegExp(`\\n {2}process ${kidPid} \\(`), 'the child\'s report is listed under its own pid');
    const block = /✖ TIMED OUT: u\/e-exit-block[\s\S]*?\n■ /.exec(out)?.[0] ?? '';
    t.diagnostic(`the forced case's verdict, as CI prints it (team-lead: real Linux thread states once):\n${block}`);
    assert.doesNotMatch(block, /idle: waiting/, 'no idle text when nothing answered');
    assert.match(out, /✖ TIMED OUT: u\/f-idle\.test\.js did not finish within 3 s, before its test summary[^\n]*\n {2}no JS was running, and its event loop wrote its diagnostic report \(idle/, 'idle only when its own report answered');
    assert.match(out, /■ u\/f-idle\.test\.js: TIMED OUT in /);
    assert.match(out, /■ u\/e-exit-block\.test\.js: TIMED OUT \(tests finished, the process did not exit\)/);
    assert.match(out, /FAILED: .*u\/e-exit-block\.test\.js \(timed out after its tests finished\)/);
    if (process.platform === 'linux') {
      assert.match(out, /thread states \(\/proc, taken before any signal\):\n {4}process \d+ /);
      assert.match(out, /thread \d+ \([^)]*\): [A-Z]/);
      assert.match(out, /process \d+ \(sleep 30\)/, 'the blocking child is listed under the file\'s process');
    } else assert.match(out, /thread states: not available/);
    assert.equal(pids.length, 2);
    await new Promise((r) => setTimeout(r, 500));
    for (const pid of [...pids, kidPid]) assert.equal(alive(pid), false, `process ${pid} is gone`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('BUG-142 ci-shard: threadStates reads a /proc tree (state, wchan, syscall, kernel stack, fds, child processes); none → \'\'', () => {
  const p = mkdtempSync(join(tmpdir(), 'ci-shard-proc-'));
  const proc = (pid, cmd, fds, tasks) => {
    mkdirSync(join(p, pid, 'fd'), { recursive: true });
    writeFileSync(join(p, pid, 'cmdline'), cmd.join('\0') + '\0');
    for (const [fd, to] of Object.entries(fds)) symlinkSync(to, join(p, pid, 'fd', fd));
    for (const [tid, t] of Object.entries(tasks)) {
      const td = join(p, pid, 'task', tid); mkdirSync(td, { recursive: true });
      writeFileSync(join(td, 'stat'), `${tid} (${t.comm}) ${t.state} 1 2 3 4\n`); writeFileSync(join(td, 'comm'), `${t.comm}\n`);
      writeFileSync(join(td, 'wchan'), t.wchan); writeFileSync(join(td, 'syscall'), `${t.syscall}\n`);
      if (t.stack) writeFileSync(join(td, 'stack'), t.stack); if (t.children) writeFileSync(join(td, 'children'), t.children);
    }
  };
  try {
    proc('100', ['node', '--test', 'x.test.js'], { 1: 'pipe:[11]', 2: 'pipe:[12]' }, {
      100: { comm: 'node', state: 'S', wchan: 'do_wait', syscall: '61 0x65 0x7ffd 0x0 0x0 0x0 0x0 0x7ffd 0x7f00', stack: '[<0>] do_wait+0x1/0x2\n[<0>] kernel_wait4+0x3/0x4\n', children: '101 ' },
      102: { comm: 'node (v8 worker) x', state: 'S', wchan: 'futex_wait_queue', syscall: '202 0x7f 0x80 0x0 0x0 0x0 0x0 0x7f 0x7f' },
      103: { comm: 'libuv-worker', state: 'R', wchan: '0', syscall: 'running' },
    });
    proc('101', ['sleep', '30'], { 1: 'pipe:[13]' }, { 101: { comm: 'sleep', state: 'S', wchan: 'hrtimer_nanosleep', syscall: '230 0x0 0x0 0x7ffd 0x0 0x0 0x0 0x7ffd 0x7f00' } });
    const t = threadStates(100, { proc: p, arch: 'x64' });
    assert.match(t, /^ {4}process 100 \(node --test x\.test\.js\): fd 1 → pipe:\[11\], fd 2 → pipe:\[12\]\n/);
    assert.match(t, /thread 100 \(node\): S sleeping, wchan do_wait, syscall 61 wait4\(0x65, …\)\n {8}\[<0>\] do_wait\+0x1\/0x2\n/);
    assert.match(t, /thread 102 \(node \(v8 worker\) x\): S sleeping, wchan futex_wait_queue, syscall 202 futex\(0x7f, …\)/, 'a comm with parentheses still parses');
    assert.match(t, /thread 103 \(libuv-worker\): R running, wchan -, syscall running \(user space\)/);
    assert.match(t, /\n {6}process 101 \(sleep 30\): fd 1 → pipe:\[13\], fd 2 → \?\n {8}thread 101 \(sleep\): S sleeping, wchan hrtimer_nanosleep, syscall 230 clock_nanosleep\(0x0, …\)/);
    assert.match(threadStates(100, { proc: p, arch: 'arm64' }), /syscall 61\(0x65, …\)/, 'names only on x86_64');
    assert.equal(threadStates(999, { proc: p }), '');
  } finally { rmSync(p, { recursive: true, force: true }); }
});

test('BUG-142 ci-shard: testSummary reads the spec reporter\'s summary; partial output → null', () => {
  const sum = '✔ ok (0.2ms)\nℹ tests 14\nℹ suites 0\nℹ pass 13\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 2051.5\n';
  assert.deepEqual(testSummary(sum), { tests: 14, pass: 13, fail: 1, cancelled: 0 });
  assert.equal(testSummary('✔ ok (0.2ms)\nℹ tests 14\n'), null, 'no duration line: the summary is not complete');
  assert.equal(testSummary(''), null);
});
