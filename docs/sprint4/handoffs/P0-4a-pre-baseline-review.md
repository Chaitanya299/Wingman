Task: review of P0-4 pre-baseline fixes (Claude Code version, `--summarize`, evals/CONTRACT.md)
Phase: 0, baseline
Goal: A verdict on whether the eval agent's change does what handoffs/P0-4a-pre-baseline.md asked, without breaking the harness, before the baseline runs.
Read first: handoffs/P0-4a-pre-baseline.md (the task, with the outside review's findings word for word and the lead's three decisions).
You own: nothing. Read-only: change no files.

What changed (eval agent; `git diff -- evals/` plus the new evals/CONTRACT.md)
- `evals/replay.ts` (+88/−7):
  - `main()` runs the `--claude` words with `--version` once before any run (the runs' environment, a 30 s timeout).
  - `claude_version` goes into meta.json, and summary.md starts with `Claude Code version: <v>`.
  - A failed or missing executable refuses to start with exit 2, before any output folder or worktree is made.
  - `--summarize <dir> [<dir> ...] [--out <dir>]` is handled first in `main()`. It combines folders and renumbers their runs.
  - It refuses (exit 2), naming the field: a missing meta.json or runs.jsonl; a meta.json without `model`, `effort`, `claude_version` or `args`; a difference in any of those; differing row-id sets; or `--out` equal to an input folder.
  - `summaryMarkdown()` is unchanged.
- `evals/fake-claude.ts` (+8): answers `--version` with `0.0.0-fake (Claude Code)`; `FAKE_CLAUDE_VERSION_FAIL` makes that call exit 1.
- `evals/replay.test.ts` (+83/−2): the version tests, the combine tests, each refusal, the row-id refusal, a single folder unchanged, and the home-path check extended to CONTRACT.md.
- `evals/CONTRACT.md` (new, tracked):
  - the arms (rewritten keeps everything plain has except the stdin text);
  - the set (13 of 20 types; the 21 bug_fix and feature row ids);
  - the metrics (correction turns deferred to live use);
  - the Phase 1 gate (part A budgets, part B with sprint 3's `paired()`; BEATS, CLEARLY WORSE and NOT PROVEN);
  - the questions-in-replay item open for P1-7;
  - the run procedure with snapshots and staged passes;
  - the stop conditions.

  Every number is marked PROPOSED for the developer.

Lead's rerun (7 December 2026):
- 30 eval tests, 428 in all, 0 fail; tsc clean.
- `--summarize evals/runs/fake-p1a evals/runs/fake-p1b` exits 0.
- No fake-claude process is left.
- CONTRACT.md has no home path, and none of the 65 prompts shares a 6-word run with it.

Done when: a verdict with evidence. Check in particular:
- **The version check:**
  - Does it run with the same environment and words as the runs, so it reports the binary the runs will use?
  - Can a run still start when it fails?
  - Is the 30 s timeout safe (no hang, no orphan process)?
- **`--summarize`:**
  - Can two folders that differ in anything that matters to a comparison still combine (a deny list or settings carried outside `args`, a different prompt file with the same ids, a different `--max-cost-usd`)?
  - Are renumbered runs and the medians right?
  - Does `--out` handling ever overwrite an input?
- **CONTRACT.md:**
  - Is it consistent with plan/10, plan/11, replay.ts's real flags and statuses, and sprint 3's `paired()`?
  - Is any rule unworkable as written?
  - Does any figure quietly assume something the harness doesn't record?
- **Privacy:** no prompt text or home path in tracked files.
- Did anything else in evals/ change behaviour?

Run:
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun evals/replay.ts --summarize evals/runs/fake-p1a evals/runs/fake-p1b`
- `git diff -- evals/`
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts for runs without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --version` is fine). No worktree outside the replay's own. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, the checks with evidence, any finding with file and line and its severity, then the commands you ran.
