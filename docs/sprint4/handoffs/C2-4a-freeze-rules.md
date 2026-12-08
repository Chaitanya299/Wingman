Task: classifier v2 step 4a: freeze the rules-only arm, and cut the classifier eval loose from v1's code
Phase: 1, classifier v2 (ADR-0010)
Goal: Step 4 deletes v1's type scoring, `needs_model`, today's `classify()` shape and the Haiku type call. Before any of that lands, evals/classifier-eval.ts reads v1 and rules-only only from frozen files, so both arms survive with no v1 code. Free: no model call.
Read first:
- your own evals/classifier-eval.ts and evals/classifier-eval.test.ts;
- docs/decisions/0010.md, the "Deleted" paragraph;
- docs/sprint4/handoffs/C2-3-classifier-eval.md (the arms).
You own: evals/classifier-eval.ts, evals/classifier-eval.test.ts, and git-ignored output under evals/runs/. Touch nothing else.
Inputs from earlier tasks:
- evals/runs/classifier-v1-frozen.jsonl: v1 frozen, with id and text hash per row (step 3);
- evals/prompts.jsonl: the 65 confirmed rows (git-ignored);
- the git tag `classifier-v1`, which the lead created on `3a38701`. That commit can remake both frozen files after the deletion.
Shared types: `ClassifierResult` and `TaskType`. `ClassifierResult` changes in step 4: v1 fields such as `decided_by`, `clarity_score`, `gate` and `missing` go away. After this task the eval does not use `ClassifierResult`.

What to do

1. Freeze the rules-only arm the way v1 is frozen. `--freeze-rules` writes git-ignored evals/runs/classifier-rules-frozen.jsonl, one row per prompt with id, text hash and pred. It refuses a second freeze with exit 2. The rules-only arm is then read from that file, with the same id and hash checks as v1.
2. Run the freeze now, on today's code. Then confirm the three free arms give exactly step 3's numbers: workflow right of 65 is pass-through 0, rules-only 5 and v1 frozen 42. Every other metric must be unchanged too (weighted cost, ask, risk, second job, per type).
3. Remove the v1 engine code the frozen files now replace:
   - remove `classify`, `rewrite`, `askHaiku`, `HAIKU_TIMEOUT_MS`, `ClassifierResult`, `v1Pred`, `unsureRisk`, `freezeV1`, the rules arm's live computation, both freeze options and the v1 `--live` arm;
   - put one comment where that code was: the frozen files can be remade from the tag `classifier-v1`.
4. Keep the rest:
   - the control-message check, calling `controlMessage()` from engine/gate.ts, whose signature stays the same in step 4, instead of `decide()`;
   - the scoring, the metrics, the cost weights and the flip rate;
   - the live wrapper (`--wrap`, `childEnv`, `--no-env-file`, the coded call log and the stop rules), because step 5's v2 arm reuses it;
   - the comment marking where the v2 arm goes. Step 5 adds that arm, so don't write a stub.

   If a test of the flip rate or the wrapper drove the v1 live arm, move it to a fake classifier call that lives in the test.

Done when:
- evals/runs/classifier-rules-frozen.jsonl exists with 65 rows, and its ids and hashes match evals/prompts.jsonl.
- The three free arms report step 3's numbers exactly.
- `grep -nE "classify|askHaiku|rewrite\(|ClassifierResult|decided_by|HAIKU_TIMEOUT_MS|decide\(" evals/classifier-eval.ts evals/classifier-eval.test.ts` finds nothing, apart from the comment naming the tag.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- No prompt text is in a tracked file.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p, Haiku or replay run in this task. No worktree, no git stash. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git: the repo is public. Never print or quote a prompt or an excerpt, in your reply or in any tracked file. Do not commit; the lead commits.

Reply in the reply format: Status, Built, Files changed, Proof (counts only), Not done, Questions, Outside my area.
