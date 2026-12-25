// D-065 / AD §108 BB3-1…BB3-4: the speaker editor's PER-DRIVER described marker. A driver the user assigned or edited
// (its description fields, DESCRIPTION_FIELDS) gets drivers[i].described = { at, by: 'editor' }; removing its way or its protection high-pass clears it (BB3-4).
// Never a whole-topology marker. Whether an output counts as described is the contracts' topologyDescribed(). Pure.
import { DRIVER_WAYS, driverConfirmed } from '../../contracts/session.js';

// Only an edit of what an EXISTING driver IS marks it (BUG-093 risk: renaming a black-box output "Tweeter" or changing its
// trim or group must never lift its −35 dBFS cap). New drivers (a template, the guide, + speaker) stay unmarked: their
// output mapping is a guess until the user confirms it per output (AD §108 BB3-3) → confirmOutputDescribed().
export const DESCRIPTION_FIELDS = Object.freeze(['way', 'band', 'protectionHpHz', 'protectionConfirmed', 'peMaxW', 'zMinOhm', 'peMaxConfirmed', 'speakerId', 'blackBox']);
const descriptionOf = (d) => JSON.stringify(DESCRIPTION_FIELDS.map((k) => (d[k] === undefined ? null : d[k])));

/** next with markers: changed or new drivers marked, drivers that lost their way or protection HP unmarked. */
export function markEditedDrivers(prev, next, { at = new Date().toISOString(), by = 'editor' } = {}) {
  if (!next || !Array.isArray(next.drivers)) return next;
  const before = new Map((prev?.drivers ?? []).map((d) => [d.id, d]));
  const drivers = next.drivers.map((d) => {
    const p = before.get(d.id);
    const lostWay = !!p && DRIVER_WAYS.includes(p.way) && !DRIVER_WAYS.includes(d.way);
    const lostHp = !!p && typeof p.protectionHpHz === 'number' && typeof d.protectionHpHz !== 'number';
    if (lostWay || lostHp) { const { described, ...rest } = d; void described; return rest; }
    if (!p) { const { described, ...rest } = d; void described; return rest; }   // BB3-3: new = not confirmed yet
    if (descriptionOf(p) === descriptionOf(d)) return p.described && !d.described ? { ...d, described: p.described } : d;
    return { ...d, described: { at, by } };
  });
  return { ...next, drivers };
}

/** BB3-3: the user confirmed output `out`'s mapping in the editor → every driver on it marked (a copy). */
export function confirmOutputDescribed(topology, out, { at = new Date().toISOString(), by = 'editor' } = {}) {
  return { ...topology, drivers: (topology?.drivers ?? []).map((d) => (d.out === out ? { ...d, described: { at, by } } : d)) };
}

/**
 * What is still missing per output for it to count as described (mirrors topologyDescribed's rule):
 * → { [out]: [{ driverId, missing: 'way' | 'protection' | 'full-unprotected' | 'marker' }] }; an output with an empty list is described.
 */
export function describedGaps(topology, identity = null, now) {
  const out = {};
  for (const d of topology?.drivers ?? []) {
    const list = out[d.out] ?? (out[d.out] = []);
    const protOk = driverConfirmed(d, 'protection', identity, now);
    const needsProt = d.way === 'high' || typeof d.protectionHpHz === 'number';
    if (!DRIVER_WAYS.includes(d.way)) list.push({ driverId: d.id, missing: 'way' });
    else if (needsProt && !protOk) list.push({ driverId: d.id, missing: 'protection' });
    const markerOk = !!d.described && typeof d.described.at === 'string' && Number.isFinite(Date.parse(d.described.at)) && typeof d.described.by === 'string' && d.described.by.length > 0;
    // ux-spec v1.135 (c) / AD: a full-range driver without a confirmed HP is told to confirm the HP (or stay capped + HF-checked)
    if (!markerOk && !protOk && !driverConfirmed(d, 'power', identity, now)) list.push({ driverId: d.id, missing: d.way === 'full' ? 'full-unprotected' : 'marker' });
  }
  return out;
}

// ux-spec v1.135 §9.0: the row line of an output that isn't described yet, with what is missing per driver
export const GAP_TEXT = Object.freeze({
  lead: 'at most −35 dBFS until described',
  way: (who) => `${who}: choose what it is (sub, full range, 2-way …)`,
  protection: (who) => `${who}: confirm its protection high-pass from the data sheet`,
  'full-unprotected': (who) => `${who}: confirm its protection high-pass from the data sheet, or einmessen keeps it at −35 dBFS and checks that it isn't a bare tweeter`,
  marker: (who) => `${who}: check its settings and confirm the description`,
});
const GAP_ORDER = ['way', 'protection', 'full-unprotected', 'marker'];

/**
 * The line for a speaker card: null when every output of its drivers is described. drivers in card order; wayLabel(d)
 * names a driver inside a multi-way card (single-driver cards use the driver name). → { text, parts: [{ driverId, missing, text }] }
 */
export function gapLine(drivers, gaps, wayLabel = null) {
  const parts = [];
  const multi = drivers.length > 1;
  for (const d of drivers) {
    const g = (gaps[d.out] || []).filter((x) => x.driverId === d.id);
    if (!g.length) continue;
    const who = multi && wayLabel && wayLabel(d) ? wayLabel(d) : d.name;
    // one gap per driver: the first in the fix order (a missing way first, then the HP, then the confirmation)
    const m = GAP_ORDER.find((k) => g.some((x) => x.missing === k));
    parts.push({ driverId: d.id, missing: m, text: GAP_TEXT[m](who) });
  }
  // an output can also be capped by a driver on it outside this card: still say so, without a part to click
  const capped = drivers.some((d) => (gaps[d.out] || []).length > 0);
  if (!capped) return null;
  return { text: [GAP_TEXT.lead, ...parts.map((p) => p.text)].join(' · '), parts };
}
