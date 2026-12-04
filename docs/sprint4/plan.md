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
| 6 | [`plan/06-classifier-and-frameworks.md`](plan/06-classifier-and-frameworks.md) | The gate, the seven labels, 20 task types, eight frameworks, split jobs, classifier output | Gate and classifier, framework, router, interface, eval |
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

- (none yet)
