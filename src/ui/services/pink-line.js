// The dock's "output (digital)" line for pink programs (UX R4): the 1/3-oct spectrum of what the engine writes.
// A pink program's spectrum only shifts with its level (exactly, in dB), so the shape is computed once per output and
// protection high-pass at a reference level and then shifted. Before, every level step of a ladder regenerated a 2 s
// program and ran an rfft inside the dock's render (BUG-095 profile: ≈ 18 ms, ≈ 70 ms at ×4 CPU, in a ladder gap).

export const PINK_REF_DBFS = -30;
const shapes = new WeakMap();   // engine module → Map('out|hp' → spectrum at PINK_REF_DBFS)

const keyOf = (out, hpHz) => `${out}|${hpHz ?? ''}`;

/** The cached shape, or undefined if it hasn't been computed yet (never computes). */
export function cachedPinkShape(eng, out, hpHz) {
  const m = shapes.get(eng);
  return m ? m.get(keyOf(out, hpHz)) : undefined;
}

/** The shape for this output and high-pass, computed once per engine module. */
export function pinkShape(eng, out, hpHz) {
  let m = shapes.get(eng);
  if (!m) { m = new Map(); shapes.set(eng, m); }
  const k = keyOf(out, hpHz);
  if (!m.has(k)) m.set(k, eng.programSpectrum(eng.pinkProgram({ out, levelDbfsRms: PINK_REF_DBFS, durationS: 2, stimulusHpHz: hpHz ?? null })));
  return m.get(k);
}

/**
 * BUG-095 (worker-live's ×4 trace: pinkShape was a 245 ms main-thread task): the shape from the engine worker
 * (client.pinkSpectrum, identical to programSpectrum(pinkProgram(…))). One request per client, output, HP and rate; the
 * promise is cached, so concurrent renders share it. → Promise<{ [out]: { fHz, dbfs } }> at PINK_REF_DBFS.
 */
const remote = new WeakMap();   // engine client → Map('out|hp|fs' → Promise)
export function pinkShapeRemote(client, out, hpHz, sampleRate = 48000) {
  let m = remote.get(client);
  if (!m) { m = new Map(); remote.set(client, m); }
  const k = `${keyOf(out, hpHz)}|${sampleRate}`;
  if (!m.has(k)) {
    const p = client.pinkSpectrum({ out, levelDbfsRms: PINK_REF_DBFS, stimulusHpHz: hpHz ?? null, durationS: 2, sampleRate });
    m.set(k, p.catch((e) => { m.delete(k); throw e; }));   // a failed request may be asked again
  }
  return m.get(k);
}

/** { [out]: { fHz, dbfs } } shifted by db (the program level minus PINK_REF_DBFS). */
export function shiftSpectrum(spec, db) {
  const o = {};
  for (const [k, v] of Object.entries(spec || {})) o[k] = { fHz: v.fHz, dbfs: v.dbfs.map((x) => x + db) };
  return o;
}
