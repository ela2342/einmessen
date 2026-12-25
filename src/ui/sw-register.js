// Offline service worker registration (owner-approved, GitHub Pages only). Registers ./sw.js (scope = the app's
// folder) ONLY when the built site's version.json says "sw": true — never under tests/serve.py (the owner's live page
// :8765, the QE's test servers), whose version.json never carries it (a SW there would serve stale code past no-store).
// AD SW-1: never on a loopback origin either (localhost, 127.x, ::1, *.localhost) — a built site previewed locally
// must not leave a worker that later serves cached code on that origin (e.g. the owner's live page on :8765).
// No update UI, no skipWaiting/claim (the worker itself): a new version takes over once every tab has closed. Never throws.
import { builtWithServiceWorker } from './version.js';

export const SW_URL = new URL('../../sw.js', import.meta.url).href;

/** Loopback hostnames (AD SW-1): localhost, *.localhost, 127.0.0.0/8, ::1 (with or without brackets), 0.0.0.0. */
export function isLoopbackHost(hostname) {
  const h = String(hostname ?? '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  return h === 'localhost' || h.endsWith('.localhost') || /^127(\.\d{1,3}){3}$/.test(h) || h === '::1' || h === '0:0:0:0:0:0:0:1' || h === '0.0.0.0';
}

/** deps (tests): { navigator, location, builtWithServiceWorker } → 'registered' | 'skipped' | 'loopback' | 'unsupported' | 'failed'. */
export async function registerServiceWorker(deps = {}) {
  try {
    const nav = deps.navigator ?? globalThis.navigator;
    const loc = deps.location ?? globalThis.location;
    if (isLoopbackHost(loc?.hostname)) return 'loopback';
    if (!(await (deps.builtWithServiceWorker ?? builtWithServiceWorker)())) return 'skipped';
    if (!nav?.serviceWorker?.register) return 'unsupported';
    await nav.serviceWorker.register(SW_URL, { updateViaCache: 'none' });
    return 'registered';
  } catch { return 'failed'; }
}
