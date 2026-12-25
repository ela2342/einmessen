// The dashboard's start button label (team-lead, 149acc4 shot; ux-spec v1.152). Pure.
import { activeMeasurements } from './takes.js';

export const NO_POSITION_LABEL = 'Measure · choose a position first';   // the ▶ comes from StartButton
export const NO_POSITION_WHY = 'Choose a position in the list, then measure it.';

/** "Re-measure" when the position already has an active take, else "Measure". */
export function startVerb(session, measurements, p) {
  if (!p || !session) return 'Measure';
  return Object.values(activeMeasurements(session, measurements || {})).some((m) => m.positionId === p.id) ? 'Re-measure' : 'Measure';
}
