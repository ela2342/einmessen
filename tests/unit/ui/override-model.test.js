// D-064 override UI model (parked). Pure tests: view, texts, grant flow, stub registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { OVERRIDE_RULES, OVERRIDE_TEXT, overrideView, chipHover, startOverrideLine, endToast, autoEndToast, madeUnderChip, grantDialog, grantAllDialog, createGrantFlow, createStubRegistry } from '../../../src/ui/override/model.js';

test('view: nothing active → nothing shown; one rule → 4 px frame, banner, chips, title, band badge; all → 8 px, no chips', () => {
  assert.deepEqual(overrideView({}), { active: false, all: false, frameWidthPx: 0, banner: null, chips: [], titlePrefix: '', bandBadge: null, safetyChip: null });
  const v = overrideView({ entries: [{ rule: 'level-cap', kind: 'raise-to', value: -12, grantedAt: Date.UTC(2026, 11, 24, 20, 4) }, { rule: 'chain-check', kind: 'disable', grantedAt: 0 }] });
  assert.equal(v.frameWidthPx, 4); assert.equal(v.titlePrefix, '⚠ OVERRIDE · ');
  assert.equal(v.banner, '⚠ Safety override active: Level cap · Chain check above −35 dBFS');
  assert.equal(v.bandBadge, '⚠ override (2)'); assert.equal(v.safetyChip, 'override');
  assert.match(v.chips[0].hover, /^since \d\d:\d\d · level cap raised to −12 dBFS$/);
  const a = overrideView({ all: true });
  assert.deepEqual([a.frameWidthPx, a.banner, a.titlePrefix, a.chips.length], [8, '⚠ ALL safety blocks overridden', '⚠ ALL OVERRIDDEN · ', 0]);
});

test('texts: start line, toasts, made-under chip, every rule has a name, does, allows and a risk', () => {
  assert.equal(startOverrideLine(['level-cap']), '⚠ Starts under override: Level cap');
  assert.equal(startOverrideLine([], true), '⚠ Starts with all safety blocks overridden');
  assert.equal(startOverrideLine([]), null);
  assert.equal(endToast('ramp-rate'), 'Override ended: Ramp rate.');
  assert.equal(autoEndToast('device'), 'Safety overrides ended: device changed. All safety rules apply again.');
  assert.equal(madeUnderChip([{ rule: 'level-cap' }]), '⚠ made under override: Level cap');
  assert.equal(madeUnderChip([{ rule: '*' }]), OVERRIDE_TEXT.allMarked);
  for (const [k, r] of Object.entries(OVERRIDE_RULES)) {
    assert.ok(r.name && r.does && r.allows, k);
    const risk = r.risk({});
    assert.ok(risk.length > 40, k); assert.doesNotMatch(risk, /undefined/, k);
  }
  assert.match(OVERRIDE_RULES['level-cap'].risk({ value: -12, cap: -20 }), /^einmessen may send up to -12 dBFS instead of -20\./);
});

test('dialog: single rule (raise-to has a field with its ceiling), all rules', () => {
  const d = grantDialog('level-cap', { value: '−12', cap: '−20' });
  assert.equal(d.title, 'Override: Level cap');
  assert.deepEqual(d.field, { label: 'New limit:', unit: 'dBFS', ceiling: 'up to 0 dBFS' });
  assert.equal(d.accept, 'I understand and accept the risk');
  assert.equal(grantDialog('chain-check').field, null);
  const all = grantAllDialog();
  assert.equal(all.title, 'Override ALL safety blocks for this session');
  assert.equal(all.rules.length, Object.keys(OVERRIDE_RULES).length);
});

test('grant flow: cancel changes nothing; the accept button grants; raise-to needs a value ≤ ceiling', async () => {
  const reg = createStubRegistry({ now: () => 1000 });
  const flow = createGrantFlow({ registry: reg, allowAll: true });
  flow.open('black-box-cap', { cap: -20 }); flow.cancel();
  assert.equal(reg.list().length, 0);
  flow.open('black-box-cap', { cap: -20 });
  assert.equal((await flow.confirm({ value: -15 })).ok, false, 'black-box above the active cap');
  assert.match(flow.state().error, /up to −20 dBFS/);
  assert.equal((await flow.confirm({ value: -25 })).ok, true);
  assert.deepEqual(reg.list(), [{ rule: 'black-box-cap', kind: 'raise-to', value: -25, grantedAt: 1000 }]);
  flow.open('level-cap');
  assert.equal((await flow.confirm({ value: 3 })).ok, false, 'above 0 dBFS');
  assert.match(flow.state().error, /up to 0 dBFS/);
  assert.equal((await flow.confirm({ value: -12 })).ok, true);
  assert.equal(reg.list().find((e) => e.rule === 'level-cap').value, -12);
  flow.openAll(); assert.equal((await flow.confirm()).ok, true);
  assert.equal(reg.all(), true);
  reg.endAll(); assert.equal(reg.all(), false); assert.equal(reg.list().length, 0);
});

test('grant flow: refused while playing and in agent sessions; an engine refusal grants nothing', async () => {
  const reg = createStubRegistry();
  let playing = true, agent = false;
  const flow = createGrantFlow({ registry: reg, isPlaying: () => playing, isAgent: () => agent });
  assert.deepEqual(flow.open('level-cap'), { ok: false, reason: OVERRIDE_TEXT.stopFirst });
  playing = false; agent = true;
  assert.equal(flow.open('level-cap').reason, OVERRIDE_TEXT.agent);
  agent = false;
  const refusing = createGrantFlow({ registry: { ...createStubRegistry(), grant() { throw new Error('refused'); } } });
  refusing.open('level-cap');
  assert.equal((await refusing.confirm({ value: -12 })).ok, false);
  assert.equal(refusing.state().error, OVERRIDE_TEXT.notConfirmed);
});

test('§18.5 slice: only level-cap and black-box-cap open; override-all paused', async () => {
  const { ACTIVE_RULES, ceilingOf } = await import('../../../src/ui/override/model.js');
  assert.deepEqual([...ACTIVE_RULES], ['level-cap', 'black-box-cap']);
  const granted = [];
  const reg = { available: () => ({ ok: true }), list: () => [], all: () => false, on: () => () => {}, grant: (r, p) => granted.push([r, p]) };
  const flow = createGrantFlow({ registry: reg });
  assert.equal(flow.open('chain-check').ok, false);
  assert.equal(flow.openAll().ok, false);
  assert.equal(flow.open('level-cap').ok, true);
  assert.equal((await flow.confirm({ value: -12 })).ok, true);
  assert.deepEqual(granted, [['level-cap', { kind: 'raise-to', value: -12 }]]);
  assert.equal(ceilingOf('black-box-cap', { cap: -12 }), -12);              // a raised level cap raises the black-box ceiling
  assert.equal(ceilingOf('level-cap'), 0);
});
