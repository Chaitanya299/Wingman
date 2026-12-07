Task: P0-4 pre-baseline fixes, round 2: the reviewer's findings on `--summarize` and CONTRACT.md
Phase: 0, baseline
Goal: Fix the review findings as the lead decided below; nothing else changes.
Read first: handoffs/P0-4a-pre-baseline.md (round 1) and handoffs/P0-4a-pre-baseline-review.md.
You own: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, evals/CONTRACT.md. Touch nothing else.

The reviewer's findings, word for word (7 December 2026; verdict: needs changes)

> **1. Medium. `--summarize` accepts the same pass twice, or a copy of it.**
> - Where: replay.ts:681-718, and the argument loop at :726. Nothing compares folders' real paths, `started` or `stamp`.
> - Evidence: `--summarize A A` exits 0 and reports run 1 and run 2 from the same 65 rows. That makes the Phase 0 "spread ≤ 0.10" rule (CONTRACT.md:146-149) pass trivially.
> - Smallest fix: refuse two folders with the same real path, or two metas with the same `started`.
>
> **2. Medium. Run conditions that matter for a comparison are not recorded or compared.**
> - Where: `SAME_FIELDS` (replay.ts:676) and meta.json (:784-785).
> - meta.json keeps only the prompt count. It records nothing about the prompt file's content (text, check, commit, setup, allowed_tools, task_type), the cases folder, or the harness code.
> - Not covered by the recorded `args` (the default `claudeArgs()`):
>   - the per-row deny rules and `--settings` from `rowSettings()`;
>   - the env switches set by `runEnv()`.
>   A code change to any of these goes undetected.
> - `jobs` and `max_cost_usd` are recorded but not compared.
> - Evidence: a scratch copy with `max_cost_usd` 5, `jobs` 8 and `prompts` 66 combines with fake-p1a, exit 0.
> - The combined summary also drops the "Start-up times overlap at -j above 1" note (count 0 in the output).
> - A lower cap matters too: it shrinks the last rows' `--max-budget-usd` (replay.ts:431), so they fail more often. The summary does not flag this.
> - Smallest fix: write `Bun.hash` values of prompts.jsonl, of the cases tree and of replay.ts (hashes only, no text) into meta.json. Add those and `jobs` to `SAME_FIELDS`. Flag rows whose `budget_usd` is below `PER_RUN_BUDGET_USD`.
>
> **3. Medium. The version is checked once per pass, so an update during a pass goes unnoticed.**
> - The native install swaps a symlink. `~/.local/share/claude/versions/` holds 2.1.318 (4 Nov), 2.1.326 (17 Nov) and 2.1.332 (27 Nov), so the updater is active, and every run re-resolves `claude`.
> - Each run's init event carries the version: the smoke-p04b stream has `claude_code_version=2.1.332`. replay.ts:487-488 does not record it.
> - The contract's "Version changed" rule (CONTRACT.md:155) can only act at folder level.
> - Smallest fix: store the init event's `claude_code_version` on each row. Have the summary and `--summarize` flag or refuse rows that differ from `meta.claude_version`.
>
> **4. Low-medium. `--out` can overwrite another folder's summary.md.**
> - Where: replay.ts:729 compares `resolve()` strings only.
> - In scratch, each of these exited 0 and replaced the target's summary.md (the hash changed):
>   - a case variant of an input path (APFS is case-insensitive);
>   - a symlink to an input folder;
>   - an unrelated run folder.
> - meta.json and runs.jsonl were not touched.
> - Smallest fix: refuse an `--out` that already holds a meta.json or runs.jsonl.
>
> **5. Low. A folder listed after `--out` is silently dropped.**
> - Where: replay.ts:726.
> - Evidence: `--summarize A --out O B` exits 0 and reports "Combined from 1 folder(s)".
> - Smallest fix: take every argument that is not a flag, skipping the `--out` value, or refuse a stray argument.
>
> **C1. Medium. CONTRACT.md Part A (lines 89-93) needs figures the decision log does not record.**
> - The log has one `enhancer_latency_ms`, timed over the whole of `prepare()` (pipeline.ts:228 and :445; types.ts:250). It cannot be split into "gate and rules" and "classifier or rewrite call".
> - `askHaiku` returns null both on a timeout and on a failure, and logs neither, so "timeouts and rule fallbacks are counted" has no source (pipeline.ts:93-128).
> - Brief size is only derivable from `rewritten_text`, which is null with `--no-text`.
> - The Haiku call's own cost is thrown away (pipeline.ts:121-123), so CONTRACT.md:38 and :71 ("added to the rewritten arm's cost") cannot be met yet.
> - "p95 at or under the 4 s hard timeout" cannot really fail, because the race returns at 4,000 ms (pipeline.ts:42, :113-116). At most it fails by a few ms of overhead.
> - Smallest fix: P1-7 logs the Haiku call's time, outcome and cost. The 4 s line becomes a timeout-rate threshold.
>
> **C2. Medium-low. "Rerun once" for `off_model` rows (CONTRACT.md:75) cannot be done as written.**
> - A rerun is a folder with only some of the ids, and `--summarize` refuses differing row-id sets (replay.ts:697-705; the test "refuses folders whose row ids differ").
> - `perRun` keeps `off_model` rows in the numbers (replay.ts:600 and :612).
> - Likewise, a pass stopped by `limit` or `budget` cannot be resumed and combined; it can only be rerun whole.
> - Smallest fix: the contract says "rerun the whole pass", or `--summarize` gains a rule for rows that replace others.
>
> **C3. Low, and I am unsure. The scout's cost may be counted twice (CONTRACT.md:38).**
> - The plan's scout is a subagent inside the main session (plan/09:40; plan/05:94). Its cost is already in `total_cost_usd`, since `usageTotals` sums `modelUsage` including subagents (replay.ts:389-399).
> - Only a separate pre-call scout (plan/06:125) would need adding.
>
> **C4. Low. The ±0.14 half-width is credited to sprint 3 (CONTRACT.md:117).**
> - docs/sprint3/CONTRACT.md:50 says it came from sprint 2's spread.
>
> **C5. Low. The paired per-prompt results, Δ and the t-range (CONTRACT.md:66 and :76) are not computed anywhere in replay.ts.**
> - `summaryMarkdown` only reports per run. The contract reads as if they already exist. They can be computed from runs.jsonl.
>
> **Plan differences, reported but not judged**
> - Correction turns are deferred (CONTRACT.md:78-81), as the lead decided. plan/10's metric table counts them from transcripts, and plan/11:17 lists "corrections" among the Phase 0 baseline numbers.
> - "At least 2 valid runs in each arm" (CONTRACT.md:101, marked PROPOSED) differs from sprint 3's `table()`, which needs only one scored run per arm (fair.py:596).
>
> **8. Low. The 30 s version timeout does not bound a grandchild that keeps stdout open.**
> - `run()` waits for stdout to close (replay.ts:284-285), and SIGKILL only reaches the direct child's group.
> - Evidence: a script that exits 0 and leaves a `setpgrp` child sleeping 45 s made the harness wait 45 s. The same happens with any length of sleep.
> - This is unlikely for `claude --version`, and `run()` worked this way before this change.

