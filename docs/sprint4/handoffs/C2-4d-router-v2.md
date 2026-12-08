Task: classifier v2 step 4d: the router reads the v2 result
Phase: 1, classifier v2 (ADR-0010)
Goal: `route()` works on ADR-0010's ClassifierResult, which changes in four ways:
- task_type can be null;
- second_job replaces second_type;
- risk_high replaces risk;
- decided_by is gone.

Reasons name the workflow when there is no type.
Read first:
- docs/decisions/0010.md, the Decision section (routing and the second job);
- docs/sprint4/classifier-v2-proposal.md §3.3, steps 5 to 7;
- engine/types.ts, the Classifier section, which is new in this step;
- your own engine/router/index.ts, README.md and router.test.ts.
You own: engine/router/. Touch nothing else.
Inputs from earlier tasks: ADR-0010, approved by the developer on 7 December 2026.
- The classifier's combiner now builds tier_hint: the workflow's default tier, or the type's tier when the type is measured reliable, lifted to at least Opus for large code changes.
- task_type and second_job's type are null unless that type is measured reliable. The reliable list stays empty until step 5, so for now they are always null.
Shared types (changed in this step by the lead):
- `ClassifierResult` has `workflow`, a nullable `task_type`, `second_job` ({task_type, relation: after_main | independent | same_brief} or null) and `risk_high`.
- These fields are removed: `decided_by`, `second_type` and `risk`.
- `domain`, `output_kind` and `tier_hint` are unchanged.

What to change

1. **`RouteInput.classified`** picks `workflow`, `task_type`, `second_job`, `risk_high`, `domain`, `output_kind` and `tier_hint`.
   - `decided_by` and the "unsure classification" branch go. The pipeline now sends an unsure prompt as typed and calls `route()` with the session's model as `tier_hint`.
   - The router never sees the "unknown" workflow, because the pipeline sends those prompts as typed. Still accept it in the type, and treat it like a null type.
2. **The floor (R5):** the same rule, read from `risk_high`, a risky type when one is set, or the security domain.
3. **With task_type null:**
   - no delegation, because `agentFor` needs a type;
   - reasons name the workflow, for example "change task", instead of the type.
4. **The side job** comes from `second_job.task_type`. Its relation decides what the side job needs:
   - after_main: "result";
   - independent: "nothing";
   - same_brief: "context", so it stays in one brief.

   Remove the `side_needs` input and its default (tests needed "context", everything else "result"); the relation replaces both. With no second_job, there is no side job.
5. **The tier:** `tier_hint` as given, then the Fable rule, the floor and allowed_models, all unchanged.
6. **README.md:** update the rules (R numbers) and the edge cases to match.
7. **Tests:**
   - every rule that changed;
   - a null task_type: no delegation, and the reason names the workflow;
   - each relation;
   - the floor from risk_high alone, from a risky type alone, and from the security domain alone.

   Adapt the existing cases. Where an input means the same thing as before, the outcome must stay the same.

Done when:
- `~/.bun/bin/bun test engine/router` passes.
- `~/.bun/bin/bunx tsc --noEmit -p .` shows errors only in files outside your folder. List them under "Outside my area". The classifier, the rewriter and the lead's pipeline are changing at the same time.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p call. No worktree, no git stash. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git: the repo is public. Do not commit; the lead commits.

Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
