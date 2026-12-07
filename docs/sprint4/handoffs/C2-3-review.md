Task: review classifier v2 steps 2 and 3: the classifier eval script and the classifier section of the contract
Phase: 1, classifier v2 (ADR-0010)
Goal: v2 (step 4) will be judged by this script and these targets, so they have to be right before v2 is built. Nothing here is committed yet. The lead reran the checks: 45 eval tests and 447 tests pass, tsc is clean, and the v1 arm's main numbers were recomputed independently.
Read first:
- docs/sprint4/handoffs/C2-2-v1-haiku-measure.md and C2-3-classifier-eval.md (what was asked);
- docs/sprint4/classifier-v2-proposal.md, §3.2 to §4;
- docs/decisions/0010.md.
Review:
- evals/classifier-eval.ts and evals/classifier-eval.test.ts (new, untracked);
- the new "Classifier (ADR-0010)" section at the end of evals/CONTRACT.md (`git diff evals/CONTRACT.md`).

Check especially:
1. **Metric definitions:**
   - precision and recall for ask, risk and second job;
   - how "sent as typed" is counted in each;
   - the cost weights as the handoff states them;
   - per-type accuracy and the 80% mark;
   - percentiles and the flip rate.
   Is any number on the report computed in a way that would flatter or punish an arm unfairly?
2. **The v1 freeze:** does `v1Pred` match what today's code actually does?
   - the ask via `rewrite()`;
   - the risk rule copied from `floorOf` in engine/router/index.ts;
   - the second job;
   - sent as typed on no pick.
   Does the freeze refuse to overwrite, and can a later run quietly read stale or mismatched data?
3. **The live path and its wrapper (`--wrap`):**
   - the plan sign-in only, with no API key or auth token reaching claude;
   - askHaiku's isolation flags kept;
   - the 4 s limit honoured;
   - the stop rules ($1 and 5 failures in a row) across `--runs N`;
   - nothing of the prompt or reply logged;
   - a killed call leaves no stray process.
4. **Privacy:** no prompt text or excerpt in any tracked file, or in the run outputs beyond ids, labels and predictions. Every output stays under the git-ignored evals/runs/.
5. **The CONTRACT section:**
   - The statistics claims: 30 of 30 gives a 95% lower bound of about 89%, and about 300 rows are needed to show 99%.
   - The minimum counts.
   - Whether the targets and the ship rule match §4 and ADR-0010.
   - Every number is marked PROPOSED.
6. **Tests:** does each test fail if the logic it covers breaks? Is any live call possible from the tests?

Limits: read-only. Change no file. No claude -p, Haiku or replay run; `bun test` and tsc are fine. Never print or quote a prompt or an excerpt from evals/prompts.jsonl or evals/runs/ in your reply.

Reply: a verdict (pass or needs changes), then findings with file:line, severity, a failing input or scenario, and the smallest fix. Then what you covered, and any test that claims more than the code guarantees.
