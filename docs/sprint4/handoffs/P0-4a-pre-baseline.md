Task: P0-4 follow-up before the baseline: record the Claude Code version, staged passes, and the Phase 1 contract
Phase: 0, baseline
Goal: Three fixes from an outside review (Codex, gpt-6-luna, read-only, 7 December 2026), so the baseline can be compared cleanly with the Phase 1 replay. The developer chose (7 December 2026) "send them to eval agent".
Read first: docs/sprint4/plan/10-evaluation.md (what we measure, the three arms, "the Phase 1 gate's exact numbers are written in evals/ before the replay runs"), docs/sprint4/plan/11-roadmap.md (Phase 0 and 1 gates), docs/sprint3/CONTRACT.md (how sprint 3 wrote a decision rule before any paid run), progress.md row P0-4.
You own: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, and a new evals/CONTRACT.md. Touch nothing else.

The outside review's findings, word for word

> 4. **Write and freeze the Phase 1 comparison contract before spending on replay.** Compare the plain baseline with Wingman on the *same prompts and repository commits*, keeping model, effort, permissions, settings, and checks fixed when measuring rewriting. Measure routing separately; otherwise a result cannot tell whether the rewrite or the model switch helped. The current plan's three arms—plain, rewritten, rewritten with routing—are a good start, but need explicit attribution and pre-set decision thresholds.

> 1. **Measurement can produce a misleading win or loss.** Checks measure final state, but the plan also promises correction turns and cost per completed task; the replay runs each prompt as a separate one-shot and does not count correction turns. Add an explicit correction-turn measure or remove it from the gate, and report paired per-prompt results and exclusions.

> 3. **The cost and time envelope may be wrong in practice.** The estimate is broad, and the per-run budget is a client-side estimate; a run can exceed it. Set a total approved cap with a stop point, run in small batches, and recalculate from actual usage before continuing.

> 5. **Model and environment drift can confound results.** Claude Code flags, project settings, hooks, and model availability can change. Record the exact executable version and effective run configuration with each arm; invalidate comparisons if those differ. The harness already pins model and effort and isolates settings, which is a useful base.

> - **Freeze the approved total cost and stop conditions.** The harness requires `--max-cost-usd`, but the documented estimate spans roughly fivefold; confirm the actual cap and staged continuation rule before launching.
> - **Do not claim correction-turn results from this harness.** The baseline replay is one prompt per headless run and its row records success, turns, cost, and other usage—not follow-up correction prompts. Either add a valid correction measure before the comparison or explicitly defer that metric.

The lead checked two of these in the code (7 December 2026): replay.ts has no correction count and records no Claude Code version (meta.json holds model, effort, args and the claude words only).

The lead's decisions

1. Record the Claude Code version.
   - At the start of a replay, run the `--claude` words with `--version` once. Store the result as `claude_version` in meta.json and print it at the top of summary.md.
   - If that call fails, refuse to start, with a clear message: the runs would fail too.
   - fake-claude.ts answers `--version` with a fixed fake version string.

2. Staged passes, summarised together.
   - The baseline runs as pass 1 alone (`--runs 1`, its own `--out`), then passes 2 and 3 after the developer sees pass 1's real cost.
   - Add `--summarize <dir> [<dir> ...]`. It reads each folder's meta.json and runs.jsonl and writes one combined summary (to `--out` when given, else print it).
   - It refuses, naming the field, when the folders differ in model, effort, claude_version or claude args, or when a folder lacks meta.json or runs.jsonl.
   - Rows from different folders count as separate runs; a run number used in two folders must not overwrite or merge.
   - Keep summaryMarkdown's existing output for a single folder unchanged.

3. Draft evals/CONTRACT.md before any baseline or replay run. It is tracked, so it holds no prompt text: use counts, task types and row ids only. It covers:
   - **Arms:**
     - Plain is the baseline: `claude-opus-5-5` at `xhigh`, replay.ts's settings and deny list, Task allowed (the developer, 7 December 2026: "Keep Task").
     - Rewritten is the same prompts, commits, checks, model, effort, permissions, settings and claude_version, with the prompt sent through Wingman's gate, classifier and rewriter. This makes the rewrite the only difference.
     - Rewritten with routing is a separate arm and not part of the Phase 1 gate.
   - **The Phase 1 gate** (plan/11): "inside latency and size budgets; rewritten beats plain on at least bug-fix and feature prompts".
     - Propose exact numbers: the comparison method (sprint 3's paired per-prompt difference with its 95% range is the reference), what "beats" means, and what counts as "not proven".
     - Mark every number PROPOSED: the developer decides them before any replay.
     - Conclusions cover only the task types in the set: 13 of 20, 21 bug_fix or feature rows.
   - **Metrics:**
     - Verified success, cost per completed task, and exclusions, with denominators shown and paired per-prompt results.
     - Correction turns are not measured by the replay, which is one prompt per run. The contract says so and defers them to live use, where the decision log counts them (plan/10 rollout: "Live correction turns do not rise"). Mark this PROPOSED for the developer.
   - **Questions Wingman asks during a replay:** who answers them is a P1-7 design item. List it as open; don't design it here.
   - **The run procedure:**
     1. `--snapshot` of every row's repo.
     2. Pass 1 alone (`--runs 1`) under a cap the developer approves.
     3. `--snapshot` again; the lead compares the two.
     4. Report pass 1's real cost to the developer; passes 2 and 3 run only after the developer's yes.
     5. `--snapshot` after the last pass.
   - **Stop conditions:**
     - Any snapshot change stops the baseline until the developer decides.
     - A usage-limit stop (status "limit") stops it too.
     - Runs with a different claude_version are not combined: rerun them instead.

Tests: claude_version is written to meta.json and summary.md (fake claude); a failing `--version` refuses to start; `--summarize` combines two folders and keeps runs from both; `--summarize` refuses each mismatched field and a missing file; a single-folder summary is unchanged.

Done when:
- The tests above pass.
- `~/.bun/bin/bun test ./evals/*.test.ts` passes.
- `~/.bun/bin/bun run test` passes.
- `~/.bun/bin/bunx tsc --noEmit -p .` has no errors.
- A fake replay of all 65 runs twice with `--runs 1` into evals/runs/fake-p1a/ and evals/runs/fake-p1b/, both ok with 0 worktrees left, then `--summarize` of both folders ends ok.
- evals/CONTRACT.md is drafted, with every number marked PROPOSED.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --version` and `claude --help` are fine). No worktree outside the replay's own. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of tracked files and replies; never print or quote a prompt from evals/prompts.jsonl.

Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