The lead's decisions

- **1:**
  - Refuse two folders that resolve to the same real path (`realpathSync`, which covers case variants and symlinks).
  - Also refuse two metas with the same `stamp`, or with the same `started` when stamp is absent, so a copied folder is caught.
  - Name both folders in the message.
- **2:** As the reviewer says.
  - meta.json gains `prompts_hash` (prompts.jsonl), `cases_hash` (the cases tree: sorted relative paths plus file contents) and `harness_hash` (replay.ts). All are `Bun.hash` hex, hashes only, no text.
  - `SAME_FIELDS` gains those three and `jobs`.
  - `max_cost_usd` stays out of `SAME_FIELDS`, because later passes get their own caps by design. Instead, the per-run summary and the combined one flag each run that has rows with `budget_usd` below `PER_RUN_BUDGET_USD`, giving the count.
  - The combined summary keeps the "-j above 1" note when `jobs` > 1.
- **3:**
  - Store the init event's `claude_code_version` on each row (null when absent). In a single-folder summary, a line counts the rows whose version differs from `meta.claude_version`.
  - `--summarize` refuses a folder with any such row, naming the folder and the count: the pass is rerun whole.
  - fake-claude's init event carries its fake version, so the tests can cover both the match and the mismatch.
- **4:** Refuse an `--out` that already holds a meta.json or runs.jsonl, or whose real path equals an input's real path. Rewriting an earlier summary.md in an `--out` folder that holds neither is allowed.
- **5:** Take every argument after `--summarize` that is not a flag, skipping the `--out` value. Refuse any other flag in `--summarize` mode, naming it.
- **C1:** CONTRACT.md only.
  - Part A lists its figures as **P1-7 prerequisites**: the decision log must record the Haiku call's time, its outcome (ok, timeout or error) and its cost, plus the sent text's length even with `--no-text`.
  - The 4 s line becomes a timeout-rate threshold: **PROPOSED** 5% or less of classified prompts.
  - Gate-and-rules time is measured from the logged split once it exists. Until then, Part A cannot be judged and the contract says so.
- **C2:** CONTRACT.md: an `off_model` row, or a pass stopped by `limit` or `budget`, means **rerun the whole pass**. There is no row replacement. Keep `perRun` as it is; the summary already counts `off_model`.
- **C3:** CONTRACT.md: only Wingman's calls outside the main session are added to the rewritten arm's cost: the classifier or rewriter Haiku call, and a pre-call scout if one is ever built. Subagents inside the main session are already in `total_cost_usd`.
- **C4:** Fix the attribution: the spread came from sprint 2, per docs/sprint3/CONTRACT.md:50.
- **C5:** CONTRACT.md: the paired per-prompt results, Δ and the t-range are computed by P1-7's comparison step, which is not built yet. Say so where they are named. Don't build it now.
- **Plan differences:** no change. Both are already PROPOSED in CONTRACT.md; the lead puts them to the developer.
- **8:** Leave it. It's low, it was there before this change, and it's unlikely for `--version`. Record it in replay.ts's header as a known limit, one line.

Tests:
- `--summarize A A` refused, and a copied folder with the same stamp refused.
- A case-variant, a symlink or an existing run folder as `--out` refused.
- `--summarize A --out O B` takes both folders, and an unknown flag is refused.
- Each new hash field refused when it differs, and `jobs` refused when it differs.
- A low-budget flag line appears.
- A row version mismatch shows in the single summary and is refused by `--summarize`.
- Everything from round 1 still passes.

Done when:
- The tests above pass.
- `~/.bun/bin/bun test ./evals/*.test.ts` passes.
- `~/.bun/bin/bun run test` passes.
- `~/.bun/bin/bunx tsc --noEmit -p .` has no errors.
- Two fresh fake passes (evals/runs/fake-p2a/, evals/runs/fake-p2b/, `--runs 1`) are ok with 0 worktrees left, and `--summarize` of both ends with exit 0.
- `--summarize` of the old fake-p1a and fake-p1b is refused, naming the new hash fields.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts for runs without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --version` is fine). No worktree outside the replay's own. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of tracked files and replies; never print or quote a prompt from evals/prompts.jsonl.

Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
