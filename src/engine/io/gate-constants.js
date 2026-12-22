// Output gate timing (architecture §3.1, AD A-1, D-011 (4)). Imported by the gate worklet, the WebAudio adapter and tests.
export const GATE_HEARTBEAT_MS = 50;   // main thread → gate, interval
export const GATE_TRIP_MS = 200;       // no heartbeat for this long → trip (fade to 0, latched until re-armed)
export const GATE_FADE_MS = 50;        // fade to zero on trip / STOP / disarm (E-14 T_stop)
export const GATE_PROCESSOR_NAME = 'einmessen-gate';
export const CAPTURE_PROCESSOR_NAME = 'einmessen-capture';
export const CAPTURE_CHUNK_FRAMES = 4096;   // 32 render quanta per message (E-17 allows collecting quanta)
