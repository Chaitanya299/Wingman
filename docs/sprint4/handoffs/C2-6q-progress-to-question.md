Task: move the `progress` task type from decide_plan to the question workflow (ADR-0012, superseding ADR-0011's placement)
Phase: 1, classifier v2 (ADR-0010, ADR-0011, ADR-0012)
Goal: `progress` is a question type, routed exactly like `codebase_question`.

Decision: the developer labelled both blind `progress` rows `workflow = question`, and the skim defines question as "answer only". Asked "Should progress sit under the question workflow?", the developer answered (9 December 2026): "Yes, under question". The lead records it as ADR-0012, which supersedes only ADR-0011's placement. The type and its meaning stay as ADR-0011 gives them.

Each agent does only its own section. No paid or live call. Commit nothing.

## gate-classifier: engine/classifier/
1. **`WORKFLOW_OF`:** `progress: "question"`, placed after `concept_question`.
2. **System prompt:**
   - The decide_plan line goes back to its HEAD wording, exactly: `- decide_plan: choose or plan. design_decision (which option, X vs Y), planning (steps, roadmap, breakdown)`.
   - The question line becomes: `- question: wants an answer, no edit. codebase_question (how this repo works, where something is), concept_question (a general concept), progress (where the work stands: what is done, left or next)`.
   - Leave every other line unchanged.
3. **rules.json:** set `progress` to `codebase_question`'s values: framework RTF, tier sonnet, output answer, domain backend. Leave it out of `hard_reasoning`.
4. **Test:** change the `progress` test so it checks question, and so `combine()` gives `progress` the same result as `codebase_question`, apart from task_type.
5. **Report:** the new CLASSIFIER_VERSION; the diff against HEAD in lines per file; `bun test engine/classifier engine/gate.test.ts`.

## router: engine/router/
1. Add `"progress"` to `ONE_OFF` (index.ts:107), so a one-off status question can go to the scout like a codebase question (R10).
2. Replace the "progress routes like planning" test with "progress routes like codebase_question", over the same combinations. E38's count stays 756.
3. In README.md's R10 row, add a status question (`progress`) next to the codebase question. Change nothing else.
4. **Report:** the diff in lines per file; `bun test engine/router`.

The router test reads rules.json, which gate-classifier changes at the same time. If the router tests fail only because rules.json still says planning's values, wait for that change and rerun.

## eval: evals/
1. **`WORKFLOW_OF` in classifier-eval.ts:** `progress: 'question'`, after `concept_question`.
2. **Test:** the `progress` test scores the label as question.
3. **CONTRACT.md:** the ADR-0011 paragraph also says ADR-0012 put `progress` under question. CONTRACT.md:67 still waits for the dev-set rerun.
4. **Candidate list:** if progress-candidates.md or progress.ts says "decide_plan" anywhere, change it to question and regenerate. The row blocks must be byte-identical. Change no label.
5. **Report:** the diff in lines per file; `bun test evals/`; whether the candidate list changed.

Give counts and ids only, never prompt text.
