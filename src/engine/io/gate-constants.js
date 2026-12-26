// Output gate timing (architecture §3.1, AD A-1, D-011 (4)). Imported by the gate worklet, the WebAudio adapter and tests.
export const GATE_HEARTBEAT_MS = 50;   // main thread → gate, interval
export const GATE_TRIP_MS = 200;       // no heartbeat for this long → trip (fade to 0, latched until re-armed)
export const GATE_FADE_MS = 50;        // fade to zero on trip / STOP / disarm (E-14 T_stop)
export const GATE_PROCESSOR_NAME = 'einmessen-gate';
export const CAPTURE_PROCESSOR_NAME = 'einmessen-capture';
export const CAPTURE_CHUNK_FRAMES = 4096;   // 32 render quanta per message (E-17 allows collecting quanta)
// Capture start lead (live D1, 2026-12-23): the audio thread renders AHEAD of ctx.currentTime as the main thread sees it
// (by up to one device callback buffer with latencyHint 'playback', ~40–170 ms) and the registration message needs a
// render quantum or more to arrive. A capture whose start the worklet has already passed can't be served ('capture-late').
// Every "start as soon as possible" capture starts CAPTURE_LEAD_S ahead (= the playback lead); the WebAudio adapter refuses
// a start closer than CAPTURE_MIN_LEAD_S up front instead of failing later.
export const CAPTURE_LEAD_S = 0.3;
export const CAPTURE_MIN_LEAD_S = 0.15;
// E-94 v1.95 (AD §91): the coherent rule-(c) stops the engine may raise through adapter.tripCoherent (latched like a trip)
export const COHERENT_TRIP_REASONS = Object.freeze(['position-much-louder', 'position-watch-failed', 'checks-stalled']);   // AD §106 WS-A: a failed watch stops; E-70e v1.114: stalled checks stop
// hotfix 3 (live 2026-12-24, D-062): the mic rules stay active this long after a program's scheduled end + fade — the
// longest output → mic delay searched (1.5 s, E-19 / E-70c PRESENCE_MAX_LAG_S); after it the idle mic never trips
export const WATCHDOG_IDLE_TAIL_S = 1.5;
// BUG-123 (capture worklet): currentFrame lagging behind the worklet's own clock for more than this many quanta in a row is
// no stale render batch → 'clock-mismatch' (fail closed). AD: 16 = double the longest run seen in loopback (7, noisy room).
export const MAX_STALE_QUANTA = 16;
// BUG-095 (B): the layout player worklet (layout-player-worklet.js) — plays a governor-checked layout from its own frame clock
export const LAYOUT_PLAYER_PROCESSOR_NAME = 'einmessen-layout-player';
