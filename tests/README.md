# einmessen tests

Strategy, test IDs, tolerances and the REVIEW gate: [`docs/test-plan.md`](../docs/test-plan.md).

## Run

```bash
cd ~/hacks/einmessen
nix shell nixpkgs#nodejs --command node tests/run.js            # all tiers
nix shell nixpkgs#nodejs --command node tests/run.js static     # node --check + Python syntax
nix shell nixpkgs#nodejs --command node tests/run.js unit sim   # node:test, tests/unit + tests/sim
nix shell nixpkgs#nodejs --command node tests/run.js py         # unittest, tests/py (native numpy)
```

- Node v24 from nixpkgs, no npm, no dependencies (`node:test`, `node:assert`). A single file also runs alone:
  `node tests/unit/lib-harness.test.js`.
- Python tiers run through `nix develop ~/hacks/rew-api --command python3` (numpy/scipy). To avoid `nix develop` on
  every run, set `EINMESSEN_PYTHON=/path/to/python3` (one with numpy and scipy).
- Exit code is 0 only if every selected tier passed. Paste the full summary into reports, not a paraphrase.

## Fixtures (once, and after the rew-api data changes)

```bash
nix develop ~/hacks/rew-api --command python3 -I -B tests/fixtures/make_fixtures.py < /dev/null
```

Writes `tests/fixtures/rew/` (≈ 54 MB, not committed, see `.gitignore`) and `tests/fixtures/private/7161942.txt` (the UMIK-1 cal, git-ignored, AD S-4): REW IRs of the new seat (`new/`, 7 positions) and the
old seat (`old/`, 8 positions, roll-off model source) as float32 LE + `manifest.json`, the reference WAVs in use (`ref/`), and the rew-api golden output for EA and EA0 (`golden_*.npz/.json`, regenerated from
`design_fir.design()`/`to_fir()`; the JSON records how far the in-use WAVs deviate: currently ≤ 4e-8 relative, i.e. float32
rounding, so the WAVs are current). The script reads the rew-api cache files only; it never talks to REW or REAPER.

Tests that need missing fixtures are **skipped with a reason**. A REVIEW gate run must show zero skips.

## Layout

| Path | Tier | Contents |
|---|---|---|
| `run.js` | — | tier runner |
| `lib/` | — | isomorphic (Node + browser) helpers: `rng.js` (seeded mulberry32, gaussian), `signal.js` (FFT, convolution, dB, RMS), `approx.js` (tolerance asserts), `sim-room.js` (simulated room with known truth: fractional-delay IRs, reflections, decay tails, mic clock drift, noise, clipping, dropouts), `fixtures.js` (REW fixture loader) |
| `unit/**/*.test.js` | T1 | pure JS functions (`unit/engine/` worker-engine, `unit/store/`, `unit/ui/` worker-ui) |
| `sim/*.test.js` | T2 | engine against simulated rooms with known truth |
| `py/test_*.py`, `py/unit/` (worker-design), `py/validation/` (QE) | T3 | Python design modules, native numpy. Each directory is discovered on its own (no `__init__.py`); module names must be unique. `py/helpers.py` puts `src/design/py` on `sys.path` (`import einmessen_design`) and loads fixtures |
| `browser/runner.html` | T4 | in-browser tests (Pyodide parity, sim-mode checks): `http://127.0.0.1:8765/tests/browser/runner.html?suite=lib`; results in `window.__testResults` (read with Playwright `browser_evaluate`). Register suites in `SUITES`; test files use `browser/harness.js` (`test(name, fn, {skip})`). Never opens an audio device. |
| `fixtures/` | — | `make_fixtures.py`, small committed fixtures; `rew/` generated |
| `reports/` | — | generated reports (not committed) |

## Rules for test code

- Deterministic: seeded randomness only (`lib/rng.js`, `np.random.default_rng(seed)`), no wall-clock dependence.
- Truth comes from `tests/lib` or analytic formulas, never from the code under test.
- Every tolerance cites its source (test-plan ID, engine-spec section, METHOD.md section).
- No audio output from any automated test. Live tests (T5) are run only by the quality-engineer under D-007
  (test plan §5).
- `tests/lib` must stay isomorphic: no `node:` imports except behind the `isNode` guard in `fixtures.js`.

## Browser tests: which server

- Sim-mode E2E and the browser runner: `python3 -I tests/serve.py` → `http://127.0.0.1:8766/` (repo root, `Cache-Control: no-store`).
  The shared server on :8765 sends no cache headers, so Chrome serves stale ES modules after edits. :8766 also has its own
  IndexedDB, so test sessions don't mix with others.
- Live tests only on `http://localhost:8765/` with `?audio=live`, after the preflight (test-plan §5.2 item 0).
- Take `/tmp/einmessen-browser.lock` before using the shared Playwright browser and remove it afterwards (CLAUDE.md).

## Engine simulation acceptance

`tests/sim/engine-acceptance.test.js`: engine-spec S1, S2, S3, S5a, S6 (todo until the arrival-spread defect is fixed), S11, S16,
Q-SLIP, Q-SENS against `src/engine/analysis.js`, with truth from `tests/lib/sim-room.js`. Takes about 20 s.

## Replayable E2E (tier `e2e`, not part of `all`)

```bash
python3 -I tests/serve.py &                                     # http://127.0.0.1:8766, no-store
nix shell nixpkgs#nodejs --command node tests/run.js e2e
```

Python Playwright (`python3Packages.playwright`) and Chromium (`playwright-driver.browsers`) come from nixpkgs: no npm, and
offline at run time once the nix store has them (first `nix build` fetches about 600 MB). Every `tests/e2e/*.py` runs in a fresh
headless profile with `--mute-audio` and fake media devices, loads the app only with `?audio=sim`, and asserts the
"Simulated room (no sound)" indicator before each step. Clicks are real mouse clicks (unlike the manual MCP passes, which used
DOM `.click()` for buttons). `tests/e2e/main_flow.py`: load (no foreign requests) → session → open audio → safety checklist →
measure 3 positions → Esc during a run → design → export download (zip, meta, cut-only) → console errors.
