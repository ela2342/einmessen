// Architecture §6 provenance: the ONE definition of the app version (the CM bumps it per release) and the code version,
// read once from /version.json (served by tests/serve.py at request time: { commit, dirty }; no build step, no committed
// generated file). Absent or unreadable → { gitCommit: null, gitDirty: null }. Never throws.
export const APP_VERSION = '0.1.0';

let cached = null;
export function gitInfo(fetchFn = (typeof fetch === 'function' ? fetch : null)) {
  if (!cached) {
    cached = (async () => {
      const none = { gitCommit: null, gitDirty: null };
      if (!fetchFn) return none;
      try {
        const r = await fetchFn('/version.json', { cache: 'no-store' });
        if (!r || !r.ok) return none;
        const v = await r.json();
        return v && typeof v.commit === 'string' && v.commit ? { gitCommit: v.commit, gitDirty: typeof v.dirty === 'boolean' ? v.dirty : null } : none;
      } catch { return none; }
    })();
  }
  return cached;
}
/** Test hook: forget the cached value. */
export function resetGitInfo() { cached = null; }
