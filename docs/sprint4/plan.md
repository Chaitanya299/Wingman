# Wingman plan: index

Wingman is our own entry point to Claude Code. It rewrites each prompt with the framework that fits the task, picks the model and effort for the turn, and runs the turn through Claude Code in headless mode on the Team plan sign-in, with no API key. This file is the index; the plan itself is split into one file per section so each agent loads only what it needs.

Section numbers are kept, so a reference to "Section 8" means `plan/08-model-router.md`.

## Where it is built

Wingman Stage B is built in the project root, `~/Downloads/Antigravity/PromptEnh`, beside the earlier work: the `prompt-enhancer/` plugin, `tools/judge/` and `docs/`. The earlier code is reused and stays unchanged. The test project is Jarvis, at `~/jarvis`, used only through git worktrees. Section 9 has the layout and the reuse list; Section 10 has the Jarvis details. ADR-0009 (`docs/decisions/0009.md`) records the decision.

## Build sections

| # | File | What it covers | Read by |
| --- | --- | --- | --- |
| 1 | [`plan/01-summary.md`](plan/01-summary.md) | Why an entry point and not hooks, what already exists in this folder, the Stage B build, what gets built, assumptions | Anyone new to the project |
| 4 | [`plan/04-design-principles.md`](plan/04-design-principles.md) | The nine rules and an example brief | Framework, interface, reviewer |
| 5 | [`plan/05-architecture.md`](plan/05-architecture.md) | Components, how a Stage B turn works, time and size budgets | Driver, docs checker |
| 6 | [`plan/06-classifier-and-frameworks.md`](plan/06-classifier-and-frameworks.md) | The gate, the seven labels, 20 task types (21 since ADR-0011), eight frameworks, split jobs, classifier output | Gate and classifier, framework, router, interface, eval |
| 7 | [`plan/07-context-manager.md`](plan/07-context-manager.md) | Context layers, hooks, the session ledger, pointers, cache rules | Context, docs checker |
| 8 | [`plan/08-model-router.md`](plan/08-model-router.md) | Tiers, switch cost, routing rules, guardrails | Router |
| 9 | [`plan/09-integration.md`](plan/09-integration.md) | Project layout, what Stage B reuses, the installed plugin, the headless driver, data contracts, commands, safety | Setup, driver, interface, docs checker, and every builder for the reuse list |
| 10 | [`plan/10-evaluation.md`](plan/10-evaluation.md) | Metrics, the evaluation set, where it runs on this machine, existing evaluation code, rollout, core levers to keep tuning | Eval |
| 11 | [`plan/11-roadmap.md`](plan/11-roadmap.md) | Phases 0 to 4, their gates, first steps, Future: to be built | Lead, eval |
| 12 | [`plan/12-risks-and-decisions.md`](plan/12-risks-and-decisions.md) | Risks, trade-offs, and the decisions settled on 4 December 2026 | Lead, eval, reviewer |

## Reference (not loaded during the build)

| # | File | What it covers |
| --- | --- | --- |
| 2 | [`reference/02-research-merged.md`](reference/02-research-merged.md) | The four AI write-ups merged into one framework table and one technique table |
| 3 | [`reference/03-anthropic-guidance.md`](reference/03-anthropic-guidance.md) | What Anthropic recommends for prompting, Claude Code, context and models |
| 13 | [`reference/13-sources.md`](reference/13-sources.md) | Every source used, with links |

## Out of scope for this sprint

Stage A (the Agent SDK app) and file tagging with code-review-graph. Both are described under "Future: to be built" in `plan/11-roadmap.md`. Nobody builds them now. Changes to the `prompt-enhancer/` plugin are also out of scope unless the developer asks for one.

## Changes to match the project folder

- 4 December 2026: the plan and the prompts were rewritten to match this folder, at the developer's request. The layout in `plan/09` now starts at the project root instead of a folder named `prompt-enhancer/`, which is the existing plugin; the Bun package is named `wingman`. Added: the reuse list and the installed plugin's effect on headless runs (`plan/09`); where the evaluation runs on this machine, Jarvis's voice setup and the existing evaluation code (`plan/10`); what already exists, and the fact that the plugin's mod hook can replace prompt text (`plan/01`, `plan/05`); today's decisions (`plan/12`). Every agent's prompt now names the existing code it reuses and where it may write.

- 4 December 2026, after the P0-1 review: the entry point's source file is `bin/wingman.ts`, not `bin/wingman`, so the strict type check covers it. The command is still `wingman`, built to `dist/wingman`. The developer's decision. The runtime agents in `claude/agents/` and the interview skill, which no task owned, were built by the lead at the developer's request.

## Changes after verification

When the docs checker finds that Claude Code behaves differently from what the plan says, the lead fixes the plan file and adds one line here: the date, the file, what changed and why.

