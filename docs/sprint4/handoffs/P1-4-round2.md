Task: P1-4 round 2: router, review fixes
Phase: 1, Stage B wrapper
Goal: Fix the reviewer's findings for the router and apply the lead decisions.
You own: engine/router/ (code, tests, README.md) and the [routing] part of config/enhancer.toml. Touch nothing else.
Inputs: the review (handoffs/P1-3-4-review.md was its task). It passed: the effort citation (model-config page: Fable and Opus, Sonnet, Haiku 5.5 accept low to max, default medium), Route fields, switchCost 0 with a comment, [routing] read from the TOML, no second copy of the per-type table. The reviewer's probe script is in the session scratchpad (router-check.ts, tomlt/); you may read them.
Shared types: unchanged. Do not change engine/types.ts.

Lead decisions
A. Risk floor (from your round-1 questions): the Opus floor follows risk "high", not the devops_config task type or the infra domain. Remove devops_config and infra from the floor sets, so plan/06 and plan/08 agree. Update R5 in the README.
B. A Sonnet side job goes to the builder; a new task on a different tier gets a new session: both as you built them.
C. Finding 11: add the main session's model and effort for the turn to the router's own Decision type (for example session_model and session_effort), set on every turn. On a delegate turn they are the session's own model and its base effort; the pipeline passes these to the driver, never route.model. Document it in the README.
D. Finding 12: delegate only when the route's model equals the model the subagent file pins (builder sonnet, helper haiku, reviewer opus, scout sonnet, from claude/agents/*.md). Otherwise the turn stays in the main session under R8. Keep the pins as a small map in the router, with a test that reads claude/agents/*.md and fails if a pin changes. Update R10 and R11.
E. Finding 14: keep R8. plan/08 says "Stay, adjust effort if needed" and "Reach for effort first ... changing effort keeps the cache", so one effort step on a single turn is within the plan. Make the README cite those two lines.
F. Finding 15: the policy is read at run time, as plan/08 says ("The policy file sets which one a team starts from"). index.ts must not import config/enhancer.toml at module level; route() takes the parsed config as an argument, and parseConfig() stays exported. Tests read the file themselves. The README says the pipeline reads the file at run time.
G. Finding 13, 16, 17, 18: take the reviewer's smallest fixes.
H. Finding 10: the tsc error is in engine/rewriter.test.ts, which the framework agent is fixing now; not yours.

Reviewer's findings for P1-4, word for word
11. [P1-4] A delegated main job has no main-session model or effort.
    - Where: `engine/router/index.ts:207-211` (`make("delegate", want, baseEffort(want), …)`), and `README.md:13`, which says only that `r` "goes into the decision log".
    - Evidence: a mid-task housekeeping turn on an Opus session returns `{"model":"haiku","effort":"low","mode":"delegate","delegate_to":"helper"}`. The session's own model and effort for that turn are nowhere in the `Decision`.
    - Effect: a loop that passes `route.model` and `route.effort` to the driver would switch the main session to Haiku, which is the switch delegation is meant to avoid.
    - Smallest fix: add `session_model` and `session_effort` to the router's own `Decision` type (not `types.ts`), or state in the README that a delegate turn runs on `session.model` at its base effort.

12. [P1-4] A delegated route's model is not enforced by the agent file.
    - Where: `claude/agents/helper.md:5` pins `model: haiku`. `index.ts:111` says "each one's own model field matches its usual tier".
    - Evidence:
      - Edge case E28 (`README.md:86`) routes housekeeping to "helper on Sonnet" when Haiku is not allowed.
      - A high-risk housekeeping `command` mid-task on a Fable session routes to `{"model":"opus","delegate_to":"helper"}`.
    - Why it matters: per verified-flags row 6, a per-invocation model outranks the agent file. Without one, the helper runs on Haiku. That breaks 8.7 (allowed models) in E28 and 8.8 (risky work never below Opus) in the second case.
    - Smallest fix: state in the README (rule R11) that when `route.model` differs from the agent's own model, the brief must pass the model per invocation. Alternatively, do not delegate when they differ.

13. [P1-4] A same-tier side job is dropped when the main job is itself delegated.
    - Where: `engine/router/index.ts:231` compares the side job's tier against `mainTier`, which `:242` passes as `main.route.model`. That is the delegate's tier, not the session's.
    - Evidence: a mid-task codebase question plus a writing side job on an Opus session gives main = scout on Sonnet and `side: null`. "One brief" then means the writing job rides with the read-only scout (`tools: Read, Grep, Glob`). Rule R11 says a lower-tier side job goes to a subagent.
    - Smallest fix: compare against `session.model ?? main.route.model` when `main.route.mode === "delegate"`, or return the side job as its own delegate.

14. [P1-4] Differs from the plan: effort drops mid-task.
    - Where: `engine/router/index.ts:213` and README rule R8 (`:41`).
    - Evidence: a routine lower-tier turn mid-task gets one effort step down. Edge case E5: a bug fix on an Opus session gets `"effort":"low"`.
    - plan/08's diagram for a downward move says "Stay, or delegate the piece to a subagent" and does not lower effort. The acceptance criterion speaks of routine *stretches*, not a single turn. The developer decides.

15. [P1-4] The routing policy is frozen into the compiled binary.
    - Where: `engine/router/index.ts:6` and `:65` import `config/enhancer.toml`, which Bun inlines at build time.
    - Evidence: in a scratch test I compiled an entry that imports a TOML file, then edited the file. The binary still printed the old value, `{"routing":{"default_tier":"opus"}}`.
    - Effect: `dist/wingman` ignores edits to `allowed_models` and `default_tier` until it is rebuilt. plan/08 says "the policy file sets which one a team starts from". I am not sure whether a build-time policy is intended.
    - Smallest fix: the pipeline reads the TOML at run time and passes `parseConfig(...)` as `cfg`; the README notes this.

16. [P1-4] An unknown context size never asks.
    - Where: `engine/router/index.ts:202` and `:14`, and edge case E34 (`README.md:92`).
    - Evidence: a context size of 0 or NaN never sets `ask`. With NaN, a Fable request mid-task gives the reason "re-reads ~NaNk tokens" and `ask:false`. A large re-read can skip the plan/08 guardrail when the size is unknown.
    - Smallest fix: treat a non-finite or missing context size as large (ask), or reject it.

17. [P1-4] A test pins a policy value.
    - Where: `engine/router/router.test.ts:181` asserts `CONFIG.default_tier` is `"opus"`.
    - Effect: a team that sets `"sonnet"`, as plan/08 allows, fails `bun test`.
    - Smallest fix: assert only that `parseConfig` accepts the file.

18. [P1-4] Two edge cases have no test rows.
    - Edge cases E32 and E33 (`README.md:90-91`) have none; the prompt asks for one row per edge case.
    - E33 (no flip-flopping) can be tested with a short sequence of turns.

Done when: lead decisions A to G are applied and findings 11 to 18 are fixed or answered, each with a table row built from the reviewer's evidence (the Opus housekeeping turn keeps session_model opus; E28 and the high-risk Fable housekeeping case no longer delegate to a helper pinned to another model; the delegated codebase question keeps its writing side job; NaN and 0 context sizes ask; E32 and E33 have rows; a devops_config change with risk below high is not floored). bun test engine/router passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors in engine/router/. Show the updated README rules.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
