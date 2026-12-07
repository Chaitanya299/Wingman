Task: P0-4 pre-baseline fixes: the re-review's small leftovers (N1–N4) and fresh fake passes
Phase: 0, baseline
Goal: The fixes-only re-review passed (7 December 2026). Fix its four low items as the lead decided, under the developer's standing "Fix small leftovers"; nothing else changes.
Read first: handoffs/P0-4a-pre-baseline-round2-review.md.
You own: evals/replay.ts, evals/replay.test.ts, evals/CONTRACT.md. Touch nothing else.

The reviewer's items, word for word

> **N1. Low-medium. CONTRACT.md:37 now conflicts with the new refusal list.**
> - Line 37 still names only "model, effort, `claude_version` or claude arguments", and says P1-7 "applies the same refusal across arms".
> - The refusal now includes `harness_hash` (line 175). P1-7 will almost certainly edit replay.ts, so read literally, the baseline can never be compared with the rewritten arm unless the plain arm is rerun.
> - Smallest fix: line 37 names which fields must match across arms, and says whether `harness_hash` is one of them.
>
> **N2. Low. `cases_hash` counts stray files, which can force a needless whole-pass rerun.**
> - Where: `treeHash`, replay.ts:700-704.
> - A Finder `.DS_Store` changes it (scratch probe). The repo already has `.DS_Store` files in its root and docs/.
> - 27 `.pyc` files under the symlinked flask and blinker folders are also hashed. Any Python 3.11.8 process that writes bytecode there would change the hash.
> - Smallest fix: skip `.DS_Store`, `__pycache__` and `*.pyc` in `treeHash`.
>
> **N3. Low. If every row's version is null, the check passes silently.**
> - Where: replay.ts:692-696.
> - Copies where all rows are null, or where the field is missing, combine with exit 0. If a later Claude Code renames the init field, the mid-pass check turns off without any sign.
> - Smallest fix: count rows that have a result but a null version in the mismatch line, or refuse when every row that ran is null.
>
> **N4. Low, for the developer. Some run inputs sit outside all three hashes and outside the snapshot.**
> - 2 rows' setup copies `node_modules` from the main checkout. Those files are git-ignored, and `SNAPSHOT_METHOD` says "ignored files not covered".
> - The 12 Jarvis rows may use `~/jarvis/.venv`, because `JARVIS_PY` is pre-approved.
> - The interpreters on PATH are not recorded either.
>
> **Note: the lead's fake passes ran on an earlier replay.ts.**
> - fake-p2a and fake-p2b started at 13:20 and 13:21 IST with harness hash 73a955cc4fb71c2d.
> - replay.ts was modified at 13:23:45 and now hashes to db9e0a17e2421a2.
> - The two folders still combine with each other, but a new pass would be refused against them. The end-to-end evidence therefore predates the final file. The tests do cover the current code (replay.test.ts:286 checks that all three hashes are written).

The lead's decisions

- **N1:** In CONTRACT.md:37, say plainly which fields must match **across arms**: model, effort, `claude_version`, claude arguments, `jobs`, `prompts_hash` and `cases_hash`.
  - `harness_hash` is compared **within an arm** only, because P1-7 has to edit replay.ts to add its arm.
  - Across arms, the lead reads the replay.ts diff between the two harness hashes. If it changes how a run is executed (claude arguments, row settings, the run environment, the checks, or the budgets), the plain arm is rerun on the new harness before the arms are compared.
  - Say this in the stop conditions too.
- **N2:** As the reviewer says: `treeHash` skips `.DS_Store`, any `__pycache__` folder and `*.pyc` files. Add one test where a `.DS_Store` and a `.pyc` leave the hash unchanged while a real file change still moves it.
- **N3:**
  - The single-folder summary's version line also counts rows that have a result but no version.
  - `--summarize` refuses a folder where every row with a result has a null version, naming the folder: the mid-pass check could not run.
  - Rows without a result (never started) stay uncounted.
  - Add a test for each.
- **N4:** No code change. Add a "Known limits" section to CONTRACT.md naming the three inputs outside the hashes and the snapshot:
  - the 2 rows whose setup copies `node_modules` from the main checkout;
  - the Jarvis rows' use of `~/jarvis/.venv`;
  - the interpreters on PATH.

  The run procedure adds one manual step: before each pass, the lead records `node --version`, `python3 --version` and the Jarvis venv's `python --version` in the pass's notes, and a difference between passes is reported to the developer.
- **Note:** after the changes, make two fresh fake passes on the final replay.ts (evals/runs/fake-p3a/, evals/runs/fake-p3b/, `--runs 1`) and combine them. Report their harness hash and the current one, which must match.

Done when:
- The new tests pass.
- `~/.bun/bin/bun test ./evals/*.test.ts` passes.
- `~/.bun/bin/bun run test` passes.
- `~/.bun/bin/bunx tsc --noEmit -p .` has no errors.
- fake-p3a and fake-p3b are ok with 0 worktrees left, and `--summarize` of both ends with exit 0, on the same harness hash as the final file.
- CONTRACT.md still has no home path and shares no 6-word run with any prompt.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts for runs without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --version` is fine). No worktree outside the replay's own. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
