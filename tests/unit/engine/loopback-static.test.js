// QE loopback mode, static pins (AD review): the room never touches ctx.destination or any device API; in webaudio.js
// the only destination connection is the non-loopback branch, and the loopback context has sinkId { type: 'none' }.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
const await_fs = () => ({ readdirSync, statSync });

const src = (p) => readFileSync(new URL(`../../../src/engine/io/${p}`, import.meta.url), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');

test('loopback-room.js and its worklet never reach a device', () => {
  for (const f of ['loopback-room.js', 'loopback-noise-worklet.js']) {
    const c = src(f);
    assert.doesNotMatch(c, /destination|setSinkId|sinkId|getUserMedia|enumerateDevices|new AudioContext|MediaStream/, f);
  }
});

test('webaudio.js: destination only in the non-loopback branch; loopback context is sinkId none; policy gates', () => {
  const c = src('webaudio.js');
  const connects = [...c.matchAll(/\.connect\(ctx\.destination\)/g)];
  assert.equal(connects.length, 1, 'exactly one connection to destination');
  assert.match(c, /if \(LOOPBACK\) gate\.connect\(room\.input\);\s*else gate\.connect\(ctx\.destination\);/);
  assert.match(c, /sinkId: LOOPBACK \? \{ type: 'none' \} : out\.id/);   // D-068: the chosen device (an OS-default alias resolved)
  assert.match(c, /if \(LOOPBACK && ctx\.sinkId\?\.type !== 'none'\) throw/);
  assert.match(c, /if \(LOOPBACK && !isLoopbackPolicy\(policy\)\) throw new SafetyError\('policy-not-loopback'/);
  assert.match(c, /if \(!LOOPBACK && !isDeployablePolicy\(policy\)\) throw new SafetyError\('policy-not-deployable'/);
  assert.match(c, /const LOOPBACK = audioMode\(\) === 'loopback';/);
  assert.equal([...c.matchAll(/\bLOOPBACK\s*=(?!=)/g)].length, 1, 'LOOPBACK is assigned once: the boot mode');
});

test('safety-policy.js: the loopback policy is made non-deployable and only it carries the loopback brand', () => {
  const c = src('safety-policy.js');
  assert.match(c, /kind: 'loopback'[\s\S]*?\}, false\);\s*loopbackBrand\.add\(p\);/);
  assert.equal([...c.matchAll(/loopbackBrand\.add\(/g)].length, 1);
  assert.doesNotMatch(STRICT_BLOCK(c), /loopback/i, 'the strict profile never names the loopback identity');
});
function STRICT_BLOCK(c) { const i = c.indexOf("kind: 'strict'"); return c.slice(i, c.indexOf('}, true);', i)); }

test('AD PL-3: setSinkId appears nowhere in src/ (a sink can only be chosen at AudioContext creation)', () => {
  const { readdirSync, statSync } = await_fs();
  const walk = (d) => readdirSync(d).flatMap((n) => { const p = `${d}/${n}`; return statSync(p).isDirectory() ? walk(p) : p.endsWith('.js') ? [p] : []; });
  const root = new URL('../../../src', import.meta.url).pathname;
  const code = (p) => readFileSync(p, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');   // comments stripped
  const hits = walk(root).filter((p) => /setSinkId/.test(code(p)));
  assert.deepEqual(hits, []);
});

test('heartbeat trace (diagnostic): the trip event carries the last 64 beats [audioS, sentMs]; the 200 ms rule is unchanged', async () => {
  const { GateCore } = await import('../../../src/engine/io/gate-core.js');
  const g = new GateCore(48000), Q = 128, fs = 48000;
  g.arm(0);
  let t = 0, beats = 0;
  const step = (beat) => { t += Q / fs; if (beat && t >= beats * 0.05) { beats++; g.heartbeat(t, 1000 + beats * 50); } g.micQuantum(Q * 1e-8, 2e-4, Q, t); g.healthy(t); };
  while (beats < 70) step(true);
  const last = t;
  while (t < last + 0.19) step(false);
  assert.equal(g.takeEvents().some((e) => e.type === 'tripped'), false, 'no trip within 200 ms');
  while (t < last + 0.21) step(false);
  const tr = g.takeEvents().find((e) => e.type === 'tripped');
  assert.equal(tr.reason, 'heartbeat-missed');
  assert.equal(tr.trace.length, 64); assert.deepEqual(tr.trace.at(-1), [last, 1000 + 70 * 50]);
  assert.ok(tr.tripAtS - last > 0.2 && tr.tripAtS - last < 0.2 + Q / fs + 1e-9);
});
