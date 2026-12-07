Task: classifier v2 step 2: measure today's classifier (rules and Haiku) against the 65 confirmed labels
Phase: 1, classifier v2 (ADR-0010)
Goal: The real v1 number that v2 must beat, and whether today's Haiku call gets near the 90% workflow target. The developer approved the paid run on 7 December 2026 ("Yes, run it"): 65 Haiku calls, one at a time, cents in total.
Read first:
- docs/sprint4/classifier-v2-proposal.md, §4 (measurement) and §5 (order of work, steps 2 and 3);
- engine/gate.ts `decide()`, engine/classifier/index.ts `classify()`, and engine/pipeline.ts `askHaiku()` / `prepare()`, so you can see how today's pipeline goes from rules to Haiku.
You own:
- evals/classifier-eval.ts and evals/classifier-eval.test.ts (new, tracked: code only, no prompt text, no local paths);
- git-ignored output under evals/runs/.
Touch nothing else: no change to engine/.

What to build
evals/classifier-eval.ts is the start of step 3's classifier eval. For now it does only this:
- Load evals/prompts.jsonl with `loadPrompts`.
- For each row, using the real code:
  - Rules: call `decide(text, {})`. Record whether it passed through (and why), the rules' task_type, and whether `decided_by` is rules or needs_model.
  - Haiku: call `askHaiku(text)` on every row, including those the rules decide, with its real 4 s limit. Record the picked task_type, or no answer split into timeout and other failure, plus the latency.
  - Today's real result (v1): if the rules decided, use their type. If they said needs_model, use `classify(text, { ...pick })` with Haiku's pick; with no pick, record "sent as typed" (ADR-0010's fail-open).
- Map each task type to its workflow using the table in handoffs/C2-1-label-columns.md:
  - change: quick_edit, feature, ui_change, api_integration, refactor, migration, tests, data_script and devops_config;
  - diagnose: bug_fix, debug, performance and security;
  - question: codebase_question and concept_question;
  - decide_plan: design_decision and planning;
  - review: code_review;
  - write: writing and housekeeping.
- Compare against the label's task_type and `v2.workflow`.
- Cost: askHaiku does not return cost. If you can get each call's `total_cost_usd` without touching engine/, record it. For example, `HaikuOptions.claude` can be a small wrapper that runs claude and copies its JSON reply to a git-ignored file. Otherwise report the cost as not measured.
- Write the per-row results to a git-ignored file in evals/runs/, as ids, labels and predictions only, with no prompt text.
- Add one small test in evals/classifier-eval.test.ts for the scoring and the type-to-workflow map, using a fake claude (as replay.test.ts does), so no live call runs in tests.

Run it once, live
- One call at a time, on the developer's plan sign-in, through askHaiku's own isolation flags. Nothing else.
- Stop and report if the total recorded cost passes $1, or if 5 calls in a row fail (for example, a sign-in problem).

Done when:
- The live run has covered all 65 rows, or stopped by the rule above and said why.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- No prompt text is in a tracked file.

Your reply gives counts only:
- **Rules:** how many pass through, decide alone, and need the model. Where the rules decide, type right n/N and workflow right n/N.
- **Haiku on all 65:** answered, timed out, other failure; type right n/N and workflow right n/N on the answered rows; latency median, 90th percentile and max.
- **Today's v1, end to end:** type right and workflow right out of 65 (sent as typed counts as wrong for both, and is shown separately).
- **Type-map ceiling:** how often the label's own task_type maps to the label's workflow, out of 65. This shows the most any type-based workflow can reach.
- **Workflow confusion:** for Haiku, a table of label workflow against predicted workflow, as counts.
- **Continues-previous split:** Haiku's workflow right on rows that continue the previous turn, versus rows that don't.
- **Cost:** total, or "not measured".

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p except askHaiku's own calls. No replay run and no worktree. No git stash. Do not commit. Never print or quote a prompt or an excerpt in your reply or in any tracked file.

Reply in the reply format: Status, Built, Files changed, Proof (counts only), Not done, Questions, Outside my area.
