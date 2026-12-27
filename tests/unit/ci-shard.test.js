// BUG-142 (CI unit shard 4 silent for 28 min until the job timeout; the per-test timeout never fired): tests/ci-shard.mjs runs
// a shard file by file with a per-file bound. Pinned: it picks exactly node --test-shard's files; a file that never finishes
// — a synchronous loop (no timeout can fire inside it) or a promise that never settles — fails within its bound WITH ITS
// NAME and where it was stuck, its process group is gone afterwards (no orphans), and a failing file still fails the shard.
// The fixtures are written to a temp dir (never under tests/, so no glob of the real suite finds them).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { main, shardFiles, parseArgs } from '../ci-shard.mjs';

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
    assert.match(out, /✖ TIMED OUT: t\/c-pending\.test\.js did not finish within 3 s/);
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
