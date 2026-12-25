// US-022 gap 3 / ux-spec §12.7 readout row: during a ladder, one chip per driver with its current coherent level
// (`Main L ≈ 72 dB SPL · 28 dB above room`). Pure, display only. The values come from the ladder's onRamp checks
// (coherentDbfs, the room's in-band level); dB SPL uses the same rule as the engine's target stop (coherent level +
// splCalibration().offsetDb, only in the loudness 'spl' mode), otherwise dBFS.

const r0 = (v) => String(Math.round(v)).replace('-', '−');

/** { coherentDbfs, ambientInBandDbfs } of one onRamp check → the row's `now` ({ coherentDbfs, marginDb }) or null. */
export function chipNow(rp) {
  if (!rp || !Number.isFinite(rp.coherentDbfs)) return null;
  const marginDb = Number.isFinite(rp.ambientInBandDbfs) ? rp.coherentDbfs - rp.ambientInBandDbfs : null;
  return { coherentDbfs: rp.coherentDbfs, marginDb };
}

/**
 * driverChips({ ladder, channels, splOffsetDb }) → [{ out, name, text, tipValue, heard }] while the ladder runs, else [].
 * splOffsetDb: the raw offset (dB SPL = dBFS + offset) when the loudness mode is 'spl', else null (→ dBFS).
 * ux-spec v1.133 §12.7: a driver the ladder hasn't heard yet gets a muted `Sub · not heard yet` chip.
 */
export function driverChips({ ladder, channels = [], splOffsetDb = null }) {
  if (!ladder || ladder.phase !== 'running' || !ladder.rows) return [];
  const out = [];
  for (const [o, row] of Object.entries(ladder.rows)) {
    const ch = channels.find((c) => String(c.out) === String(o));
    const name = (ch && ch.name) || `out ${o}`;
    const now = row && row.now;
    if (!now || !Number.isFinite(now.coherentDbfs)) { out.push({ out: Number(o), name, text: `${name} · not heard yet`, tipValue: `${name} · not heard yet`, heard: false }); continue; }
    const level = Number.isFinite(splOffsetDb) ? `≈ ${r0(now.coherentDbfs + splOffsetDb)} dB SPL` : `${r0(now.coherentDbfs)} dBFS`;
    const margin = Number.isFinite(now.marginDb) ? ` · ${r0(now.marginDb)} dB above room` : '';
    const text = `${name} ${level}${margin}`;
    out.push({ out: Number(o), name, text, tipValue: `${text} (coherent level in ${name}'s band, measured now)`, heard: true });
  }
  return out;
}
