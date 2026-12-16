Task: review P1-7's build (the replay's rewritten arm, the fake developer, the reply turn, and compare.ts)
Phase: 1, enhancer
Goal: confirm the harness can run the Phase 1 gate's plain and rewritten arms fairly, so that they differ only in the text sent. You are read-only: no edits, and no live or paid call.

This review gets one round (lead.md, step 6). Label every finding **serious** or **minor**:
- **Serious** means wrong behaviour, a safety or isolation issue, a failing test, or a break from evals/CONTRACT.md or the handoff.
- **Minor** is anything else. Minor findings go to docs/sprint4/known-issues.md, and nobody fixes them now.

Read first:
- handoffs/P1-7.md, the build handoff, for what was asked;
- evals/CONTRACT.md: "What is compared", "Metrics", "The Phase 1 gate" and "Questions Wingman asks during a replay";
- prompt-enhancer/evals/fair.py: `paired()`, to compare with the port.

The diff is against HEAD `f6a2e66`:
- evals/replay.ts and replay.test.ts;
- evals/fake-claude.ts;
- the new evals/compare.ts and compare.test.ts;
- evals/CONTRACT.md.

The git-ignored evals/prompts.jsonl gained an `answer` field. You may read its counts and fields, but never quote prompt or answer text.

The lead's decisions on the builder's questions:
- a brief is the rewriter's text (reason `facts` or `brief`);
- `$ANSWER` holds every turn, joined;
- `side` and mergeJobs rows are flagged, not applied;
- the timeout is 20 minutes per turn.

**Check:**
1. **Same run in both arms.** Plain and rewritten send the same claude arguments, settings, deny list, allowed tools, environment, budget and timeout; only the stdin text differs. The router's model, effort and confirmation are never applied in the rewritten arm.
2. **The fake developer.**
   - It replies only with the row's own `answer`, word for word.
   - It replies at most once to Wingman's question and at most once to a first turn that ends on a question (the same `asks()` rule as `asked`).
   - A row with no answer gets no reply, and a second question gets none either.
   - Nothing uses or imitates prompt-enhancer/hooks/simuser.js or fake_answer().
3. **The reply turn.**
   - `--input-format stream-json` with `--no-session-persistence`: is the user-message line format right for Claude Code's documented streaming input?
   - stdin closes after the last turn.
   - The row's cost is the last result's running total, counted once.
   - The per-row budget covers the whole row.
   - Nothing is written outside the worktree and the run folder.
   - The builder couldn't confirm live whether `num_turns` is per turn or cumulative (the code sums it). Say whether the docs settle it.
4. **The rewritten arm.**
   - prepare() gets newSession(), loadConfig() and the real classifier.
   - An Ask is re-prepared with `classified`, `call` and `rules_ms` passed back, or takes runOnce's skip path when the row has no answer.
   - A second Ask becomes a run_error and releases its budget.
   - The classifier's cost goes into `wingman_cost_usd`, and the arm's cost includes it.
   - decisions.jsonl never holds text.
5. **meta.json and `--summarize`.** `arm` and `config_hash` are recorded. Mixed arms, and rewritten passes whose config_hash differs, are refused. The baseline folders, which have no `arm`, still combine as plain.
6. **compare.ts against the CONTRACT.**
   - The cross-arm refusals: model, effort, claude_version, args, jobs, prompts_hash, cases_hash, wrong arm, and differing ids. harness_hash is compared within an arm only.
   - Per prompt, 2 valid runs per arm are required. Prompts that fail every run in both arms are dropped.
   - Δ and its paired-t range match `paired()`.
   - Subsets: the 21 listed rows, bug_fix, feature, all prompts, and each type, with types taken from the current prompts.jsonl.
   - BEATS, CLEARLY WORSE and NOT PROVEN exactly as written, including the cost ≤ 1.10 × plain on the 21.
   - The Part A lines: `rules_ms` p95 < 50 ms; timeouts ≤ 5% of classified prompts, with errors and fallbacks counted; brief median ≤ 1,200 and maximum ≤ 4,000.
   - Tracked output and stdout hold ids and numbers only.
7. **noiseBound.** The formula t(0.975, n−1) × sd / √2 / √n, and t above 30 degrees of freedom. The lead reproduced ±0.173 and ±0.076 on the baseline.
8. **Tests.** Run `bun run test` and `bunx tsc --noEmit`. Check that the tests use only fake-claude, so no test can reach the real claude. Spot-check a few guards by mutation, then restore the files and confirm with cmp.
9. **Privacy.** No prompt or answer text, and no local paths, in tracked files.

Report: pass or needs changes, then numbered findings, each with file:line, serious or minor, and the smallest fix.
