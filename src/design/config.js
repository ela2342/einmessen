// Design-worker configuration (architecture §4.1). Pure constants; no DOM, no Worker at module top level.

export const PYODIDE_VERSION = '0.27.2';
// The vendored copy ONLY (fetched and verified against the committed manifest by src/design/tools/fetch-pyodide.sh;
// no CDN at runtime, AD A-11, owner 2026-12-25): the page never loads code from another origin.
export const PYODIDE_LOCAL_URL = new URL('../../vendor/pyodide/', import.meta.url).href;
export const PYODIDE_MISSING = `The filter calculator (Pyodide ${PYODIDE_VERSION}) is not installed: vendor/pyodide/ is missing. Run src/design/tools/fetch-pyodide.sh once (it downloads and verifies the pinned files), then reload.`;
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
