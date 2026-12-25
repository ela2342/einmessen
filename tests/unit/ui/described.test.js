import { test } from 'node:test';
import assert from 'node:assert/strict';
import { markEditedDrivers, describedGaps, confirmOutputDescribed } from '../../../src/ui/state/described.js';

const at = '2026-12-25T10:00:00.000Z';
const base = { drivers: [{ id: 'drv-1', out: 0, way: 'full' }, { id: 'drv-2', out: 1, way: 'full' }] };

test('markEditedDrivers: only an edited existing driver is marked; unchanged keep their state; new ones (BB3-3) stay unmarked', () => {
  const next = { drivers: [{ id: 'drv-1', out: 0, way: 'low' }, base.drivers[1], { id: 'drv-3', out: 2, way: 'sub', described: { at, by: 'template' } }] };
  const m = markEditedDrivers(base, next, { at });
  assert.deepEqual(m.drivers.map((d) => d.described ?? null), [{ at, by: 'editor' }, null, null]);
  assert.equal(m.described, undefined);                                   // never a whole-topology marker
});

test('markEditedDrivers: a rename, trim or group change never marks a driver (BUG-093)', () => {
  const bb = { drivers: [{ id: 'drv-1', out: 0, way: 'full', blackBox: true, name: 'Out 1', trimDb: 0, group: 'Outputs' }] };
  const next = { drivers: [{ ...bb.drivers[0], name: 'Tweeter', trimDb: -3, group: 'Tops' }] };
  assert.equal(markEditedDrivers(bb, next, { at }).drivers[0].described, undefined);
});

test('markEditedDrivers: BB3-4 removing a way or a protection HP clears that driver\'s marker', () => {
  const prev = { drivers: [{ id: 'drv-1', out: 0, way: 'high', protectionHpHz: 2000, described: { at, by: 'editor' } }] };
  assert.equal(markEditedDrivers(prev, { drivers: [{ id: 'drv-1', out: 0, way: 'high', described: { at, by: 'editor' } }] }).drivers[0].described, undefined);
  assert.equal(markEditedDrivers(prev, { drivers: [{ id: 'drv-1', out: 0, protectionHpHz: 2000, described: { at, by: 'editor' } }] }).drivers[0].described, undefined);
});

test('describedGaps: names the missing way, the unconfirmed HP and the unmarked driver per output', () => {
  const t = { drivers: [{ id: 'a', out: 0, way: 'full', described: { at, by: 'editor' } }, { id: 'b', out: 1 }, { id: 'c', out: 2, way: 'high', described: { at, by: 'editor' } }, { id: 'd', out: 3, way: 'full' }] };
  const g = describedGaps(t);
  assert.deepEqual(g[0], []);
  assert.deepEqual(g[1].map((x) => x.missing), ['way', 'marker']);
  assert.deepEqual(g[2].map((x) => x.missing), ['protection']);
  assert.deepEqual(g[3].map((x) => x.missing), ['full-unprotected']);
  assert.deepEqual(describedGaps({ drivers: [{ id: 'e', out: 4, way: 'sub' }] })[4].map((x) => x.missing), ['marker']);
});

test('confirmOutputDescribed: marks every driver of that output only', () => {
  const t = { drivers: [{ id: 'a', out: 0, way: 'low' }, { id: 'b', out: 0, way: 'high' }, { id: 'c', out: 1, way: 'full' }] };
  assert.deepEqual(confirmOutputDescribed(t, 0, { at }).drivers.map((d) => !!d.described), [true, true, false]);
});

test('BB3-5: an import strips every driver marker and any whole-topology marker', async () => {
  const { stripConfirmations } = await import('../../../src/ui/services/session.js');
  const t = { described: { at, by: 'x' }, drivers: [{ id: 'a', out: 0, way: 'full', described: { at, by: 'editor' } }] };
  const s = stripConfirmations({ session: { id: 'S', setup: { topology: t } } }).session.setup.topology;
  assert.equal(s.described, undefined);
  assert.equal(s.drivers[0].described, undefined);
  assert.equal(t.drivers[0].described.by, 'editor');                      // the input is not mutated
});

test('gapLine (ux-spec v1.134 §9.0): way names inside a multi-way card, the driver name alone, joined with " · "', async () => {
  const { gapLine, describedGaps: dg } = await import('../../../src/ui/state/described.js');
  const t = { drivers: [{ id: 'lo', name: 'Top L low', out: 0, way: 'low', described: { at, by: 'editor' } }, { id: 'hi', name: 'Top L high', out: 1, way: 'high', described: { at, by: 'editor' } }, { id: 's', name: 'Sub', out: 2 }, { id: 'ok', name: 'Fill', out: 3, way: 'full', described: { at, by: 'editor' } }] };
  const g = dg(t);
  const WAY = { low: 'Low', high: 'High' };
  assert.equal(gapLine([t.drivers[0], t.drivers[1]], g, (d) => WAY[d.way]).text, 'at most −35 dBFS until described · High: confirm its protection high-pass from the data sheet');
  assert.equal(gapLine([t.drivers[2]], g).text, 'at most −35 dBFS until described · Sub: choose what it is (sub, full range, 2-way …)');
  assert.equal(gapLine([t.drivers[3]], g), null);
  const u = { drivers: [{ id: 'm', name: 'Main L', out: 0, way: 'full' }, { id: 'sb', name: 'Sub', out: 1, way: 'sub' }] };
  const gu = dg(u);
  assert.equal(gapLine([u.drivers[0]], gu).text, "at most −35 dBFS until described · Main L: confirm its protection high-pass from the data sheet, or einmessen keeps it at −35 dBFS and checks that it isn't a bare tweeter");
  assert.equal(gapLine([u.drivers[1]], gu).text, 'at most −35 dBFS until described · Sub: check its settings and confirm the description');
});
