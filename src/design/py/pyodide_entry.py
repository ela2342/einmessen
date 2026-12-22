"""Pyodide glue ONLY (architecture §4.1): JsProxy → ndarray in, ndarray list out. All logic is in einmessen_design.

worker.js calls  entry.call(meta_json: str, arrays: JS Array of TypedArrays)  and receives a Python tuple
(json_str, [ndarray…]); it copies each ndarray out via getBuffer() (C-contiguous is guaranteed by api.encode).
"""
import numpy as np

import einmessen_design
from einmessen_design import api


def _to_ndarray(a):
    # TypedArray JsProxy → memoryview (one copy into the WASM heap) → ndarray (no further copy); dtype follows the
    # typed array (Float32Array → float32, Float64Array → float64, Uint8Array → uint8).
    return np.asarray(a.to_py())


def call(meta_json, arrays):
    return api.run_design(meta_json, [_to_ndarray(a) for a in arrays])


def version():
    return einmessen_design.__version__
