// Design-worker configuration (architecture §4.1). Pure constants; no DOM, no Worker at module top level.

export const PYODIDE_VERSION = '0.27.2';
// Vendored copy (fetched once by src/design/tools/fetch-pyodide.sh; zero network at runtime, AD A-11).
export const PYODIDE_LOCAL_URL = new URL('../../vendor/pyodide/', import.meta.url).href;
// Fallback only, with a visible "online" warning in the UI (status.source === 'cdn').
export const PYODIDE_CDN_URL = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE_VERSION}/full/`;
// einmessen_design needs numpy only (no scipy: smaller and faster to load).
export const PYODIDE_PACKAGES = ['numpy'];

// Files mounted into the Pyodide FS, relative to src/design/ (mirrored under FS_ROOT, so presets.py finds
// ../../presets.json exactly as in CPython).
export const FS_ROOT = '/einmessen/src/design/';
export const PY_FILES = [
  'presets.json',
  'py/pyodide_entry.py',
  ...['__init__', 'api', 'align', 'average', 'correction', 'crossover', 'design', 'fir', 'grid', 'npz_import', 'predict', 'presets', 'bands', 'lowsnr',
    'rolloff', 'smoothing', 'spectra', 'target', 'topology', 'verify'].map((m) => `py/einmessen_design/${m}.py`),
];

export const WORKER_URL = new URL('./worker.js', import.meta.url).href;
export const PRESETS_URL = new URL('./presets.json', import.meta.url).href;
