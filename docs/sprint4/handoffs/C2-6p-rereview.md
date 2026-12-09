Task: fixes-only re-review of the `progress` round 2 (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: confirm the round 2 fixes for findings 1–4 of handoffs/C2-6p-progress-review.md, and that nothing else changed. You are read-only: change no file.

What round 2 did (handoffs/C2-6p-round2.md; the lead did finding 4):
1. **Candidate list:**
   - The 3 blind ids c-4bdb9c1207, 20b07f9cb2 and fe652ddd87 are out of evals/runs/progress-candidates.md: 3 dev rows and 8 held-out rows remain.
   - progress.ts refuses to list a blind row.
   - The 3 ids are recorded for part B in the git-ignored evals/set/heldout-blind-proposals-excluded.jsonl.
   - The proposals file, heldout.jsonl and heldout-context.jsonl are byte-identical.
2. **Skims:** `progress` comes after `planning` in the skim template's `task_type` line (assemble.ts). Each of the four skims changed header line 14 only, and the row blocks are byte-identical.
3. **CONTRACT.md:48** now says "13 of the 21".
4. **Lead:** one sentence in docs/sprint4/plan/06-classifier-and-frameworks.md, line 5, points to ADR-0011.

Lead's rerun:
- 466 tests pass, and tsc has 0 errors.
- The 11 candidate ids each appear once; the 3 blind ids appear 0 times.
- All 4 skims list `progress`.
- The exclusion file is git-ignored and has 3 rows.

Since round 1 the lead also wrote evals/set/heldout-answers.md (git-ignored): the developer's first held-out answers, kept word for word. That file is not part of this review. Don't quote it.

Please check:
- each fix as above;
- that no file under evals/set/ changed apart from the two new git-ignored files;
- that the tracked diff has no change since round 1 other than CONTRACT.md:48 and the plan/06 sentence;
- that no prompt text, excerpt or local path is in any tracked file.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix). Give counts and ids only.
