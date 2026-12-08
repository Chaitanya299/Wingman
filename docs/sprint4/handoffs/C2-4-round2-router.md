Task: step 4 round 2, router part: let the pipeline send the words alone without losing a type's floor
Phase: 1, Stage B wrapper
Goal: fix the whole-step review's finding 3 (handoffs/C2-4-review.md) inside engine/router/.
Read first: handoffs/C2-4d-router-v2.md; engine/router/README.md (R5, R10, R11, E22, E38, E39); engine/pipeline.ts `routedAs()` (the lead's, read only).
You own: engine/router/ only.

The reviewer's finding, word for word:

> **3. Low, latent until step 5 lists reliable types: "pass" and long prompts drop the floor that comes from a risky type.**
> - `routedAs` (`engine/pipeline.ts:248-251`) removes `task_type` and `second_job` so that no routing line is added. That also removes router R5's migration/security type term and the second-job floor (E38/E39). `keepModel` (`pipeline.ts:392`) uses the same view.
> - Scratch check, with `reliable_types` including `security` and a prompt that has no risk keywords and the backend domain (reading diagnose/security, `risk_high` false, Sonnet requested):
>
> | Policy | Model chosen | keepModel(sonnet) |
> |---|---|---|
> | pass | Sonnet | keeps Sonnet |
> | brief | Opus | null (Sonnet refused) |
>
> - Mutation M3 (keepModel without `routedAs`) is caught by no test.
> - Fix: in `routedAs`, fold the dropped types' floor into `risk_high`. Export `RISKY_TYPES` from the router so the set is not copied. Add a test.

Lead's decision: not the fold. Folding a type into `risk_high` only counts where the main job's output is a change. A question whose second job is security or migration (E22, E38) would then lose its Opus floor. Instead, the router takes one more input, and the pipeline stops removing the types:
- `RouteInput.words_only?: boolean` sits at the top level, beside `requested`, not inside `classified`. It is true when the developer's words go alone: the "pass" policy, or a long prompt.
- When it is true:
  - R10 delegates nothing. The turn stays under R8, as it does today for a typeless job: same model, same effort step, same reason wording.
  - R11 returns no side route.
- Nothing else changes, whether it is true or false: the tier pick, both jobs' floors (R5, E22, E38, E39), R6 and allowed_models, the confirm rule, and the reasons.
- When it is false or missing, every decision is byte for byte today's.

Done when:
- `words_only` is in RouteInput, and README rows for R10, R11 and the input table say what it does.
- Tests:
  - with `words_only`, a security or migration type, or a second job of that type under a question, still floors to Opus. A requested Sonnet is refused below it, as without the flag.
  - with `words_only`, a one-off type on a lower tier does not delegate, and an after_main or independent second job gets no side route.
  - a sweep over your existing E-cases with `words_only: false` gives identical decisions.
- `~/.bun/bin/bun test engine/router` passes, and tsc shows no errors in engine/router/.

The lead then passes `words_only` from the pipeline and keepModel, and keeps `task_type` and `second_job` in the route input.
Limits:
- start no `claude -p` run, make no worktree;
- leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged;
- do not commit;
- keep prompt text from evals/ out of code, tests and your reply.

Reply: status, what changed, proof (commands and counts), questions.
