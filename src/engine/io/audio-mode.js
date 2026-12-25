// Audio mode from the page URL (architecture §3.1/§11.3, AD §17): a fail-safe against accidental live sound, not a
// security boundary. `?audio=live` → WebAudio adapter, `?audio=sim` → sim adapter, anything else → NO audio adapter.
// `?audio=loopback` (QE test mode, BUG-102): the real WebAudio adapter whose output feeds an in-browser simulated room
// (io/loopback-room.js) instead of a device; nothing can reach a speaker (sinkId { type: 'none' }, destination never
// connected). Never on the live page's port 8765 (the owner's frozen live build): there it reads as 'off'.
// The mode is read ONCE at module load (no setter, no storage, no session flag; history.pushState can't switch it).
// In Node (no window) the mode is 'node': the sim adapter is allowed (tests), the WebAudio adapter never.

import { SafetyError } from './safety-error.js';

/** The live page's port: loopback is refused there (the owner's frozen live build, D-007 rig sessions). */
export const LIVE_PAGE_PORT = '8765';

/**
 * Parse a location.search string. Exactly one `audio` parameter with the exact value 'live', 'sim' or 'loopback'
 * (case-sensitive, no whitespace, no NUL); missing, empty, repeated or other values → 'off'. A fragment (#…) is never
 * read. 'loopback' only when `port` (location.port) is not the live page's port 8765, else 'off'.
 */
export function audioModeFromSearch(search, port = '') {
  if (typeof search !== 'string') return 'off';
  const q = search.split('#')[0];
  let values;
  try { values = new URLSearchParams(q.startsWith('?') ? q.slice(1) : q).getAll('audio'); } catch { return 'off'; }
  if (values.length !== 1) return 'off';
  if (values[0] === 'loopback') return String(port ?? '') === LIVE_PAGE_PORT ? 'off' : 'loopback';
  return values[0] === 'live' || values[0] === 'sim' ? values[0] : 'off';
}

const IS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
const BOOT_MODE = IS_BROWSER ? audioModeFromSearch(globalThis.location?.search ?? '', globalThis.location?.port ?? '') : 'node';

/** The mode captured at module load: 'live' | 'sim' | 'loopback' | 'off' (browser) or 'node'. */
export const audioMode = () => BOOT_MODE;

/** Pure decision (testable): may an adapter of `kind` be created/opened in `mode`? */
export function adapterAllowed(kind, mode) {
  if (kind === 'webaudio') return mode === 'live' || mode === 'loopback';   // loopback: no device output (sinkId none)
  if (kind === 'sim') return mode === 'sim' || mode === 'node';
  return false;
}

/** Throws SafetyError('audio-mode') unless `kind` is allowed in the boot mode. Call as the FIRST statement. */
export function assertAdapterAllowed(kind, mode = BOOT_MODE) {
  if (!adapterAllowed(kind, mode)) {
    const hint = mode === 'off' ? 'no audio parameter: audio is off' : `the page runs with audio=${mode}`;
    throw new SafetyError('audio-mode', `${kind} adapter refused: ${hint} (WebAudio needs ?audio=live or ?audio=loopback, sim needs ?audio=sim)`);
  }
}
