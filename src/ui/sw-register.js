// Offline service worker registration (owner-approved, GitHub Pages only). Registers ./sw.js (scope = the app's
// folder) ONLY when the built site's version.json says "sw": true — never under tests/serve.py (the owner's live page
// :8765, the QE's test servers), whose version.json never carries it (a SW there would serve stale code past no-store).
// No update UI, no skipWaiting/claim (the worker itself): a new version takes over once every tab has closed. Never throws.
import { builtWithServiceWorker } from './version.js';

export const SW_URL = new URL('../../sw.js', import.meta.url).href;

/** deps (tests): { navigator, builtWithServiceWorker } → 'registered' | 'skipped' | 'unsupported' | 'failed'. */
export async function registerServiceWorker(deps = {}) {
  try {
    const nav = deps.navigator ?? globalThis.navigator;
    if (!(await (deps.builtWithServiceWorker ?? builtWithServiceWorker)())) return 'skipped';
    if (!nav?.serviceWorker?.register) return 'unsupported';
    await nav.serviceWorker.register(SW_URL, { updateViaCache: 'none' });
    return 'registered';
  } catch { return 'failed'; }
}
