# Working agreements with the owner

Standing preferences and decisions from the owner that aren't product rules. The product and safety rules are in
`CLAUDE.md`. This file mirrors the team lead's machine-local memory so that a fresh session on another machine
starts with the same agreements. Keep it in step: when the owner states a new standing preference, add it here, quoting
her words, dated.

## Communication
- **Plain text only, never a multiple-choice or blocking question tool** (2026-12-22: "don't prompt me with blocking
  tools, it will be a while. Make progress."; 2026-12-24: "don't use this multiple choice tool if you have questions to
  me. It's blocking, and I am not always there."). Ask in plain text, give a recommendation, and keep working on
  everything that doesn't depend on the answer. While she's away, collect open questions in `docs/project/status.md`.
- **Write for a smart 18-year-old** (D-054, 2026-12-23: "No gatekeeping by jargon allowed."). That covers every text,
  the product's UI and the team's messages to her alike: each term and value is explained, including where the number
  comes from.
- **No manual checks by the owner** (2026-12-25: "I do not want to do this manually for you. Build a rig for comparison,
  don't change and ship the whole app for this."). Never ask her to read meters or compare tools by hand. Build a test
  rig instead, and run it in parallel so it blocks nothing ("Have the whole workstream done in a way that runs in
  parallel with everything else and doesn't block anything.").
- **Before handing her a build, the team lead looks at screenshots of every main view** (2026-12-25).

## Scope and features
- **No features without her** (2026-12-25: "Do not randomly introduce features without consulting with me."). Anything
  she didn't ask for (timers, re-confirmations, auto-stops, refusals, dialogs) is a labelled proposal in status.md, not a
  build.
- **Rejected features are deleted completely, never just "shelved"** (2026-12-25: "Not 'marked as shelved'. I want it
  gone."). Rejected on 2026-12-25:
  - the 10-min idle auto-disarm;
  - the 60-min re-confirm;
  - the live-TF 10-min stop and its warning;
  - the 2-min Extend click;
  - the 10-min sequence-attestation lapse (it is now session-long);
  - the ladder's 30-min staleness;
  - the REAPER watch mode;
  - Touch ID / WebAuthn;
  - the "Verify against REW…" button (2026-12-25: "That should not be there.");
  - the team-added ladder stops 'unexpected-speaker', 'sudden-onset', 'noisy-room', 'chain-gain-changed', 'ladder-nonlinear', 'joint-nonlinear', 'hf-only-output', 'hf-only-unverified' and 'sub-unverified' (2026-12-25: "Every single one of these rules is a failure to deliver a measurement under pressure in a real life situation."). Kept: 'ladder-loud', 'ladder-peak', 'ladder-no-signal', and the engine caps, the ramp, the watchdog, the gate and STOP.
- **The feature freeze (2026-12-25)** holds until the basic flow works live: a correct SPL, a ladder over all speakers,
  P1–P3, design and export. Allowed meanwhile: defect fixes (named by her: BUG-101, BUG-102, BUG-098 SPL on the gauge, BUG-100 the visible weighting switch), the timer removals, loopback mode, the D-064 overrides
  ('level-cap', 'black-box-cap'), and anything she asks for herself (GitHub Pages and offline: D-066; the 5 Hz SPL
  readout; the SPL comparison rig).
- **She is the operator; don't build defences against her** (2026-12-25: "I will not randomly do things with the PA without aligning with you. Stop overcomplicating this. You have done enough damage this way."). Values she provides about her own rig (e.g. local/output-profiles.json) are trusted; no extra range checks, confirmations or displays around them. Safety work targets agent automation and product defects, not the owner's own deliberate configuration. The engine's own hard caps, ramps, watchdog and gate stay: they guard against product defects, not against her.
- **The AD finds wrong assumptions; it doesn't make safety rules** (2026-12-25: "Their job is to detect incorrect
  assumptions, not to produce bullshit safety rules."). This came after the AD's EC-1 sub
  identity stop ('unexpected-speaker', which she never asked for) stopped her correctly wired sub live. It is deleted
  completely. An AD review checks a change's assumptions against the code and the evidence. A new stop, threshold,
  hold or landing condition that adds behaviour is at most a labelled proposal for her in status.md.
- **Universal, not her rig** (2026-12-22: "einmessen is supposed to be universal, independent of concrete setup.").
  Her rig is only the test profile.
- **Fix the tool, not her setup** (D-060/D-062, 2026-12-24: "If you're building something that only works in an
  absolutely quiet room, you are building the wrong thing.").
- **Cut only, always**, and **the level search rises ≤ 6 dB per 10 s**, enforced in the engine (D-050). After a confirmed
  level, measurements start at that level without the slow ramp (2026-12-25: "That slow ramp is fine for the initial level
  finding. It is not needed for the measurement.").

## Process
- **Commit often, without waiting for her** (2026-12-22: "Keep committing. This is how you roll back if you break
  something by accident."). In this repo the CM may fast-forward main and push without asking her each time (2026-12-24:
  "Merge as you see fit"); 2026-12-25: "Just go ahead and ship."
- **She only tests main** (2026-12-25: "unless there's a good reason, I don't ever want to test anything but main."). Her live page, Pages, rehearsals and UI gates run on main commits only; no preview builds of unlanded lanes. A test mode or feature she should see lands on main first.
- **Keep building while she's away**: freeze a ready live build in its own worktree and keep working.
- **The test, branch and review rules** (commit first; one branch per worker; workers test, the CM orchestrates;
  proportional tests; full tiers only in CI or on her request; CI as the report; one review on the final hash; reviewers
  run no tests) are in `CLAUDE.md` → Rules, and in `docs/test-plan.md` §1.0.
- **The repo is public** (GPL-3.0, author: her full name; 2026-12-25). Every push is public: scan for secrets, tokens
  and other people's data. Her own rig data being public doesn't worry her, but the rule against rig values in product
  code, specs and UI texts still applies. Error messages point to https://github.com/ela2342/einmessen/issues.
- **GitHub:** account `ela2342`. Run `gh`/`git push` with `env -u GITHUB_TOKEN -u GH_TOKEN`. Never force-push.

## Her rig and tools (read-only, no changes)
- **REAPER and REW:** never change their state. REW's REST API at `localhost:4735` is read-only, and only for the
  whitelisted tools (RE-3: `tests/live/rew_input_cal.py`, plus the SLM rig's `rew_read.py` once landed). Some REW calls
  play audio or delete data.
- **REAPER:** no reads during playback or during her sessions. Check `GetPlayState` first; full chain reads only while
  stopped. There's no watch mode. A full read during her playback once caused an audible dropout (2026-12-24).
- **Never touch `local/`, Mixxx, or mugge's Pi.**
- **Agents never** tick the at-rig, amp-gain or chain attestations or the "Before any sound" statements, and never
  confirm protection or power data, chain gains or override grants (`CLAUDE.md`).
