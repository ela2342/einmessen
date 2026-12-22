// Audio mode from the page URL (architecture §3.1/§11.3, AD §17): a fail-safe against accidental live sound, not a
// security boundary. `?audio=live` → WebAudio adapter, `?audio=sim` → sim adapter, anything else → NO audio adapter.
// The mode is read ONCE at module load (no setter, no storage, no session flag; history.pushState can't switch it).
// In Node (no window) the mode is 'node': the sim adapter is allowed (tests), the WebAudio adapter never.

import { SafetyError } from './safety-error.js';

/**
 * Parse a location.search string. Exactly one `audio` parameter with the exact value 'live' or 'sim' (case-sensitive,
 * no whitespace, no NUL); missing, empty, repeated or other values → 'off'. A fragment (#…) is never read.
 */
export function audioModeFromSearch(search) {
  if (typeof search !== 'string') return 'off';
  const q = search.split('#')[0];
  let values;
  try { values = new URLSearchParams(q.startsWith('?') ? q.slice(1) : q).getAll('audio'); } catch { return 'off'; }
  if (values.length !== 1) return 'off';
  return values[0] === 'live' || values[0] === 'sim' ? values[0] : 'off';
}

const IS_BROWSER = typeof window !== 'undefined' && typeof document !== 'undefined';
const BOOT_MODE = IS_BROWSER ? audioModeFromSearch(globalThis.location?.search ?? '') : 'node';

/** The mode captured at module load: 'live' | 'sim' | 'off' (browser) or 'node'. */
export const audioMode = () => BOOT_MODE;

/** Pure decision (testable): may an adapter of `kind` be created/opened in `mode`? */
export function adapterAllowed(kind, mode) {
  if (kind === 'webaudio') return mode === 'live';
  if (kind === 'sim') return mode === 'sim' || mode === 'node';
  return false;
}

/** Throws SafetyError('audio-mode') unless `kind` is allowed in the boot mode. Call as the FIRST statement. */
export function assertAdapterAllowed(kind, mode = BOOT_MODE) {
  if (!adapterAllowed(kind, mode)) {
    const hint = mode === 'off' ? 'no audio parameter: audio is off' : `the page runs with audio=${mode}`;
    throw new SafetyError('audio-mode', `${kind} adapter refused: ${hint} (WebAudio needs ?audio=live, sim needs ?audio=sim)`);
  }
}
