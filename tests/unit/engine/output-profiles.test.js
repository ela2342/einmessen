// D-068 / architecture §19.4: the owner's chain data in local/output-profiles.json (read only, owner-only), applied only
// to the ONE matching opened device, into a private governor field (never the policy); anything else → unknown (SG-6).
// Fixtures use neutral labels and synthetic numbers.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOutputProfiles, matchOutputProfile, loadOutputProfiles, resolveOutputChain } from '../../../src/engine/io/output-profiles.js';
import { SafetyGovernor, pinkProgram } from '../../../src/engine/io/adapter.js';
import { STRICT_POLICY, createSafetyPolicy } from '../../../src/engine/io/safety-policy.js';
import { simpleTopology } from '../../../src/engine/io/topology-guard.js';
import { createSimAdapter } from '../../../src/engine/io/sim.js';
import { SIM_OUTPUT, bound } from './_confirm.js';

const prof = (o = {}) => ({ outputLabel: 'Example Interface 8ch', maxOutChannels: 8, chainGainDbByOut: { 0: 30, 1: 30 }, chainReferenceSha: null, attestationPath: null, approvedAt: '2026-12-25T10:00:00Z', ...o });
const file = (profiles, o = {}) => JSON.stringify({ schemaVersion: 1, profiles, ...o });
const DEV = { outputLabel: 'Example Interface 8ch', maxOutChannels: 8 };
const fetchOf = (status, body) => async () => ({ ok: status === 200, text: async () => body });

test('D-068: an exact label + channel-count match applies; a label or count mismatch, or two matches → unknown', () => {
  const p = parseOutputProfiles(file([prof(), prof({ outputLabel: 'Other Device', chainGainDbByOut: { 0: 10 } })]));
  assert.equal(p.status, 'ok');
  assert.deepEqual({ ...matchOutputProfile(p.profiles, DEV).gainDbByOut }, { 0: 30, 1: 30 });
  assert.equal(matchOutputProfile(p.profiles, { ...DEV, outputLabel: 'Example Interface 8ch (Virtual)' }), null, 'label not exact');
  assert.equal(matchOutputProfile(p.profiles, { ...DEV, maxOutChannels: 16 }), null, 'channel count differs');
  const two = parseOutputProfiles(file([prof(), prof({ chainGainDbByOut: { 0: 20 } })]));
  assert.equal(matchOutputProfile(two.profiles, DEV), null, 'two profiles match → fail closed');
});

test('D-068: anything malformed → the whole file is ignored (never partly parsed)', () => {
  const cases = {
    'not JSON': '{', 'array': '[]', 'schema 2': file([prof()], { schemaVersion: 2 }), 'unknown top key': file([prof()], { extra: 1 }),
    'unknown profile key': file([prof({ note: 'x' })]), 'empty label': file([prof({ outputLabel: '' })]), 'channels 0': file([prof({ maxOutChannels: 0 })]),
    'gain not finite': file([prof({ chainGainDbByOut: { 0: 'x' } })]), 'gain out of the device': file([prof({ chainGainDbByOut: { 9: 30 } })]),
    'bad key': file([prof({ chainGainDbByOut: { a: 30 } })]), 'bad sha': file([prof({ chainReferenceSha: 'abc' })]),
    'absolute path': file([prof({ attestationPath: '/etc/go.json' })]), 'url path': file([prof({ attestationPath: 'http://x/go.json' })]),
    'parent path': file([prof({ attestationPath: '../go.json' })]), 'bad date': file([prof({ approvedAt: 'yesterday' })]),
    'one good, one bad': file([prof(), prof({ outputLabel: 'B', maxOutChannels: 'x' })]),
  };
  for (const [name, text] of Object.entries(cases)) assert.equal(parseOutputProfiles(text).status, 'invalid', name);
  assert.equal(parseOutputProfiles(file([prof({ attestationPath: 'tests/live/out/go.json', chainReferenceSha: 'a'.repeat(64) })])).status, 'ok', 'a relative .json path');
});

