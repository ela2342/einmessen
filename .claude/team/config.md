# einmessen — Team Configuration

Protocol: `~/mobile/gabriela-bogk/team-protocol/orchestration.md` (global). This file parameterises it.

## Work Management
- **Backend:** repo-local
- **State directory:** `docs/project/` (`user-stories.md`, `status.md`, `decisions.md`, `defects.md`)

## Phases
- DECOMPOSE, PLAN, IMPLEMENT, TEST, REVIEW
- deploy-verify: **disabled** (no deployment target; the app runs locally in the browser)

## Git Workflow
- **The CM does not run tests (owner, 2026-12-25):** the branch owner tests its own commit on a clean checkout (`tests/test_hash.sh`), merges main into its branch and tests that exact hash before main; the CM only checks the report, fast-forwards main (`--ff-only`) and pushes, so the commit that lands is exactly the commit that was tested. Workers commit (WIP) and merge main into their OWN lane themselves, only in their own worktree; they never touch main, other lanes or the remote, and never force, reset or rebase. The CM creates branches and worktrees, does the `--ff-only` of main to a tested hash, the push scan and the push ("CM just orchestrates").
- **Commit regularly and autonomously (D-027, supersedes D-008):** the Change Manager (`change-manager`) commits after every verified
  work package, local only until the GitHub remote exists. No rebase/amend/force. Never commit `local/`, `vendor/pyodide/`,
  `tests/fixtures/private/`, `tests/fixtures/rew/`, `tests/reports/`.
- Later: conventional commits `type(scope): description`; scopes: engine, design, ui, audio, docs, team, test, contracts, store, e2e.
  Co-author line per the system attribution reminder.
- Remote: `git@github.com:ela2342/einmessen.git` (the repo still has to be created on GitHub, see status.md).

## Roles

Lean roster for a greenfield single-repo project (protocol scope adapted; rationale in D-009).

### Core (session-scoped)
| Role | Agent name | Category | Notes |
|------|-----------|----------|-------|
| Project Manager | project-manager | Coordination | Owns `docs/project/*` except decisions.md |
| Architect | architect | Advisory | Module boundaries, data flow, engine ↔ DSP ↔ UI interfaces |
| Audio Engineer | audio-engineer | Advisory | **Domain specialist.** Measurement and filter method (`../rew-api/design/METHOD.md`), audio safety |
| UX Specialist | ux-specialist | Advisory | Flows, information density for engineers, tooltips, visual design |
| Quality Engineer | quality-engineer | Quality | Test plans, simulation tests, Playwright E2E, defect filing |
| Advocatus Diaboli | advocatus-diaboli | Challenge | Challenges architecture and non-obvious decisions |
| Change Manager | change-manager | Git | Commits per D-027 (now: workers commit their own lanes); the only writer of main and the remote; runs no tests and does not commit for workers: creates branches and worktrees, checks the branch owner's report (naming the tested hash), fast-forwards main (`--ff-only`), runs the push scan and pushes |

### Workers (task-scoped)
| Agent name | Scope |
|-----------|-------|
| worker-engine | `src/engine/` — measurement engine (stimulus, capture, separation, drift, TF, SNR/coherence) |
| worker-design | `src/design/` — Python (Pyodide) filter design pipeline |
| worker-ui | `src/ui/`, `index.html`, `src/styles/` — SPA shell, views, plots |

Parallel workers only on strictly disjoint file sets (L-039: no worktree isolation).
**Binding file ownership (incl. tests):** `docs/architecture.md` §2. Tests: worker-engine `tests/unit/engine/`,
worker-design `tests/py/unit/`, worker-ui `tests/unit/store/` + `tests/unit/ui/`; QE: runner, `tests/py/validation/`, sim/E2E, `tests/fixtures/`.

### Not staffed (with rationale)
- Security Specialist: local app with no server, secrets or network services. Re-evaluate for the mugge adapter (F-037).
- Technical Writer: workers document their modules; the Architect checks consistency.

## Validation Rules
- Static: `node --check` for all JS; Python syntax check (`python3 -m py_compile`) for the Pyodide modules
- Unit/simulation: `node tests/*.test.js` (no network, deterministic seeds); DSP against simulated rooms with known truth
- E2E: Playwright against `http://localhost:8765/` (static server, 127.0.0.1)
- **Audio safety in autonomous tests (D-007): only pink noise, at most −35 dBFS RMS per channel, channels 1–3.** D-056 raises the cap to −20 dBFS RMS once its re-derivation, AD review and implementation have landed.
  No sweeps, sines or other signals. The REAPER/REW state is never changed.
