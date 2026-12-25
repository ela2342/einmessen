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
  assert.match(c, /sinkId: LOOPBACK \? \{ type: 'none' \} : outputId/);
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
  assert.doesNotMatch(STRICT_LABELS(c), /loopback/i);
});
function STRICT_LABELS(c) { const i = c.indexOf("kind: 'strict'"); return c.slice(i, c.indexOf('}, true);', i)).match(/outputLabelPatterns: \[[^\]]*\]/)[0]; }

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
  const g = new GateCore(48000);
  g.arm(0);
  for (let i = 1; i <= 70; i++) g.heartbeat(i * 0.05, 1000 + i * 50);
  g.healthy(70 * 0.05 + 0.19);
  assert.equal(g.takeEvents().some((e) => e.type === 'tripped'), false, 'no trip within 200 ms');
  g.healthy(70 * 0.05 + 0.21);
  const t = g.takeEvents().find((e) => e.type === 'tripped');
  assert.equal(t.reason, 'heartbeat-missed');
  assert.equal(t.trace.length, 64); assert.deepEqual(t.trace.at(-1), [3.5, 4500]);
  assert.ok(Math.abs(t.tripAtS - 3.71) < 1e-9);
});
