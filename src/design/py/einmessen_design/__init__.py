"""einmessen filter design (cut-only FIR room correction). Pure numpy; runs unchanged in CPython and Pyodide.

Method reference: rew-api design/METHOD.md; numerical reference: rew-api scripts/design_fir.py.
"""
from .api import run_design
from .design import DESIGN_VERSION, analyse, design, rolloff_model
from .npz_import import import_npz
from .presets import load_presets, preset
from .verify import compare_verify, predict_at, prediction_mask
from .spectra import parse_cal_text

__version__ = DESIGN_VERSION
__all__ = ["compare_verify", "predict_at", "prediction_mask", "run_design", "design", "analyse", "rolloff_model", "import_npz", "preset", "load_presets", "parse_cal_text", "__version__"]
