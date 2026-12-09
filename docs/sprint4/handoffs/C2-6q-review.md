Task: review moving `progress` from decide_plan to the question workflow (ADR-0012, drafted)
Phase: 1, classifier v2 (ADR-0010, ADR-0011, ADR-0012)
Goal: an independent check that `progress` now routes exactly like `codebase_question` everywhere, and that nothing still ties it to decide_plan. You are read-only: change no file.

Background:
- ADR-0011 (docs/decisions/0011.md) added `progress` under decide_plan, routed like `planning`. That passed review (handoffs/C2-6p-progress-review.md, C2-6p-rereview.md).
- The developer then labelled both blind `progress` rows `workflow = question`. Asked "Should progress sit under the question workflow?", they answered (9 December 2026): "Yes, under question".
- The lead drafted ADR-0012 to supersede ADR-0011's placement. It isn't written yet: it waits for the developer's OK on its wording.
- The builders' brief is handoffs/C2-6q-progress-to-question.md.

What changed in this round (uncommitted; compare with HEAD and with the round-1 state the handoffs describe):
- **gate-classifier:**
  - `WORKFLOW_OF.progress` is now "question", after `concept_question`;
  - the decide_plan prompt line is back to HEAD's wording, and the question line ends with `progress (...)`;
  - rules.json `progress` = RTF, sonnet, answer, backend;
  - the test "progress (ADR-0012)".
  - CLASSIFIER_VERSION goes from 52af6686d800 to 3c83f226849b.
- **router:**
  - `ONE_OFF` gains "progress";
  - the test "progress routes like codebase_question" replaces "progress routes like planning";
  - README's R10 row names a status question.
  - E38 stays at 756.
- **eval:**
  - `WORKFLOW_OF.progress` is 'question';
  - the progress test expects question, and v1's made-up prediction is now codebase_question;
  - the CONTRACT.md paragraph names ADR-0012;
  - the candidate list's intro line was regenerated, with byte-identical row blocks.

Lead's rerun: `bun run test` passes 466 tests with 0 failing; tsc has 0 errors.

Known and pending, so don't report it as a finding: docs/sprint4/plan/06-classifier-and-frameworks.md:5 still says "under decide_plan, with `planning`'s tier, framework and policy". The lead updates it, and ADR-0011's "Superseded by" line, once ADR-0012 is written.

Please check:
1. **Routing:** does `progress` get the same tier, framework, output kind, rewrite policy, floor, delegation (R10 one-off to the scout) and second-job handling as `codebase_question` on every path? Is it out of `hard_reasoning` and `reliable_types`?
2. **Prompt:** apart from the question line, is the system prompt identical to HEAD? Do both schema enums still carry `progress`?
3. **Leftovers:** does any code, test, README, CONTRACT.md or config still tie `progress` to decide_plan or `planning`, apart from the known plan/06 line and the past ADR-0011? Does `config/enhancer.toml`'s question defaults still match the majority rule with `progress` added?
4. **Tests:** does each new or changed test fail when its change is reverted? Check:
   - `progress` back under decide_plan in either `WORKFLOW_OF`;
   - rules.json back to planning's values;
   - "progress" removed from `ONE_OFF`;
   - the prompt's question line without progress.
5. **evals/set/:** no file changed in this round. The candidate list's row blocks are byte-identical, and no label anywhere is `progress` yet.
6. **Privacy:** no prompt text, excerpt or local path in any tracked file.

Rules: give counts and ids only, never prompt text. Don't open evals/set/heldout-answers.md or evals/set/heldout-blind-proposals.jsonl. No paid or live call.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix), then the checks that passed and the commands you ran.
