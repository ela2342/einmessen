// Architecture §6 provenance: the ONE definition of the app version (the CM bumps it per release) and the code version,
// read once from version.json next to index.html (tests/serve.py generates it at request time: { commit, dirty }; the
// GitHub Pages build writes a static one, plus "sw": true). Relative to this module, so it works under a path prefix
// such as /einmessen/. Absent or unreadable → { gitCommit: null, gitDirty: null }. Never throws.
export const APP_VERSION = '0.1.0';
export const VERSION_URL = new URL('../../version.json', import.meta.url).href;

let raw = null;
function versionJson(fetchFn) {
  if (!raw) {
    raw = (async () => {
      if (!fetchFn) return null;
      try {
        const r = await fetchFn(VERSION_URL, { cache: 'no-store' });
        if (!r || !r.ok) return null;
        const v = await r.json();
        return v && typeof v === 'object' ? v : null;
      } catch { return null; }
    })();
  }
  return raw;
}

/** { gitCommit, gitDirty } (exports record exactly these two; nothing else is added here). */
export async function gitInfo(fetchFn = (typeof fetch === 'function' ? fetch : null)) {
  const v = await versionJson(fetchFn);
  return v && typeof v.commit === 'string' && v.commit ? { gitCommit: v.commit, gitDirty: typeof v.dirty === 'boolean' ? v.dirty : null } : { gitCommit: null, gitDirty: null };
}

/** true only on the built GitHub Pages site: its version.json says "sw": true (tests/serve.py never does). */
export async function builtWithServiceWorker(fetchFn = (typeof fetch === 'function' ? fetch : null)) {
  const v = await versionJson(fetchFn);
  return !!v && v.sw === true && typeof v.commit === 'string' && /^[0-9a-f]{40}$/.test(v.commit);
}

/** Test hook: forget the cached value. */
export function resetGitInfo() { raw = null; }
