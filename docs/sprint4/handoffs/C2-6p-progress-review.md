Task: review the `progress` task type (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: an independent check that `progress` is added everywhere it must be, routes exactly like `planning`, and leaks no blind label. Read docs/decisions/0011.md first. You are read-only: change no file.

What changed (uncommitted, `git diff` plus the new files):
- **Lead:**
  - engine/types.ts: `"progress"` added at the end of `TaskType`;
  - docs/decisions/0011.md is new;
  - docs/decisions/0010.md: only its "Superseded by" line changes.
- **gate-classifier** (handoffs/C2-6p-progress-classifier.md):
  - engine/classifier/index.ts: `WORKFLOW_OF` and the decide_plan prompt line;
  - rules.json: a `progress` row equal to `planning`'s;
  - one new test.
  - CLASSIFIER_VERSION goes from 4decad62dbc9 to 52af6686d800.
- **router** (handoffs/C2-6p-progress-router.md): engine/router/router.test.ts. E38's count goes from 720 to 756, and a new test checks that "progress routes like planning".
- **eval** (handoffs/C2-6p-progress-eval.md):
  - evals/classifier-eval.ts `WORKFLOW_OF`;
  - evals/replay.ts `TASK_TYPES`;
  - one new test;
  - one CONTRACT.md paragraph;
  - a git-ignored candidate list, evals/runs/progress-candidates.md, written by evals/runs/heldout-build/progress.ts: 3 dev rows, 8 labelled held-out rows and 3 blind held-out rows.

Lead's rerun: `bun run test` passes 466 tests with 0 failing, `bunx tsc --noEmit -p .` shows 0 errors, and `git check-ignore` matches both git-ignored files.

Please check:
1. **Missed places:** is there any other place in engine/, frameworks/, bin/, evals/ or config/ that lists, counts or maps the task types and is now wrong or incomplete? Include docs that state "20 types" as a current fact, outside past ADRs and handoffs.
2. **Routing:** does `progress` get the same tier, framework, output kind, rewrite policy, floor and delegation as `planning` on every path? Does it stay out of `hard_reasoning` and `reliable_types`?
3. **The prompt line:** is the decide_plan line exactly the handoff's wording, with every other line of the system prompt unchanged? Does the schema enum carry `progress` for both `task_type` and `second_job.task_type`?
4. **Blind safety:**
   - Does the candidate list show any type, pre-fill or proposal for its 3 blind rows?
   - Does progress.ts read evals/set/heldout-blind-proposals.jsonl, or any blind row's value?
   - Did any file under evals/set/ change? Compare modification times or hashes against the part A build if you can.
5. **Tests:** does each new test fail when its change is reverted? Check:
   - `progress` removed from the prompt line, from `WORKFLOW_OF` (in both files), from rules.json and from replay.ts;
   - the router test with 720 restored.
6. **Privacy:** no prompt text, excerpt or local path in any tracked file.

Report: pass or needs changes. Number each finding, with file:line, a severity, and the smallest fix. Give counts and ids only, never prompt text.
