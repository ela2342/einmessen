// Live preflight, the PAGE half (test-plan §5.2 item 0, AD §17; the shell half is tests/live/preflight.sh). READ-ONLY: it
// reads state and changes nothing (no click, no store write, no audio call). Paste the function into a playwright-mcp
// browser_evaluate on the owner's :8765 tab; every item must be PASS, any FAIL = NO-GO (no sound).
//
//   AD SW-1 (c), worker-live 2026-12-25: no service worker may be registered on the live page's origin (a cached build would
//   play instead of the one that was checked). sw-register refuses loopback origins; this is the belt to those braces.
async () => {
  const out = [];
  const item = (name, ok, detail = '') => out.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  item('origin is http://localhost:8765', location.origin === 'http://localhost:8765', location.origin);
  item('live audio only via the explicit ?audio=live', new URLSearchParams(location.search).get('audio') === 'live', location.search);
  const regs = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistrations() : [];
  item('no service worker registered on this origin', regs.length === 0,
    regs.length ? `${regs.length} registered (${regs.map((r) => r.scope).join(', ')}): unregister it before any sound` : '');
  item('no page controlled by a service worker', !(navigator.serviceWorker && navigator.serviceWorker.controller));
  let g = null;
  try { g = (await import('/src/ui/context.js')).store.get().audio?.governor ?? null; } catch (e) { item('app context readable', false, String(e)); }
  if (g) {
    item("safety policy kind is 'strict'", g.policy === 'strict', String(g.policy));
    item('hard cap reported by the engine', Number.isFinite(g.capDbfs), String(g.capDbfs));
  }
  // D-068 route pin (agent runs only): report the opened output's identity; tests/live/route_pin.py compares it with the
  // owner's approved route from git-ignored local data. Read-only: nothing here selects or opens a device.
  try {
    const st = (await import('/src/ui/context.js')).store.get(), a = st.audio || {};
    const id = a.selected?.outputId ?? null, dev = (a.devices?.outputs || []).find((x) => x.id === id);
    out.push('ROUTE ' + JSON.stringify({ status: a.status ?? null, deviceId: id, label: dev?.label ?? st.session?.setup?.outputLabel ?? null,
      maxOutChannels: a.openInfo?.maxOutChannels ?? null }));
  } catch (e) { item('output identity readable (route pin)', false, String(e)); }
  return out.join('\n');
}