- 2026-12-04, `plan/01-summary.md`, `plan/05-architecture.md`: a mod's `prompt.submit` cannot choose the model (no `model` field); `turn.step` can switch one request and `agent.spawn` a subagent. The `--model` per turn design stands. Settings `UserPromptSubmit` only adds `additionalContext`. Source: verified-flags rows 10, 14.
- 2026-12-04, `plan/05-architecture.md`: effort levels are `low` to `max` (and `ultracode`) and depend on the model, so the router checks the level against the model. Row 1.
- 2026-12-04, `plan/07-context-manager.md`, `plan/09-integration.md`, `prompts/context.md`, `plan-checklist.md` 7.7 and 9.12: the Stop hook is synchronous, not async; in `-p` an async hook still running at teardown is killed, which would lose the ledger write every turn. Row 4.
- 2026-12-04, `plan/07-context-manager.md`: added the hook limits (10,000-character `additionalContext` goes to a file with a 2,000-character preview; PreCompact stdout cut at 10,000; PostCompact and SubagentStart cannot decide or block). Rows 4, 5.
- 2026-12-04, `plan/07-context-manager.md`, `prompts/context.md`, `plan-checklist.md` 7.2: the 1,536-character skill cap covers `description` and `when_to_use` together. Row 7.
- 2026-12-04, `plan/09-integration.md`, `prompts/context.md`: `trim-output` stays on PreToolUse but rewrites the Bash command (`updatedInput`); PreToolUse cannot change a tool's result. Row 4.
- 2026-12-04, `plan/09-integration.md`, `prompts/driver.md`: the driver also drops `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, which outrank the plan sign-in, and notes `CLAUDE_CODE_SIMPLE=1` would mean bare mode. Row 11.
- 2026-12-04, `plan/06`, `plan/07`, `plan/09`, `prompts/driver.md`: the built-in Explore runs on the main model, not Sonnet; the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` after `child_env()` and its smoke test checks it works in `-p`, with an `Explore` agent on Sonnet as the fallback. Row 12.
- 2026-12-04, `plan/09-integration.md`: the six `ISOLATION` flags are confirmed; gap noted that `--system-prompt` under `--safe-mode` is not documented. Row 9.
- 2026-12-04, `plan/09-integration.md`: under `--permission-mode acceptEdits` every subagent runs in `acceptEdits`, so no agent can be stricter than the run; `--bare` ignores `CLAUDE_CODE_OAUTH_TOKEN` and may become the `-p` default, so the smoke test checks agents and hooks loaded. Rows 3, 13.
- 2026-12-04, `plan/09-integration.md`, `prompts/driver.md`: JSON field names fixed (`usage` snake_case, `modelUsage` camelCase); `total_cost_usd` is cumulative on resume, so a turn's cost is the difference. Row 2.
- 2026-12-04, `plan/10-evaluation.md`: transcript folders replace every non-alphanumeric character with `-`; the entry format is internal and unstable, so the harness reads cost from its own `json` results and parses transcripts best effort. Row 8.
- 2026-12-04, after the P0-3 review: `plan/09` said the decision log keeps no prompt text, against the developer's decision in `plan/12` ("Logging prompt text: Local only", `--no-text` turns it off). `plan/09` and checklist 9.15 now follow `plan/12`. The decision log row in `plan/09` adds what `plan/08` and `plan/10` say the log holds: cache tokens per model, start-up time, whether Wingman asked a question.
- 2026-12-04, after the P0-3 review: `plan/06` gave code review a framework outside the eight; it now uses Minimal with review criteria.
- 2026-12-04, after the P0-3 review: the effort-against-model check is now in `plan/08`, `prompts/router.md` and checklist 8.12; the `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE` drop is in `prompts/eval.md`, `prompts/driver.md` and checklist 9.6; `prompts/reviewer.md` allows the Explore variable set after `child_env()`; checklist 9.18 covers it.
- 2026-12-04, after the second P0-3 review: a prompt that looks like it holds a secret is never written to the decision log, even without `--no-text` (`plan/09`, checklist 9.15, `prompts/interface.md`, `engine/types.ts`). `plan/08` notes `ultracode` exists but Wingman does not pick it, matching `plan/05`.
- 2026-12-04, during P0-4: only 12 prompts fit Jarvis at `a17158a`, none bug-fix or feature. The developer chose to add prompts from their other repos' histories (`plan/10`, "Other repos"). The baseline runs on Opus, pinned as `claude-opus-5-5` at effort `xhigh`, the developer's default.
- 2026-12-04, `plan/08-model-router.md`: added the mod route (`turn.step`, `agent.spawn`) to the mechanisms table; not used in Stage B. Rows 10, 14.
- 2026-12-05, `plan/09-integration.md`, after the P1-3 review: the driver uses `--output-format stream-json --verbose` instead of `json`, to time the first event (the last event is the same result object); the prompt goes on stdin; every turn passes `--max-budget-usd`. Row 1.
- 2026-12-05, `plan/05-architecture.md` (time budgets) and checklist 5.5, after timing P1-5's Haiku call: the classifier call's hard limit is 4 s, not 2 s. Five live calls on made-up prompts took 2.4 to 3.3 s each (median 2.5 s), so 2 s would cut off every call. The rules return needs_model for 52 of the 65 eval prompts, so the call adds about 2.5 s to most prompts; the developer chose to keep it on. Row 5.5.
- 2026-12-14, developer: the classifier is frozen. No changes to `engine/classifier/` until P1-7 is done, except serious bugs, and the held-out label work (classifier v2 step 6 part B) is paused. P1-7 is the next task, and everything else waits until it is done.
- 2026-12-14, developer, `plan/10-evaluation.md`, `plan/11-roadmap.md`, checklist 11.1: the Phase 0 gate needs two agreeing baseline passes, not three. Passes 1 and 2 agree (success spread 0.000, cost spread about 4%), so pass 3 is skipped.
- 2026-12-15, developer, `evals/CONTRACT.md`: the Phase 1 gate numbers are approved as written. In the replay a fake developer replies with one pre-written answer per prompt, the same in both arms, so the plain arm is rerun with the answerer. Each arm runs twice; rewritten with routing runs after the gate's two arms are compared.
