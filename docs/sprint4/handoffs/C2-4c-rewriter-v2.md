Task: classifier v2 step 4c: the rewriter acts on the v2 result: one question, then pass, facts or brief
Phase: 1, classifier v2 (ADR-0010)
Goal: The rewriter follows ADR-0010. It asks the one question the classifier kept, using a new `value` slot. Otherwise it applies the workflow's policy:
- pass: send as typed;
- facts: add repo facts only, with no rewording;
- brief: the framework brief.
Read first:
- docs/decisions/0010.md and docs/decisions/0008.md. Sprint 3 found that rewording without a question lost to the typed prompt, and that asking for a value only the developer knows won.
- docs/sprint4/classifier-v2-proposal.md §3.3, steps 3 to 5.
- engine/types.ts, the Classifier section, which is new in this step.
- Your own engine/rewriter.ts, frameworks/ and their tests.
- prompt-enhancer/hooks/checks.js, read only: `checkRewrite`, `checkAsk` and `checkOptions`.
You own: engine/rewriter.ts, engine/rewriter.test.ts and frameworks/. Touch nothing else.
Inputs from earlier tasks: the developer's decisions.
- 7 December 2026: ADR-0010 approved. Every workflow's policy is "pass" until the P1-7 replay sets it.
- 8 December 2026, long prompts: "Check, never rewrite". A prompt over the length limit is classified for routing and risk only. It is never asked about and is sent exactly as typed.
Shared types (changed in this step by the lead): `ClassifierResult` has a new shape.
- **New fields:** `workflow`, `ask` ({slot, question} or null), `policy`, `risk_high`, `second_job`, `long` and `reading`.
- **Now nullable:** `task_type` is null unless the model's type fits the workflow and is measured reliable.
- **Removed:** `Gate`, `clarity_score`, `gate`, `ambiguity`, `confidence`, `decided_by`, `missing`, `second_type` and `risk`.
- **Unchanged:** `framework`, `size`, `context_need`, `output_kind`, `domain`, `mentions`, `modifiers` and `tier_hint`. `framework` already holds the type's framework or the workflow's.
- **New type** `AskSlot`: value, target, symptom, repro, options, audience, sample.

What to build

1. **The question.** If there are no answers yet and `result.ask` is set, return `{ kind: "ask", questions: [{ slot, q }], interview }`, with at most one question.
   - q is the classifier's question when it passes the plugin's question check (from checks.js; say which check you used). Otherwise it is the slot's template question.
   - Add a template question for the `value` slot: something only the developer knows, such as a separator, a threshold or a currency.
   - `interview` is true when the result has the `interview` modifier.
   - A long prompt never gets a question. The combiner already drops it; check anyway.
2. **The policy,** when there is no question or once it is answered:
   - **pass:** the prompt as typed. With answers, the prompt followed by one `<slot>: <answer>` line per answer (today's fallback form).
   - **facts:** the prompt and any answers, word for word, plus repo facts only:
     - the pointers, screened as today;
     - the check commands;
     - the one-line guardrail, for risk_high work in the change or diagnose workflow.

     No framework steps, no role and no rewording. It must pass the guard, or it falls back to pass.
   - **brief:** today's full brief from `result.framework`, with the answers, the modifiers and the role, under the same guard, size cap and drops as today. task_type may be null, so every template must work without it.
   - A long prompt (`result.long`) is always pass, whatever the policy says.
3. **Delete what the clarity gate drove:** `r.gate`, the light versus full rewrite, and the questions driven by `missing`.
   - Templates' `when` slots now open only from answers.
   - Say how you handled `MissingFact`, and whether engine/types.ts can drop it. Put that under "Outside my area".
4. **Tests:**
   - each policy, and answers under each one;
   - the question path: the model's wording kept, a refused wording replaced by the template, and the `value` slot;
   - a long prompt;
   - a null task_type through every template;
   - the guardrail line under facts: added on risk_high change or diagnose work only;
   - the guard fallbacks.

Done when:
- `~/.bun/bin/bun test engine/rewriter.test.ts frameworks` passes.
- `~/.bun/bin/bunx tsc --noEmit -p .` shows errors only in files outside your folder. List them under "Outside my area". The classifier, the router and the lead's pipeline are changing at the same time.
- Every test prompt is made up; no prompt text from evals/ is in a test.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p call. No worktree, no git stash. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git: the repo is public. Do not commit; the lead commits.

Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
