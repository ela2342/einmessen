/* Design worker (classic worker, architecture §4.1): loads Pyodide + numpy, mounts einmessen_design into the
 * Pyodide FS, and forwards calls to py/pyodide_entry.py. No design logic here.
 *
 * in : { id, op: 'init', config: { localUrl, missing, packages, fsRoot, files, baseUrl } }
 *      { id, op: 'call', json, arrays }                  arrays: TypedArray[] (transferred by the client)
 * out: { type: 'status', status, source?, detail? }      status: loading-runtime | loading-packages | ready | running | error
 *      { id, ok: true, json, arrays }                     arrays: TypedArray[] (transferred)
 *      { id, ok: false, error }
 */
'use strict';

let py = null;          // pyodide instance
let entry = null;       // PyProxy of the pyodide_entry module
let initPromise = null;

function status(s, extra) { self.postMessage(Object.assign({ type: 'status', status: s }, extra || {})); }

function tryImport(url) {
  try { self.importScripts(url + 'pyodide.js'); return typeof self.loadPyodide === 'function'; } catch (e) { return false; }
}

async function init(cfg) {
  status('loading-runtime');
  const source = 'local', indexURL = cfg.localUrl;                  // vendor/pyodide/ only: nothing from another origin
  if (!tryImport(cfg.localUrl)) throw new Error(cfg.missing || 'Pyodide not available: vendor/pyodide/ is missing (run src/design/tools/fetch-pyodide.sh)');
  status('loading-runtime', { source, indexURL });
  py = await self.loadPyodide({ indexURL });
  status('loading-packages', { source });
  await py.loadPackage(cfg.packages);
  // Mount the package files, mirroring the repo layout below fsRoot.
  const texts = await Promise.all(cfg.files.map(async (f) => {
    const r = await fetch(new URL(f, cfg.baseUrl));
    if (!r.ok) throw new Error(`fetch ${f}: HTTP ${r.status}`);
    return [f, await r.text()];
  }));
  for (const [f, text] of texts) {
    const path = cfg.fsRoot + f;
    py.FS.mkdirTree(path.slice(0, path.lastIndexOf('/')));
    py.FS.writeFile(path, text);
  }
  py.runPython(`import sys\nsys.path.insert(0, ${JSON.stringify(cfg.fsRoot + 'py')})`);
  entry = py.pyimport('pyodide_entry');
  const version = entry.version();
  status('ready', { source, version, pyodideVersion: py.version });
  return { source, version, pyodideVersion: py.version };
}

function callPython(json, arrays) {
  const res = entry.call(json, arrays);                 // Python tuple (json_str, [ndarray…])
  try {
    const outJson = res.get(0);
    const list = res.get(1);
    const out = [];
    try {
      for (let i = 0; i < list.length; i++) {
        const a = list.get(i);
        try {
          const buf = a.getBuffer();
          try { out.push(buf.data.slice()); } finally { buf.release(); }   // own copy, then free the WASM view
        } finally { a.destroy(); }
      }
    } finally { list.destroy(); }
    return { json: outJson, arrays: out };
  } finally { res.destroy(); }
}

self.onmessage = async (ev) => {
  const { id, op } = ev.data;
  try {
    if (op === 'init') {
      if (!initPromise) initPromise = init(ev.data.config);
      const info = await initPromise;
      self.postMessage({ id, ok: true, json: JSON.stringify(info), arrays: [] });
      return;
    }
    if (op === 'call') {
      if (!entry) throw new Error('worker not initialised');
      status('running');
      let r;
      try { r = callPython(ev.data.json, ev.data.arrays); } finally { status('ready'); }
      self.postMessage({ id, ok: true, json: r.json, arrays: r.arrays }, r.arrays.map((a) => a.buffer));
      return;
    }
    throw new Error(`unknown op ${op}`);
  } catch (e) {
    if (op === 'init') status('error', { detail: String(e && e.message || e) });
    self.postMessage({ id, ok: false, error: String((e && e.stack) || e) });
  }
};
