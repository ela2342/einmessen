// QE D-058 SAFE-1 (AD §48): an existing local/safety-unlock.json is IGNORED — the policy stays strict, the app only learns
// that the file exists (HEAD), never its content, and reports a reason for the visible "ignored" warning.
// Own test process: a fake browser `window` and a stubbed fetch must be in place BEFORE safety-policy.js is imported (it
// binds fetch at load). Nothing under local/ is created, read or faked on a real page (D-011/D-014): the stub answers here
// only. (The UI's rendering of policyReasons is worker-ui's unit test; an E2E with a real file is forbidden for agents.)
import test from 'node:test';
import assert from 'node:assert/strict';

const seen = [];
let answer = { ok: true, status: 200 };
globalThis.window = globalThis;
globalThis.fetch = async (url, init = {}) => { seen.push({ url: String(url), method: init.method ?? 'GET' }); return answer; };

const { loadSafetyPolicy, STRICT_POLICY } = await import('../../src/engine/io/safety-policy.js');

test('D-058: an existing unlock file → strict policy, unlockFileIgnored, an "ignored" reason; only a HEAD request (content never read)', async () => {
  seen.length = 0; answer = { ok: true, status: 200, text: async () => { throw new Error('content read'); }, json: async () => { throw new Error('content read'); } };
  const r = await loadSafetyPolicy();
  assert.equal(r.policy, STRICT_POLICY, 'the policy is the strict one');
  assert.equal(r.unlockFileIgnored, true);
  assert.ok(r.reasons.some((x) => /ignored/i.test(x) && /D-058/.test(x)), `reason for the warning: ${JSON.stringify(r.reasons)}`);
  assert.ok(seen.length >= 1 && seen.every((x) => x.method === 'HEAD'), `requests: ${JSON.stringify(seen)}`);
  assert.ok(seen.every((x) => /\/local\/safety-unlock\.json$/.test(new URL(x.url).pathname)), 'only the unlock path is probed');
});

test('D-058: no unlock file (404) or a network error → strict, no warning', async () => {
  for (const a of [{ ok: false, status: 404 }, null]) {
    answer = a;
    if (a === null) globalThis.fetch = async () => { throw new TypeError('network'); };
    const r = await loadSafetyPolicy();
    assert.equal(r.policy, STRICT_POLICY);
    assert.equal(r.unlockFileIgnored, false);
  }
});
