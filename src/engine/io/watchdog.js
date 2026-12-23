// Acoustic watchdog (engine-spec E-14b, architecture §11.3; AE + QE consulted). Pure state machine fed with one mic
// render quantum at a time (Σx², sample peak, n) on the audio clock. Used by the gate worklet (audio thread) and by the
// sim adapter; unit-tested in Node. Trip reasons:
//   'mic-peak'          sample peak ≥ −6 dBFS                                   (a)
//   'mic-rms-abs'       RMS over a sliding 300 ms window > −25 dBFS               (b)
//   'mic-rms-expected'  RMS (300 ms) > expected + 10 dB (expected set per playback) (c)
//   'mic-lost'          no quantum for > 200 ms while armed                      (d)
//   'mic-silent'        mic RMS < −120 dBFS for > 200 ms while armed            (d, AE v1.17: zeros, or a dead 24-bit input ≈ −130)

export const WATCHDOG_PEAK_DBFS = -6;
export const WATCHDOG_RMS_ABS_DBFS = -25;
export const WATCHDOG_EXPECTED_MARGIN_DB = 10;
export const WATCHDOG_WINDOW_S = 0.3;
export const WATCHDOG_LOST_S = 0.2;
export const WATCHDOG_SILENT_DBFS = -120;
const SILENT_MS = Math.pow(10, WATCHDOG_SILENT_DBFS / 10);

const PEAK_LIN = Math.fround(Math.pow(10, WATCHDOG_PEAK_DBFS / 20));   // float32: a sample at exactly −6 dBFS trips

export class Watchdog {
  constructor(fs) {
    this.fs = fs;
    this.ring = new Float64Array(Math.ceil(WATCHDOG_WINDOW_S * fs / 64) + 8);   // sums per quantum (any quantum size ≥ 64)
    this.ringN = new Uint32Array(this.ring.length);
    this.reset();
  }
  reset() {
    this.armed = false; this.expectedDbfs = null; this.head = 0; this.count = 0; this.winS = 0; this.winN = 0;
    this.ring.fill(0); this.ringN.fill(0);
    this.lastQuantumS = -Infinity; this.zeroSinceS = null; this.tripped = null;
  }
  /** Arm before the first output sample (the gate does this with 'arm'). */
  arm(nowS) { this.reset(); this.armed = true; this.lastQuantumS = nowS; }
  disarm() { this.armed = false; }
  /** Expected mic RMS (dBFS) for rule (c) — finite number or null (rule (c) off). */
  expect(dbfs) {
    if (dbfs !== null && !(typeof dbfs === 'number' && Number.isFinite(dbfs))) throw new Error('watchdog: expected level must be finite or null');
    this.expectedDbfs = dbfs;
  }
  rms300Dbfs() { return this.winN ? 10 * Math.log10(Math.max(this.winS / this.winN, 1e-300)) : -Infinity; }

  /** Feed one quantum ending at audio time nowS. Returns a trip reason or null (latched: the first reason sticks). */
  quantum(sumSq, peak, n, nowS) {
    if (!this.armed || this.tripped) return this.tripped;
    this.lastQuantumS = nowS;
    // sliding 300 ms window
    const maxN = Math.round(WATCHDOG_WINDOW_S * this.fs);
    this.ring[this.head] = sumSq; this.ringN[this.head] = n;
    this.winS += sumSq; this.winN += n; this.head = (this.head + 1) % this.ring.length; this.count = Math.min(this.count + 1, this.ring.length);
    while (this.winN - this.ringN[(this.head - this.count + this.ring.length) % this.ring.length] >= maxN && this.count > 1) {
      const t = (this.head - this.count + this.ring.length) % this.ring.length;
      this.winS -= this.ring[t]; this.winN -= this.ringN[t]; this.count--;
    }
    if (peak >= PEAK_LIN) return (this.tripped = 'mic-peak');
    if (sumSq / n < SILENT_MS) { if (this.zeroSinceS === null) this.zeroSinceS = nowS - n / this.fs; }   // quantum below −120 dBFS
    else this.zeroSinceS = null;
    const rms = this.rms300Dbfs();
    if (rms > WATCHDOG_RMS_ABS_DBFS) return (this.tripped = 'mic-rms-abs');
    if (this.expectedDbfs !== null && rms > this.expectedDbfs + WATCHDOG_EXPECTED_MARGIN_DB) return (this.tripped = 'mic-rms-expected');
    return this.poll(nowS);
  }
  /** Time-based rules (d), also called when no quantum arrives. */
  poll(nowS) {
    if (!this.armed || this.tripped) return this.tripped;
    if (nowS - this.lastQuantumS > WATCHDOG_LOST_S) return (this.tripped = 'mic-lost');
    if (this.zeroSinceS !== null && nowS - this.zeroSinceS > WATCHDOG_LOST_S) return (this.tripped = 'mic-silent');
    return null;
  }
}