test('D-068: loading — no file / unreadable → none; malformed → invalid; in Node without a fetch → none', async () => {
  assert.equal((await loadOutputProfiles(fetchOf(404, ''))).status, 'none');
  assert.equal((await loadOutputProfiles(async () => { throw new Error('offline'); })).status, 'none');
  assert.equal((await loadOutputProfiles(fetchOf(200, '{'))).status, 'invalid');
  assert.equal((await loadOutputProfiles()).status, 'none', 'Node: never reads');
  const ok = await resolveOutputChain(DEV, fetchOf(200, file([prof()])));
  assert.equal(ok.outputProfile, 'matched'); assert.deepEqual({ ...ok.chain.gainDbByOut }, { 0: 30, 1: 30 });
  assert.deepEqual(await resolveOutputChain({ ...DEV, maxOutChannels: 2 }, fetchOf(200, file([prof()]))), { chain: null, outputProfile: 'none' });
  assert.deepEqual(await resolveOutputChain(DEV, fetchOf(200, 'x')), { chain: null, outputProfile: 'invalid' });
});

test('D-068: the matched gains reach SAFE-2 only through the private governor field — never the policy; no match → SG-6 refusal', async () => {
  assert.ok(!('chainReferenceGainDbByOut' in STRICT_POLICY) || STRICT_POLICY.chainReferenceGainDbByOut === null, 'the strict policy carries no rig chain data');
  assert.equal(STRICT_POLICY.chainReferenceSha ?? null, null); assert.equal(STRICT_POLICY.chainAttestationUrl ?? null, null);
  const t = () => { const x = simpleTopology(); Object.assign(x.drivers[0], { peMaxW: 7, zMinOhm: 3.2, peMaxConfirmed: true }); return bound(x, SIM_OUTPUT); };
  const pol = createSafetyPolicy({ capDbfsRms: -20, attestationAboveDbfsRms: -10 });
  // unknown (no matched profile) → the confirmed-power driver is refused at every level (SG-6)
  const a = createSimAdapter({ room: 'ideal', speed: 200, governor: new SafetyGovernor({ policy: pol }) });
  await a.open(); a.governor.arm(a.deviceKey(), { topology: t() });
  assert.equal(a.governor.driverLimitEstimate(0)?.refused, 'driver-limit-unknown-gain');
  assert.equal(a.openInfo?.outputProfile ?? 'none', 'none');
  await a.close();
  // matched → L_max = 10·log10(Pe/4·Z) − gain, from the session field; the policy object is unchanged
  const b = createSimAdapter({ room: 'ideal', speed: 200, governor: new SafetyGovernor({ policy: pol }), outputChain: { gainDbByOut: { 0: 30 }, referenceSha: null, attestationUrl: null } });
  await b.open(); b.governor.arm(b.deviceKey(), { topology: t() });
  const lim = b.governor.driverLimitEstimate(0);
  assert.ok(Math.abs(lim.limitDbfs - (10 * Math.log10((7 / 4) * 3.2) - 30)) < 1e-9, JSON.stringify(lim));
  assert.equal(b.governor.policy.chainReferenceGainDbByOut, null, 'never written into the policy');
  assert.equal(b.governor.outputChainKnown, true);
  assert.equal(JSON.stringify(b.governor).includes('30'), false, 'not exported through the governor');
  await b.close();
  assert.equal(b.governor.outputChainKnown, false, 'cleared on close');
  void pinkProgram;
});

test('D-068 (static): only the adapters attach chain data; no code writes under local/', async () => {
  const { readdirSync, readFileSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('../../../src/', import.meta.url).pathname;
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|py)$/.test(p)) files.push(p); } };
  walk(root);
  const bad = [];
  for (const p of files) {
    const rel = p.slice(root.length), src = readFileSync(p, 'utf8');
    if (/\.attachOutputChain\(/.test(src) && !['engine/io/webaudio.js', 'engine/io/sim.js'].includes(rel)) bad.push(`${rel}: attachOutputChain outside the adapters`);
    for (const line of src.split('\n')) {
      if (!/local\//.test(line)) continue;
      if (/method:\s*['"](PUT|POST|PATCH|DELETE)|writeFile|createWritable|\.write\(/.test(line)) bad.push(`${rel}: writes under local/: ${line.trim().slice(0, 80)}`);
    }
    if (/['"`][^'"`\n]*local\/output-profiles\.json['"`]/.test(src) && rel !== 'engine/io/output-profiles.js') bad.push(`${rel}: names the profile file in code outside its reader`);
  }
  assert.deepEqual(bad, []);
});
