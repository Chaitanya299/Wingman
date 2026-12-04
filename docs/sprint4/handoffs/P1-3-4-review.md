Task: P1-3 and P1-4 review: headless driver and Phase 1 router
Phase: 1, Stage B wrapper
Goal: Check the driver (P1-3) and the router (P1-4) against their prompts and the plan before they are committed. Give each its own verdict.
Read first: docs/sprint4/prompts/driver.md and docs/sprint4/prompts/router.md (acceptance criteria and checks); docs/sprint4/handoffs/P1-3.md and P1-4.md; docs/sprint4/verified-flags.md rows 1, 2, 3, 11, 12 and 13; plan/08-model-router.md; the split jobs part of plan/06-classifier-and-frameworks.md; plan/09-integration.md "Data contracts"; engine/types.ts.
Code: drivers/headless.ts, drivers/headless.test.ts, drivers/fake-claude.ts, drivers/smoke.ts, drivers/text-imports.d.ts; engine/router/ (index.ts, router.test.ts, README.md) and the [routing] part of config/enhancer.toml.
You own: nothing. Read-only: change no files.
Shared types: TurnRequest, TurnResult, TurnFailure, TurnOutcome, ClaudeJsonResult, ModelUsage, Route, ClassifierResult, Tier, Effort, PermissionMode.

Lead decisions already made (do not report these as findings):
- Driver: a request the driver refuses (bad model, effort or mode, a session id or allow-list entry starting with "-", budget 0 or less) comes back as {kind:"process", exit_code:null, stderr:"wingman refused the turn: ..."}; no new TurnFailure kind.
- Driver: duration_ms is wall time including start-up, because that is what the developer waits for.
- Driver: drivers/text-imports.d.ts stays where it is until a second module embeds .md files.
- Driver: installClaudeFiles has no guard against ~/jarvis; the live-test scripts (smoke.ts, evals/replay.ts) carry the worktree check, and the product installs wherever the developer runs it.
- Driver: whether modelUsage is cumulative on --resume is open until the smoke test; the decision log handles it after.
- Router: the Opus floor follows risk "high", not the devops_config task type or the infra domain; devops_config and infra come out of the floor sets. This change is pending and goes back to the router agent with your findings.
- Router: a Sonnet side job goes to the builder; a new task on a different tier gets a new session.

Done when: two verdicts (P1-3: pass or needs changes; P1-4: pass or needs changes) with numbered findings, each with file, line and evidence, each marked P1-3 or P1-4. Check in particular:
Driver (P1-3)
1. Safety. The child environment has no ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_PROFILE, EVAL_* or CLAUDE* except CLAUDE_CODE_OAUTH_TOKEN, and CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1 is set after the filter. Never --bare, never a bypass mode. No value from the request can be read as a flag (the prompt goes on stdin; check session id, model, effort, mode, allow-list entries and budget). --max-budget-usd is always passed.
2. runTurn never throws: every failure path returns a TurnFailure, including a missing binary, a crash with no result event, a truncated or non-JSON stream line, and a timeout. On timeout and on Ctrl-C of the parent, no claude process is left running (does SIGTERM reach claude's own children?).
3. Parsing uses the verified field names (usage snake_case, modelUsage camelCase), turn_cost_usd = total_cost_usd minus the previous total, and missing optional fields do not break it.
4. startup_ms and duration_ms are measured as the handoff says.
5. installClaudeFiles never overwrites or deletes, stops before writing on any conflict, and cannot be steered outside <target>/.claude/ (symlinked folders, odd target paths).
6. smoke.ts refuses anything but a git worktree of ~/jarvis under ~/jarvis-worktrees/ before it installs or runs anything. The tests never start the real claude and never touch ~/jarvis.
Router (P1-4)
7. Each acceptance criterion in its prompt and P1-4.md: tier from tier_hint with no second copy of the per-type table; risky work never below Opus (8.8); never a model outside allowed_models (8.7); never an effort the model does not accept (8.12), with a cited source or "unknown, pass no --effort"; a lower-tier side job is a delegate, never a main-session switch; Fable only when the developer asks.
8. Every Route field matches engine/types.ts; reason is one line; switch_cost_estimate is 0 in Phase 1 with a comment; the code leaves room for Phase 3's cost rules.
9. config/enhancer.toml [routing] values are read, not duplicated as constants.
Both
10. Tests test real behaviour, not only snapshots of themselves. Plain bugs and edge cases.
Run: ~/.bun/bin/bun test drivers engine/router; ~/.bun/bin/bunx tsc --noEmit -p .; ~/.bun/bin/bun drivers/smoke.ts /tmp/not-a-worktree (refusal only). Never run smoke.ts against a real worktree, never run evals/replay.ts, never start claude -p.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: two verdicts, then numbered findings with evidence, then the commands you ran.
