import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stageLaneTabs, laneTabLabels } from '../../../src/ui/state/stage-lanes.js';

test('stageLaneTabs: tabs only on the stage, with a lower lane, when 60 % of the lanes is under 220 px', () => {
  assert.equal(stageLaneTabs({ stage: true, hasLower: true, lanesH: 400 }), false);   // 240 px spectrum
  assert.equal(stageLaneTabs({ stage: true, hasLower: true, lanesH: 360 }), true);    // 216 px
  assert.equal(stageLaneTabs({ stage: true, hasLower: false, lanesH: 200 }), false);  // the spectrum takes the full stage
  assert.equal(stageLaneTabs({ stage: false, hasLower: true, lanesH: 200 }), false);  // the classic dock keeps its lanes
  assert.equal(stageLaneTabs({ stage: true, hasLower: true, lanesH: null }), false);
});

test('laneTabLabels: Live TF, Run (run monitor), Response otherwise', () => {
  assert.deepEqual(laneTabLabels({ live: true }), { spectrum: 'Spectrum', lower: 'Live TF' });
  assert.equal(laneTabLabels({ label: 'P1' }).lower, 'Response');
  assert.equal(laneTabLabels({ kind: 'run' }).lower, 'Run');
});
