// BUG-064 (ux-spec v1.209 §5.6 `watchdog-after-end`): a watchdog trip on the tail of an Identify / level check that
// already ended says "tripped just after … ended", names the driver and level, and never "Stopped by".
import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, initialState } from '../../../src/ui/state/store.js';
import { createAudioService } from '../../../src/ui/services/audio.js';
import { createMockAdapter } from '../../../src/ui/services/mock-adapter.js';
import { makeSession } from '../../../src/ui/services/session.js';
import { watchdogAfterEndText } from '../../../src/ui/services/ladder.js';
import { LRSUB } from './fixtures.js';

async function setup() {
  const store = createStore({ ...initialState(), session: makeSession('t', undefined, { channels: LRSUB }) });
  const svc = createAudioService({ store, toast: () => {} });
  const m = createMockAdapter(), errs = [], gov = [];
  const on0 = m.on.bind(m);
  m.on = (ev, cb) => { if (ev === 'error') errs.push(cb); return on0(ev, cb); };
  m.governor.on = (cb) => { gov.push(cb); return () => {}; };
  svc.init(m, 'mock');
  await svc.listDevices();
  await svc.open({ outputId: 'mock-bh16', inputId: 'mock-umik' });
  svc.arm();
  const trip = (reason) => { m.governor.disarm(); gov.forEach((cb) => cb({ type: 'disarmed', reason: `watchdog-${reason}` })); errs.forEach((cb) => cb({ code: 'watchdog-tripped', reason })); };
  return { store, svc, trip };
}
const ended = (store) => new Promise((r) => { const t = setInterval(() => { if (!store.get().audio.playing) { clearInterval(t); setTimeout(r, 0); } }, 20); });

test('BUG-064: the text follows the §5.6 pattern for both kinds, with and without a level', () => {
  assert.equal(watchdogAfterEndText('mic-peak', { kind: 'levelCheck', driver: 'Sub', levelDbfs: -32 }),
    '! The acoustic watchdog tripped just after the level check on Sub ended (−32.0 dBFS): the mic peaked near full scale. The output was already silent, so nothing more played. Lower the amplifier gain or move the mic, then repeat the level ladder.');
  assert.equal(watchdogAfterEndText('mic-silent', { kind: 'identify', driver: 'L', levelDbfs: null }),
    '! The acoustic watchdog tripped just after Identify on L ended: the mic went silent. The output was already silent, so nothing more played. Check the mic and its cable, then repeat.');
  for (const r of ['mic-rms-abs', 'mic-rms-expected', 'mic-lost', 'something-new']) {
    const t = watchdogAfterEndText(r, { kind: 'identify', driver: 'R', levelDbfs: -40 });
    assert.match(t, /^! The acoustic watchdog tripped just after Identify on R ended \(−40\.0 dBFS\): .+\. The output was already silent, so nothing more played\. .+\.$/);
    assert.doesNotMatch(t, /Stopped by|on R.*on R/);
  }
});

test('BUG-064: a trip after Identify ended gets the after-end banner with driver and checked level', async () => {
  const { store, svc, trip } = await setup();
  assert.ok(svc.start('identify', 2).ok);
  const lv = store.get().audio.playing.levelDbfs;
  await ended(store);
  trip('mic-rms-expected');
  const b = store.get().ui.banner;
  assert.match(b.code, /^watchdog-tripped/);
  assert.ok(b.text.startsWith(`! The acoustic watchdog tripped just after Identify on Sub ended (${lv.toFixed(1).replace('-', '−')} dBFS): `), b.text);
  assert.equal(store.get().audio.governor.armed, false, 'disarmed as after every trip');
});

test('BUG-064: during playback, after STOP, or after a new start the normal watchdog text stays', async () => {
  const { store, svc, trip } = await setup();
  assert.ok(svc.start('identify', 0).ok);
  trip('mic-peak');
  assert.match(store.get().ui.banner.text, /^Stopped by the acoustic watchdog: the mic peaked near full scale on L/);
  svc.arm();
  assert.ok(svc.start('identify', 1).ok);
  svc.stopAll('esc');
  trip('mic-peak');
  assert.match(store.get().ui.banner.text, /^Stopped by the acoustic watchdog/, 'a STOPped program did not end by itself');
  svc.arm();
  assert.ok(svc.start('identify', 1).ok);
  await ended(store);
  trip('mic-peak');
  assert.match(store.get().ui.banner.text, /^! The acoustic watchdog tripped just after Identify on R ended/);
  trip('mic-peak');
  assert.match(store.get().ui.banner.text, /^Stopped by the acoustic watchdog/, 'the record is used once');
});
