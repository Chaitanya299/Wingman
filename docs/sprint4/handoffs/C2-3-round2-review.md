Task: fixes-only re-review of classifier v2 step 3, round 2
Phase: 1, classifier v2 (ADR-0010)
Goal: Confirm that your round-1 findings on the classifier eval are fixed and that the fixes broke nothing. The lead reran the checks: 58 eval tests and 460 tests pass, and tsc is clean. The CONTRACT diff is additions only (99 lines), engine/ is unchanged, the frozen file has a hash on every row, and no prompt window is in a tracked file.
Read first:
- docs/sprint4/handoffs/C2-3-round2.md: your findings word for word, plus the lead's decisions on findings 2, 4, 5, 6 and 8, which the fixes follow;
- the eval agent's per-finding proof, summarised below.
Review: evals/classifier-eval.ts, evals/classifier-eval.test.ts, and the "Classifier (ADR-0010)" section of evals/CONTRACT.md (`git diff evals/CONTRACT.md`).

The eval agent reports:
- every finding fixed;
- each finding's test fails when that one fix is reverted to its round-1 lines;
- v1 re-frozen with hashes. It matches step 2's recorded v1 on 65 of 65 by type and sent as typed. Only risk_high changed, on 3 no-answer rows, from null to false.
- the rules-only arm's risk went from 1/10 recall and 0 false positives to 2/10 and 3, because finding 2 keeps the floor on unsure rows.

Check:
1. Each of findings 1–8 is fixed as the round-2 handoff decided. For finding 1, try your `.env` scenario again.
2. Each test gap you listed is closed, and each new test would fail on the round-1 code.
3. Nothing new is broken:
   - the live path's isolation flags, the 4 s limit and the stop rules;
   - no stray process;
   - privacy, in the outputs and in tracked files;
   - nothing outside the Classifier section of CONTRACT.md.
4. `unsureRisk` matches what `unsure()` passes to `route()`, which is the rules' result with no second type.

Limits: read-only. Change no file. No claude -p, Haiku or replay run; `bun test` and tsc are fine. Never print or quote a prompt or an excerpt.

Reply: a verdict (pass or needs changes), then any finding with file:line, severity, a failing scenario and the smallest fix.
