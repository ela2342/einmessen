// Acoustic watchdog (engine-spec E-14b, architecture §11.3; AE + QE consulted). Pure state machine fed with one mic
// render quantum at a time (Σx², sample peak, n) on the audio clock. Used by the gate worklet (audio thread) and by the
// sim adapter; unit-tested in Node. Trip reasons:
//   'mic-peak'          sample peak ≥ −6 dBFS                                   (a)
//   'mic-rms-abs'       RMS over a sliding 300 ms window > −25 dBFS               (b)
//   'mic-rms-expected'  RMS (300 ms) > expected + 10 dB (expected set per playback; E-70: following the gain envelope) (c)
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
    this.tightenDb = 0;                                                  // E-93 (AE MP-2): session tightening of (a)/(b); never loosened
    this.rmsAbsLimitDbfs = WATCHDOG_RMS_ABS_DBFS;                        // E-93 v1.111 BS-1: the SPL-derived (b) floor; never loosened
    this.ring = new Float64Array(Math.ceil(WATCHDOG_WINDOW_S * fs / 64) + 8);   // sums per quantum (any quantum size ≥ 64)
    this.ringN = new Uint32Array(this.ring.length);
    this.reset();
  }
  reset() {
    this.activeUntilS = Infinity;                                        // hotfix 3: judged only while a program plays (+ tail)
    this.relativeFromS = -Infinity;                                      // audit set: rule (c) only once the programme's sound can be out
    this.armed = false; this.expectedDbfs = null; this.env = null; this.holdC = null; this.relSuspended = false; this.head = 0; this.count = 0; this.winS = 0; this.winN = 0;
    this.ring.fill(0); this.ringN.fill(0);
    this.lastQuantumS = -Infinity; this.zeroSinceS = null; this.tripped = null;
  }
  /** Arm before the first output sample (the gate does this with 'arm'). */
  arm(nowS) { this.reset(); this.armed = true; this.lastQuantumS = nowS; }
  disarm() { this.armed = false; }
  /** Expected mic RMS (dBFS) for rule (c) — finite number or null (rule (c) off). */
  expect(dbfs) {
    if (dbfs !== null && !(typeof dbfs === 'number' && Number.isFinite(dbfs))) throw new Error('watchdog: expected level must be finite or null');
    this.expectedDbfs = dbfs; this.env = null; this.holdC = null;
  }
  /**
   * HOLD-1: from audio time atS the output is min(envelope, db) (db relative to the program's level, ≤ 0): the
   * expectation follows the lower gain at once (the mic still hears the louder past for the chain latency: ≤ the ramp's
   * last ~1.5 dB, far inside the +10 dB margin).
   */
  /**
   * E-70e EE-1 (AE, AD §68): suspend rule (c) — ONLY the adapter calls this, and only for a LADDER program (its engine-issued
   * step handle), while our speaker doesn't dominate the mic (not present, or coherent m < +10 dB). Rules (a)/(b)/(d) never.
   */
  suspendRelative(on) { this.relSuspended = !!on; }
  /**
   * E-94 v1.93 PC-1 (AD): a quieter measurement position lowers the SIGNAL part of the env-mode (c) expectation by db
   * (> 0) for the rest of the program — tighten only (a smaller value never raises it again), the room-p95 floor (BR-2)
   * stays. Other modes: no effect. → the active lowering (dB).
   */
  lowerSignalExpectation(db) {
    if (!this.env || this.env.mode !== 'env' || !(Number.isFinite(db) && db > 0)) return this.env?.sigLowerDb ?? 0;
    const d = Math.min(db, 60);
    if (d > (this.env.sigLowerDb ?? 0)) { this.env.sigLowerDb = d; this.env.sigMs0 ??= this.env.sigMs; this.env.sigMs = this.env.sigMs0 * Math.pow(10, -d / 10); }
    return this.env.sigLowerDb;
  }
  /**
   * Live hotfix 3 (2026-12-24, D-062, AD pre-criteria): the rules judge only while a program plays — from the gate's arm
   * for it until its scheduled end + the fade + the max chain latency (the adapter passes that end; continuations extend
   * it, nothing shortens it). After it, room noise in the idle mic (or while the ladder waits between programs) never
   * trips: the window RMS is still computed (telemetry). Until the first call: judged (Infinity, fail-safe).
   */
  /**
   * Audit set (live 2026-12-26, 10:11:17: rule (c) stopped a live TF 151 ms before its first sample, on room sound): rule
   * (c) — "louder than this programme's expectation" — is judged only from audio time atS on: when the programme's sound
   * can first reach the mic (its first sample + the measured output → mic lag; the adapter computes it). Before that the
   * mic can't hear einmessen yet. Rules (a), (b), (d) always.
   */
  setRelativeFrom(atS) { if (Number.isFinite(atS)) this.relativeFromS = atS; }
  setActiveUntil(atS) {
    if (!Number.isFinite(atS)) return;
    this.activeUntilS = Number.isFinite(this.activeUntilS) ? Math.max(this.activeUntilS, atS) : atS;
  }
  isActive(nowS) { return nowS <= this.activeUntilS; }
  /** E-93 (AE v1.86–v1.90, AD MP-2/MP-3): tighten (a) peak and (b) RMS by db (0…15) for the session — only ever up; survives arm(). */
  setTightening(db) { if (Number.isFinite(db)) this.tightenDb = Math.max(this.tightenDb, Math.min(15, Math.max(0, db))); }
  /** E-93 v1.111 (AD §111 BS-1): (b) at most dbfs for the session — only ever down, never above −25; survives arm(). */
  setRmsAbsLimit(dbfs) { if (Number.isFinite(dbfs)) this.rmsAbsLimitDbfs = Math.min(this.rmsAbsLimitDbfs, WATCHDOG_RMS_ABS_DBFS, dbfs); }
  /** the active (b) threshold: min(−25 − tightening, the BS-1 floor). */
  rmsAbsDbfs() { return Math.min(WATCHDOG_RMS_ABS_DBFS - this.tightenDb, this.rmsAbsLimitDbfs); }
  hold(atS, db) {
    if (!(Number.isFinite(atS) && Number.isFinite(db) && db <= 1e-9)) throw new Error('watchdog: invalid hold');
    if (this.env) {
      const cur = this.envDbAt(atS), k = this.env.knotsS.filter((x) => x[0] < atS);
      k.push([atS, cur], [atS, Math.min(cur, db)]);                     // a step down at atS (envDbAt: the later knot after it)
      this.env.knotsS = k;
    } else this.holdC = { atS, db };
  }
  /**
   * E-70: an expectation that follows the scheduled gain (spec from watchSpec()). mode 'env': expected(t) =
   * 10·log10(ambMs + sigMs·10^(g(t)/10)); mode 'hold': none until the hold [holdFromS, holdToS) ends, then the mic RMS
   * over the hold + (g(t) − g(hold)). g(t) = the envelope in dB, knotsS = [[audio time s, dB], …].
   */
  expectEnvelope(spec) {
    const ok = spec && Array.isArray(spec.knotsS) && spec.knotsS.length && spec.knotsS.every((k) => Array.isArray(k) && Number.isFinite(k[0]) && Number.isFinite(k[1]) && k[1] <= 1e-9)
      && (spec.mode === 'env' ? Number.isFinite(spec.ambMs) && Number.isFinite(spec.sigMs) && spec.ambMs >= 0 && spec.sigMs >= 0
        : spec.mode === 'hold' ? Number.isFinite(spec.holdFromS) && Number.isFinite(spec.holdToS) && spec.holdToS > spec.holdFromS : false);
    if (!ok) throw new Error('watchdog: invalid envelope expectation');
    this.expectedDbfs = null; this.holdC = null;
    this.env = { ...spec, knotsS: spec.knotsS.map((k) => [k[0], k[1]]), holdS: 0, holdN: 0, baseDb: null };
  }
  /** Envelope dB at audio time t (dB-linear between knots; first/last value outside). */
  envDbAt(t) {
    const k = this.env.knotsS;
    if (t <= k[0][0]) return k[0][1];
    for (let j = 1; j < k.length; j++) if (t <= k[j][0]) { const [a, da] = k[j - 1], [b, dbv] = k[j]; return b === a ? dbv : da + (dbv - da) * (t - a) / (b - a); }
    return k[k.length - 1][1];
  }
  /** Current expectation (dBFS or null) at audio time t; in 'hold' mode fed with the quantum's power. */
  expectedAt(t, sumSq = 0, n = 0) {
    const e = this.env;
    if (!e) return this.expectedDbfs !== null && this.holdC && t >= this.holdC.atS ? this.expectedDbfs + this.holdC.db : this.expectedDbfs;
    if (e.mode === 'env') return 10 * Math.log10(Math.max(e.ambMs + e.sigMs * Math.pow(10, this.envDbAt(t) / 10), 1e-300));
    if (t < e.holdToS) { if (t >= e.holdFromS && n > 0) { e.holdS += sumSq; e.holdN += n; } return null; }
    if (e.baseDb === null) { if (!e.holdN) return null; e.baseDb = 10 * Math.log10(Math.max(e.holdS / e.holdN, 1e-300)); }
    return e.baseDb + this.envDbAt(t) - this.envDbAt((e.holdFromS + e.holdToS) / 2);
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
    if (nowS > this.activeUntilS) {                                     // hotfix 3: idle → measure only, never trip
      if (sumSq / n < SILENT_MS) { if (this.zeroSinceS === null) this.zeroSinceS = nowS - n / this.fs; } else this.zeroSinceS = null;
      return null;
    }
    if (peak >= PEAK_LIN * Math.pow(10, -this.tightenDb / 20)) return (this.tripped = 'mic-peak');
    if (sumSq / n < SILENT_MS) { if (this.zeroSinceS === null) this.zeroSinceS = nowS - n / this.fs; }   // quantum below −120 dBFS
    else this.zeroSinceS = null;
    const rms = this.rms300Dbfs();
    if (rms > this.rmsAbsDbfs()) return (this.tripped = 'mic-rms-abs');   // (b)_eff (MP-2 tightening, BS-1 floor)
    const exp = this.expectedAt(nowS, sumSq, n);                       // (hold-mode accumulation continues while suspended)
    if (exp !== null && !this.relSuspended && nowS >= this.relativeFromS && rms > exp + WATCHDOG_EXPECTED_MARGIN_DB) return (this.tripped = 'mic-rms-expected');
    return this.poll(nowS);
  }
  /** Time-based rules (d), also called when no quantum arrives. */
  poll(nowS) {
    if (!this.armed || this.tripped) return this.tripped;
    if (nowS > this.activeUntilS) return null;                          // hotfix 3: idle → no time rule (d) either
    if (nowS - this.lastQuantumS > WATCHDOG_LOST_S) return (this.tripped = 'mic-lost');
    if (this.zeroSinceS !== null && nowS - this.zeroSinceS > WATCHDOG_LOST_S) return (this.tripped = 'mic-silent');
    return null;
  }
}

/**
 * E-70: the watchdog expectation for a checked program starting at audio time startS (s): { mode: 'const', dbfs } (no
 * envelope, or a constant expectation) | the expectEnvelope() spec. watch = resolveLadderWatch()'s result. The fade is
 * left out of g(t) (it only lowers the output: the expectation stays lenient, never a false trip).
 */
export function watchSpec(checked, watch, startS, fs) {
  const env = checked.envelope;
  if (!env) return { mode: 'const', dbfs: watch?.expected ?? null };
  const knotsS = env.knots.map(([f, d]) => [startS + f / fs, d]);
  if (watch?.ambMs !== undefined && watch?.sigMs !== undefined) return { mode: 'env', knotsS, ambMs: watch.ambMs, sigMs: watch.sigMs };
  if (watch?.hold && env.holdFrames > 0) {
    const F = env.knots[0][0];
    return { mode: 'hold', knotsS, holdFromS: startS + (F + Math.round(0.3 * fs)) / fs, holdToS: startS + env.rampStartFrame / fs };
  }
  return { mode: 'const', dbfs: watch?.expected ?? null };          // a constant expectation at full level is lenient during the ramp
}
