// QE live finding (4), 2026-12-24: the owner must find the agent's Chrome window at a glance. Display only: the title and
// the top-bar badge never influence audio, arming or any decision. `?agent=1` is set by agents in their own URL; it is a
// label, not a mode (nothing branches on it, nor on navigator.webdriver).

/** Window title: LIVE for real audio (?audio=live), "agent session" for ?agent=1, "playing" + dot while output plays. */
export function pageTitle({ playing = false, live = false, agent = false } = {}) {
  const name = `einmessen${live ? ' LIVE' : ''}${agent ? ' — agent session' : ''}`;
  return playing ? `● ${name} — playing` : name;
}

/** Top-bar badge text, or null: shown for real audio and/or an agent session. */
export function sessionBadge({ live = false, agent = false } = {}) {
  if (!live && !agent) return null;
  return live && agent ? 'LIVE — agent session' : live ? 'LIVE' : 'agent session';
}
