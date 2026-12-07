Task: fixes-only re-review of P0-4 pre-baseline fixes, round 2
Phase: 0, baseline
Goal: A verdict on whether your round-1 findings are fixed as the lead decided, and nothing else broke.
Read first: handoffs/P0-4a-pre-baseline-round2.md (your findings word for word, and the lead's decision on each).
You own: nothing. Read-only: change no files.

What changed (eval agent; `git diff -- evals/` plus the untracked evals/CONTRACT.md)
- **Finding 1:**
  - Two folders with the same real path (`realpathSync.native`, which covers case variants and symlinks) are refused.
  - A copy is refused when both stamp AND started match. When a stamp is absent, `started` alone is compared. The lead decided this after the agent noted that a stamp is `<pid>-<n>`, so process ids can repeat.
- **Finding 2:**
  - meta.json gains `prompts_hash`, `cases_hash` (sorted relative paths plus file content hashes) and `harness_hash` (replay.ts plus copy-hidden.sh, which every check runs). All are Bun.hash hex.
  - `SAME_FIELDS` is model, effort, claude_version, args, jobs and the three hashes; a missing field is refused.
  - Runs with rows started below the $5 per-run budget are flagged in both summaries.
  - The "-j above 1" note is kept in the combined summary.
- **Finding 3:**
  - Each row stores the init event's `claude_code_version`, and summary.md's second line counts the mismatches.
  - `--summarize` refuses a folder with any mismatch.
  - fake-claude's init event carries `0.0.0-fake`; the `FAKE_CLAUDE_INIT_VERSION` knob overrides it.
- **Finding 4:** `--out` is refused when it holds a meta.json or runs.jsonl, or when its real path is an input's.
- **Finding 5:** every non-flag argument after `--summarize` is taken, skipping the `--out` value; any other flag is refused by name.
- **C1–C5 in CONTRACT.md:**
  - Part A's figures are listed as P1-7 prerequisites, and the 4 s line becomes a timeout rate of 5% or less (PROPOSED).
  - An `off_model` row, `limit` or `budget` means rerun the whole pass.
  - Only calls outside the main session add cost.
  - The half-width is credited to sprint 2.
  - Δ and the t-range come from P1-7's comparison step, not built yet.
  - The stop conditions list every refusal.
- **Finding 8:** one known-limit line in replay.ts's header; no code change, as decided.

Lead's rerun (7 December 2026):
- 32 eval tests, 430 in all, 0 fail; tsc clean.
- `--summarize evals/runs/fake-p2a evals/runs/fake-p2b` exits 0.
- `--summarize fake-p2a fake-p2a` is refused as the same folder.
- The old fake-p1a and fake-p1b are refused for the missing hashes.
- CONTRACT.md has no home path, and no fake-claude process is left.

Done when: a verdict with evidence, fixes only. Check in particular:
- Is each of findings 1–5 and C1–C5 fixed as the lead decided?
- **Your probes:** do the copy, symlink, case-variant, `--out` and argument-order probes now fail where they should?
- **The hashes:**
  - Is `cases_hash` stable across two passes of the same tree?
  - Does it change when a check script changes?
  - Is the harness hash's scope enough: does any other file the runs depend on sit outside it?
- **The row version check:**
  - Does it read the version from the field the real init event uses?
  - Does a missing field (null) count as a mismatch or not, and is that safe?
- Did anything outside these fixes change behaviour?

Run:
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun evals/replay.ts --summarize evals/runs/fake-p2a evals/runs/fake-p2b`
- `git diff -- evals/`
- your round-1 probes on scratch copies
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts for runs without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --version` is fine). No worktree outside the replay's own. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, each finding fixed or not with evidence, any new finding with file, line and severity, then the commands you ran.
