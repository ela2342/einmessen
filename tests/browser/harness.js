// Minimal in-browser test API (node:test is not available in the browser).
// Results land in window.__testResults; Playwright reads them with browser_evaluate.
const tests = [];
export function test(name, fn, opts = {}) { tests.push({ name, fn, ...opts }); }

export async function runAll(label) {
  const R = { label, done: false, pass: 0, fail: 0, skip: 0, results: [], ua: navigator.userAgent, started: new Date().toISOString() };
  window.__testResults = R;
  for (const t of tests) {
    const t0 = performance.now(), r = { name: t.name };
    try {
      const skip = typeof t.skip === 'function' ? await t.skip() : t.skip;
      if (skip) { r.status = 'skip'; r.reason = String(skip); R.skip++; }
      else { const info = await t.fn(); r.status = 'pass'; if (info !== undefined) r.info = info; R.pass++; }
    } catch (e) { r.status = 'fail'; r.error = String(e?.stack ?? e); R.fail++; }
    r.ms = Math.round(performance.now() - t0);
    R.results.push(r);
    render(R);
  }
  R.done = true; render(R);
  return R;
}

function render(R) {
  const el = document.getElementById('out'); if (!el) return;
  el.textContent = `${R.label}: ${R.pass} pass, ${R.fail} fail, ${R.skip} skip${R.done ? ' (done)' : ' …'}\n\n` +
    R.results.map((r) => `${r.status.toUpperCase().padEnd(5)} ${r.name} (${r.ms} ms)${r.reason ? ' — ' + r.reason : ''}${r.error ? '\n      ' + r.error : ''}${r.info ? '\n      ' + JSON.stringify(r.info) : ''}`).join('\n');
}
