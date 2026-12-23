// US-011 step 1 (architecture §13.4 "Takes in the store"): several takes per position, one active. Pure selectors over the
// session and the in-memory measurement summaries (store.measurements holds design takes only; verify takes never enter it).
// Read-time defaults only, never a rewrite on load (architect): a take without `take` is take 1; a position without a
// valid activeTakeId uses its newest take (contracts activeTakes), and that fallback is shown on the position.

import { activeTakes } from '../../contracts/dependencies.js';

const takeNo = (m) => (Number.isInteger(m?.take) && m.take >= 1 ? m.take : 1);

/** { [positionId]: [summary, …] } sorted by take number (then createdAt). */
export function takesByPosition(measurements) {
  const out = {};
  for (const m of Object.values(measurements || {})) {
    if (!m || m.kind === 'verify') continue;
    (out[m.positionId] ||= []).push(m);
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => takeNo(a) - takeNo(b) || String(a.createdAt).localeCompare(String(b.createdAt)));
  return out;
}

/** { [positionId]: id | null }: the contracts rule (positions[].activeTakeId if it is that position's take, else the newest). */
export function activeTakeMap(session, measurements) {
  return activeTakes(session, Object.values(measurements || {}));
}

/** The active take of every position, as a measurement map (what Analyze, Design and the rail use). */
export function activeMeasurements(session, measurements) {
  const act = activeTakeMap(session, measurements);
  const out = {};
  for (const id of Object.values(act)) if (id && measurements[id]) out[id] = measurements[id];
  return out;
}

/**
 * Per-position take info for the rail: { active, count, takeNo, fallback } where `fallback` = the stored activeTakeId names
 * no take of this position (missing or deleted), so the newest is used: shown as a visible note (architect).
 */
export function positionTakeInfo(session, measurements, positionId) {
  const list = takesByPosition(measurements)[positionId] || [];
  const pos = (session?.positions || []).find((p) => p.id === positionId) || null;
  const act = activeTakeMap(session, measurements)[positionId] || null;
  const active = act ? measurements[act] : null;
  const fallback = !!(pos && pos.activeTakeId && list.length && !list.some((m) => m.id === pos.activeTakeId));
  return { active, count: list.length, takeNo: active ? takeNo(active) : null, fallback };
}

/** The number for the next take of a position (max + 1, never reused). */
export function nextTakeNumber(measurements, positionId) {
  const list = takesByPosition(measurements)[positionId] || [];
  return list.reduce((mx, m) => Math.max(mx, takeNo(m)), 0) + 1;
}

export { takeNo };
