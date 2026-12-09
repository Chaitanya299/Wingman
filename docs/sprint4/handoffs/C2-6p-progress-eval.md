Task: add the `progress` task type to the evals, and list the rows that may be `progress` (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: the evals accept and score `progress` under decide_plan, and the developer gets a short list of rows to re-check, so they don't re-read every row. Read docs/decisions/0011.md first.

You own: evals/ (as before).
Done by the lead: engine/types.ts already has `"progress"` as the last member of `TaskType`. The gate-classifier agent adds it to engine/classifier/ at the same time; don't touch engine/.

Changes:
1. **evals/classifier-eval.ts `WORKFLOW_OF`:** add `progress: 'decide_plan'` after `planning`. **evals/replay.ts `TASK_TYPES`:** add `'progress'` at the end, matching engine/types.ts.
2. **Loading and scoring:**
   - a dev or held-out label of `progress` loads, and is scored as a decide_plan type;
   - the frozen rules-only and v1 arms never predict it, so they miss those rows; that must not crash;
   - add a test for each. A held-out row with `task_type: progress` passes `loadHeldout`.
3. **evals/CONTRACT.md:**
   - add one line saying ADR-0011 added `progress` under decide_plan;
   - leave the dev-set type table as it is until the developer's re-check changes labels; then the counts are updated with the re-run;
   - keep every PROPOSED marker.
4. **Candidate list, by reading, with no model call:**
   - Write a git-ignored file, evals/runs/progress-candidates.md. List the rows from the 65 dev labels and from the 142 held-out rows that may be questions about where the work stands or what comes next ("where are we", "what's left", "what's next", "status of the sprint").
   - Put the dev set and the held-out set in separate sections. Each row gets its id, its set, its current task type and its text as the skims show it.
   - **For a blind held-out row, show no current type and nothing from evals/set/heldout-blind-proposals.jsonl.** Only the id and the text.
   - At the top, say how to answer: `<id>: type = progress`, or "none". A row not named keeps its label.
   - Check the file with `git check-ignore`.
5. **Change no labels yet,** in the dev set or the held-out set. The developer's answers come through the lead, word for word, with part B.

Done when:
- `bun test evals/` passes, and `bunx tsc --noEmit` shows no error in evals/;
- you report the diff in lines per file, the number of candidate rows (dev, held-out non-blind, held-out blind), and the `git check-ignore` result.
- In your reply, give counts and ids only: no prompt text and no excerpts.

Don't touch: engine/, frameworks/, docs/ (except evals/CONTRACT.md). No paid or live run: the dev-set rerun comes after review and after the developer's re-check, when the lead sends it.
