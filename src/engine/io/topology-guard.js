// RT-1 (AD challenges.md §26, high; AE E-03b; QE conditions; architect): the ENGINE is the authority for the stimulus
// protection high-pass. The governor holds a private, deep-frozen copy of the topology and derives per output the
// minimum stimulus HP itself (requiredStimulusHpHz); callers' HP values are never trusted on their own.

import { SafetyError } from './safety-error.js';
import { validateTopology, driverConfirmed, topologyDescribed } from '../../contracts/session.js';
import { requiredStimulusHpHz } from '../plan.js';

/** Exact boundary (QE #2 / AE pending): hp ≥ minHp. A relative tolerance, if ruled, goes here. */
export const HP_REL_TOL = 0;

function deepFreeze(o) {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

/** Validated, deep-copied (structuredClone: a Proxy or accessor tricks can't survive), deep-frozen topology + its hash. */
export function freezeTopology(t) {
  let copy;
  try { copy = structuredClone(t); } catch (e) { throw new SafetyError('topology-invalid', `topology can't be copied (${e?.name ?? 'error'}): a plain object is required`); }
  if (!copy || typeof copy !== 'object') throw new SafetyError('topology-invalid', 'topology must be an object');
  const errs = validateTopology(copy).filter((i) => i.severity === 'error');
  if (errs.length) {
    const hf = errs.find((i) => i.code === 'unprotected-hf-driver');
    if (hf) throw new SafetyError('unprotected-hf-driver', hf.message);
    throw new SafetyError('topology-invalid', `topology: ${errs.map((i) => i.code).join(', ')}`);
  }
  return { topology: deepFreeze(copy), hash: JSON.stringify(copy) };
}

/**
 * Per output: { minHp: number | null, drivers: [ids] }. minHp = the MAXIMUM over every driver on that output (QE #1).
 * A 'high' driver needs protectionHpHz + a protection confirmation VALID for this output (IC-2/IC-4: bound to the output
 * identity { deviceId, label }, the channel, the driver and the confirmed value; legacy `true` doesn't count) →
 * else SafetyError 'tweeter-unconfirmed'. A 'mid'/'high' driver without a lower edge → 'unprotected-hf-driver'.
 * E-03b v1.49 (AE): ANY driver (any way) with a protectionHpHz but no valid confirmation → 'protection-unconfirmed';
 * a confirmed protectionHpHz raises its output's minimum stimulus HP whatever the way (v1.48, requiredStimulusHpHz).
 */
export function minHpMap(topology, identity = null) {
  const map = new Map();
  for (const d of topology.drivers ?? []) {
    const ok = driverConfirmed(d, 'protection', identity);
    if (typeof d.protectionHpHz === 'number' && !ok)
      throw new SafetyError('protection-unconfirmed', `driver ${d.name ?? d.id} (${d.way}) has a protection limit of ${d.protectionHpHz} Hz that isn't confirmed: confirm it before any sound (E-03b v1.49)`);
    if (d.way === 'high' && !(typeof d.protectionHpHz === 'number' && ok))
      throw new SafetyError('tweeter-unconfirmed', `driver ${d.name ?? d.id} ('high') has no confirmed protection limit: confirm protectionHpHz before any sound (E-03b)`);
    let hp;
    try { hp = requiredStimulusHpHz(d, topology); }
    catch (e) { throw new SafetyError(e.code === 'unprotected-hf-driver' ? 'unprotected-hf-driver' : 'topology-invalid', e.message); }
    const cur = map.get(d.out) ?? { minHp: null, drivers: [], blackBox: true };
    cur.drivers.push(d.id);
    if (hp !== null && (cur.minHp === null || hp > cur.minHp)) cur.minHp = hp;
    map.set(d.out, cur);
  }
  // BB-3 (AD §97): black-box unless DESCRIBED (an editor marker, or an owner-confirmed protection/power datum on the output)
  const described = topologyDescribed(topology, identity);
  for (const [out, cur] of map) cur.blackBox = !described[out];
  // RT-3b (AD §27): the per-output protection floor raises the minimum: max(requiredStimulusHpHz(d, t), outProtection[out])
  for (const [k, v] of Object.entries(topology.outProtection ?? {})) {
    const cur = map.get(Number(k));
    if (cur && (cur.minHp === null || v > cur.minHp)) cur.minHp = v;
  }
  // D-068: the user's per-output chain gain (SAFE-2), compared on a topology change (a lower or new value loosens SAFE-2)
  for (const [out, cur] of map) { const g = topology.outChainGainDb?.[String(out)]; cur.chainGainDb = Number.isFinite(g) ? g : null; }
  return map;
}

/** Why the new map is riskier than the old one (→ disarm), or null. Computed from the two engine-derived maps only (AD §27), never from a caller flag. old null = legacy. */
export function riskIncrease(oldMap, newMap, hadTopology) { return riskIncreaseDetail(oldMap, newMap, hadTopology)?.text ?? null; }
/**
 * The same decision with a stable code for the UI (worker-ui switches on `code`, never on the text):
 * { code: 'topology-removed' | 'new-output' | 'protection-hp-lowered' | 'protection-hp-removed' | 'black-box-described' |
 *   'chain-gain-entered' | 'chain-gain-lowered', out (0-based, absent for topology-removed), old, new, text } | null.
 */
export function riskIncreaseDetail(oldMap, newMap, hadTopology) {
  if (!hadTopology) return null;                                       // legacy → a topology only restricts
  if (!newMap) return { code: 'topology-removed', text: 'topology removed (back to the legacy rules)' };
  for (const [out, n] of newMap) {
    const o = oldMap.get(out);
    if (!o) return { code: 'new-output', out, text: `new output ${out + 1}` };
    if ((n.minHp ?? 0) < (o.minHp ?? 0))
      return { code: n.minHp === null ? 'protection-hp-removed' : 'protection-hp-lowered', out, old: o.minHp, new: n.minHp ?? null, text: `output ${out + 1}: protection HP lowered (${o.minHp} → ${n.minHp ?? 'none'} Hz)` };
    if (o.blackBox && !n.blackBox) return { code: 'black-box-described', out, text: `output ${out + 1}: a speaker description replaces the black-box output (its −35 dBFS cap is lifted)` };
    if (n.chainGainDb !== null && (o.chainGainDb === null || n.chainGainDb < o.chainGainDb)) {
      const entered = o.chainGainDb === null;
      return { code: entered ? 'chain-gain-entered' : 'chain-gain-lowered', out, old: o.chainGainDb, new: n.chainGainDb, text: `output ${out + 1}: chain gain ${entered ? 'entered' : 'lowered'} (a higher power limit)` };
    }
  }
  return null;
}

/** Is hp (number | null) at or above the minimum? */
export const hpSatisfies = (hp, minHp) => minHp === null || (typeof hp === 'number' && hp >= minHp * (1 - HP_REL_TOL));

/**
 * A plain topology for a legacy channel list [{ out, kind: 'main'|'sub', driverId? }] — full-range/sub drivers, no
 * crossovers, one input feeding all (so no HP minimum anywhere). For tests and legacy setups; a caller that declares
 * a tweeter 'full' here takes responsibility for that declaration (the UI's topologyFromChannels does the same).
 */
export function simpleTopology(channels = [{ out: 0, kind: 'main' }, { out: 1, kind: 'main' }, { out: 2, kind: 'sub' }], { described = true } = {}) {
  const drivers = channels.map((c) => ({ id: c.driverId ?? `drv-${c.out}`, name: `Out ${c.out + 1}`, out: c.out, way: c.kind === 'sub' ? 'sub' : 'full',
    protectionHpHz: null, band: { low: null, high: null }, trimDb: 0, group: c.kind === 'sub' ? 'sub' : 'main' }));
  // a DESCRIBED test/legacy fixture (BB-3): the marker says these full-range/sub outputs are known speakers (by: 'fixture')
  return { inputs: [{ id: 'in-1', name: 'In', refDriver: drivers[0].id }], drivers, edges: [],
           routes: drivers.map((d) => ({ input: 'in-1', driver: d.id, gainDb: 0 })), timingRefDriver: drivers[0].id,
           ...(described ? { described: { at: '2026-01-01T00:00:00.000Z', by: 'fixture' } } : {}) };
}

/**
 * §13.5 / F-114 / D-046: routing of a playback-chain input in a topology → { known, drivers, nonFull (ids of drivers
 * that are not full-range/sub), feedsNonFull, feedsHigh, onlyHf (every routed driver is mid/high), probeHpHz (highest
 * confirmed protectionHpHz among its 'high' drivers, F-114 probe), minHpHz (highest required HP when onlyHf) }.
 */
export function verifyRouting(topology, inputId) {
  const inp = (topology.inputs ?? []).find((i) => i.id === inputId);
  if (!inp) return Object.freeze({ known: false });
  const ids = new Set((topology.routes ?? []).filter((r) => r.input === inputId).map((r) => r.driver));
  const ds = (topology.drivers ?? []).filter((d) => ids.has(d.id));
  const nonFull = ds.filter((d) => !(d.way === undefined || d.way === 'full' || d.way === 'sub') || d.protectionHpHz != null);
  const high = ds.filter((d) => d.way === 'high');
  const hf = ds.filter((d) => d.way === 'mid' || d.way === 'high');
  const req = hf.map((d) => requiredStimulusHpHz(d, topology)).filter((v) => v !== null);
  return Object.freeze({ known: true, drivers: ds.map((d) => d.id), nonFull: nonFull.map((d) => d.id), feedsNonFull: nonFull.length > 0,
    feedsHigh: high.length > 0, onlyHf: ds.length > 0 && hf.length === ds.length,
    probeHpHz: high.length ? Math.max(...high.map((d) => d.protectionHpHz ?? 0)) : null, minHpHz: req.length ? Math.max(...req) : null });
}
