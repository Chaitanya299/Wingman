Task: P1-1 follow-up: let the pipeline pass in the task type a Haiku call chose
Phase: 1, Stage B wrapper
Goal: The pipeline (P1-5, lead) makes one Haiku call when classify() returns decided_by "needs_model". That call only picks the task type (and the second type, when there are two jobs). classify() must then rebuild the whole result for that type, so the Haiku path returns the same shape as rules (checklist 6.13) and every type-derived field (framework, output_kind, missing, size, risk, context_need, domain, tier_hint, modifiers) stays consistent.
You own: engine/classifier/ (index.ts, classifier.test.ts). Touch nothing else. P1-1 is committed (1b48857); this is a small change on top.
Shared types: unchanged. ClassifierResult already has decided_by "haiku".

Lead decisions
- Add to SessionContext: `task_type?: TaskType | null` and `second_type?: TaskType | null`, documented as "set only by the pipeline, from the Haiku call; never from the prompt".
- When ctx.task_type is a valid TaskType: use that type as `t` (instead of the ranked top, also when the rules scored 0 points), use ctx.second_type as second_type when it is a valid TaskType different from t (else null), and return decided_by "haiku". Everything else is computed exactly as now, from that `t`. confidence stays the rules' own figure (it records how sure the rules were).
- An unknown string in either field is ignored, as if it were absent (the value comes from a model's reply).
- Without ctx.task_type, behaviour is unchanged: every existing test passes untouched.

Done when: tests show (1) a prompt the rules mark needs_model, re-classified with task_type set, returns decided_by "haiku", that task_type, and the framework, tier_hint and output_kind of that type from rules.json; (2) second_type set to the same type as task_type gives null; (3) an unknown task_type string gives the rules' own result; (4) all earlier classifier and gate tests pass. ~/.bun/bin/bun test engine passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
