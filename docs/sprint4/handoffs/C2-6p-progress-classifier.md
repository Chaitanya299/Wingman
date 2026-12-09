Task: add the `progress` task type to the classifier (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: the classifier can return `progress` under decide_plan, and routes it exactly as it routes `planning`. Read docs/decisions/0011.md first.

You own: engine/classifier/index.ts, engine/classifier/rules.json, engine/classifier/classifier.test.ts.
Done by the lead: engine/types.ts already has `"progress"` as the last member of `TaskType`. With it, `bunx tsc --noEmit` fails only at engine/classifier/index.ts:63 (and at evals/classifier-eval.ts:35, which the eval agent fixes).

Changes:
1. **`WORKFLOW_OF`:** add `progress: "decide_plan"`, right after `planning`.
2. **System prompt, the decide_plan line:** use exactly this wording, so v2 can tell the two apart:
   `- decide_plan: choose or plan. design_decision (which option, X vs Y), planning (make steps, a roadmap or a breakdown), progress (where the work stands: what is done, left or next)`
   Leave every other line unchanged.
3. **rules.json `types`:** add `"progress"` with the same values as `planning`: framework Plan, tier opus, output plan, domain backend. Don't add it to `hard_reasoning`, since `planning` isn't there. Add no keyword or trigger rule for it: rules give facts only (ADR-0010).
4. **CLASSIFIER_VERSION** changes by itself, because it hashes the prompt and the schema. Report the old and new values.
5. **Tests:**
   - one test that `progress` maps to decide_plan, and that the parser accepts it as `task_type` and as `second_job.task_type`;
   - the existing tests that walk every type (the prompt-line check, the schema enum, rules.json keys) must still pass;
   - check that removing `progress` from the prompt line, from `WORKFLOW_OF` or from rules.json makes a test fail, and say which test.

Done when:
- `bun test engine/` passes;
- `bunx tsc --noEmit` shows no error in engine/;
- you report the diff in lines per file, the two CLASSIFIER_VERSION values, and the three mutation checks.

Don't touch: engine/types.ts, engine/router/, frameworks/, evals/, docs/. No paid or live call.
