// team-lead (149acc4 dashboard shot): "Re-measure" only for a position with an active take; P2 unmeasured → "Measure P2".
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeSession } from '../../../src/ui/services/session.js';
import { activeMeasurements } from '../../../src/ui/state/takes.js';

test('startVerb: Measure for an unmeasured position, Re-measure for one with an active take', async () => {
  const { startVerb, NO_POSITION_LABEL } = await import('../../../src/ui/state/start-label.js');
  const s = { ...makeSession('t'), positions: [{ id: 'P1', order: 1 }, { id: 'P2', order: 2 }] };
  const m1 = { id: 'm1', positionId: 'P1', sessionId: s.id, status: 'ok', createdAt: '2026-12-25T10:00:00Z', kind: 'measure' };
  const session = { ...s, measurementIds: ['m1'] };
  const ms = { m1 };
  const active = Object.values(activeMeasurements(session, ms)).map((m) => m.positionId);
  assert.deepEqual(active, ['P1'], 'fixture: P1 has an active take');
  assert.equal(startVerb(session, ms, { id: 'P2' }), 'Measure');
  assert.equal(startVerb(session, ms, { id: 'P1' }), 'Re-measure');
  assert.equal(startVerb(session, ms, null), 'Measure');
  assert.equal(NO_POSITION_LABEL, 'Measure · choose a position first');
});
