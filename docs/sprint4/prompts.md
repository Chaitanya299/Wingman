# Wingman build prompts: index

There are 12 prompts: one for the lead session and one for each of the 11 subagents. Each prompt is its own file in `prompts/`, and each is written in the framework that fits its job.

## How to use them

1. Paste [`prompts/lead.md`](prompts/lead.md) into a new Claude Code session on Opus, in the project root (`~/Downloads/Antigravity/PromptEnh`). The lead is the main session, not a subagent.
2. The lead keeps each subagent in step with its prompt: it copies the prompt inside the code block of `prompts/<agent>.md` into the body of `.claude/agents/<agent>.md` and sets the model from the roster below. The 11 files were created on 4 December 2026. Whenever a prompt file changes, the lead copies it again. `.claude/` is git-ignored, so these files stay on this machine.
3. For every task, the lead sends the agent a handoff. Its "Read first" line lists exactly the files in that agent's row of the reading map, plus the task's inputs. No agent receives the whole plan.

## Roster

Paths are relative to the project root. The project root also holds earlier work that belongs to no agent: `prompt-enhancer/` (the installed plugin), `tools/judge/` and the rest of `docs/`. Agents read and import it, and change it only with the developer's yes (`plan/09-integration.md`, What Stage B reuses).

| Agent | Prompt file | Agent file | Model | Phase | Framework | Owns |
| --- | --- | --- | --- | --- | --- | --- |
| Lead | [`prompts/lead.md`](prompts/lead.md) | none (main session) | Opus | All | Plan, with fixed message formats | Build records in `docs/sprint4/`, the branch note in `docs/state/`, `engine/types.ts`, `engine/pipeline.ts`, `.claude/agents/` |
| Setup | [`prompts/setup.md`](prompts/setup.md) | `.claude/agents/setup.md` | Sonnet | 0 | Minimal (RTF) with a checklist | `package.json`, `tsconfig.json`, Bun's test and build settings, `config/`, the empty Stage B folders, new lines in `.gitignore` |
| Docs checker | [`prompts/docs-checker.md`](prompts/docs-checker.md) | `.claude/agents/docs-checker.md` | Sonnet | 0 | Investigate, adapted | `docs/sprint4/verified-flags.md` only |
| Eval | [`prompts/eval.md`](prompts/eval.md) | `.claude/agents/eval.md` | Opus | 0, plus a replay at the end of 1, 2 and 3 | Plan | `evals/` |
| Gate and classifier | [`prompts/gate-classifier.md`](prompts/gate-classifier.md) | `.claude/agents/gate-classifier.md` | Opus | 1 | Spec | `engine/gate.ts`, `engine/classifier/` |
| Framework | [`prompts/framework.md`](prompts/framework.md) | `.claude/agents/framework.md` | Opus | 1 | RISEN | `frameworks/`, `engine/rewriter.ts` |
| Driver | [`prompts/driver.md`](prompts/driver.md) | `.claude/agents/driver.md` | Opus | 1 | RISEN with guardrails | `drivers/headless.ts` |
| Router | [`prompts/router.md`](prompts/router.md) | `.claude/agents/router.md` | Opus | 1, then 3 | Spec | `engine/router/` |
| Interface | [`prompts/interface.md`](prompts/interface.md) | `.claude/agents/interface.md` | Sonnet | 1 | Spec with a visual check | `bin/wingman.ts`, `engine/ui/` |
| Context | [`prompts/context.md`](prompts/context.md) | `.claude/agents/context.md` | Sonnet | 2 | Spec | `engine/context/`, `claude/hooks/`, `wingman doctor` |
| Reviewer | [`prompts/reviewer.md`](prompts/reviewer.md) | `.claude/agents/reviewer.md` | Opus | Every phase | Review criteria | Nothing: read-only |
| Helper | [`prompts/helper.md`](prompts/helper.md) | `.claude/agents/helper.md` | Haiku | Every phase | Minimal (RTF) | `CHANGELOG.md`; commit messages |

Tools: the reviewer has Read, Grep, Glob and Bash; the docs checker has Read, Grep, Glob, Bash, WebFetch, WebSearch and Write, the last only for its one file. The others have every tool. The project's `reviewer` and `helper` take priority over agents with the same names in `~/.claude/agents/`.

## Reading map: which agent reads which document

Plan paths are relative to `docs/sprint4/`; code paths are relative to the project root. "Never" means the agent must not be sent that file.

| Agent | Reads in the plan | Reads in the existing code | Never |
| --- | --- | --- | --- |
| Lead | `README.md`, `plan.md`, `prompts.md`, `plan/11-roadmap.md`, `plan/12-risks-and-decisions.md`. Reads `plan/04` to `plan/10` once, to write `plan-checklist.md`. Opens `plan/06` and `plan/09` again for tasks P0-3 and P1-5 | For P1-5: `tools/judge/judge.py` (`child_env()`, `claude_timed()`, `ISOLATION`) | `reference/` |
| Setup | `plan/09-integration.md` (Project layout part) | `.gitignore`; the import lines of `prompt-enhancer/tests/*.test.ts`, only to keep them out of Bun's tests | Other plan files |
| Docs checker | `plan/01-summary.md` (the hooks table), `plan/05-architecture.md`, `plan/07-context-manager.md`, `plan/09-integration.md`, and the official Claude Code docs online | `tools/judge/judge.py` (`ISOLATION`, `child_env()`); `prompt-enhancer/hooks/register.js` (`isHeadless()`, `sessionSkip()`, the `next()` calls) | `reference/` |
| Eval | `plan/10-evaluation.md`, `plan/11-roadmap.md`, `plan/09-integration.md` (What Stage B reuses, The installed plugin), `plan/06-classifier-and-frameworks.md` (task types), `plan/12-risks-and-decisions.md` (switch tests, P0-5 only) | `prompt-enhancer/evals/fair.py`, `prompt-enhancer/hooks/simuser.js`, `tools/judge/judge.py`, `docs/sprint3/CONTRACT.md` | `reference/` |
| Gate and classifier | `plan/06-classifier-and-frameworks.md`, `plan/09-integration.md` (What Stage B reuses) | `prompt-enhancer/hooks/lib.js`, `prompt-enhancer/hooks/rewrite.js`, and their tests in `prompt-enhancer/tests/` as examples | Other plan files |
| Framework | `plan/04-design-principles.md`, `plan/06-classifier-and-frameworks.md`, `plan/09-integration.md` (What Stage B reuses) | `prompt-enhancer/hooks/checks.js` | Other plan files |
| Driver | `plan/05-architecture.md`, `plan/09-integration.md`, `verified-flags.md` | `tools/judge/judge.py` (`child_env()`, `claude_timed()`); `prompt-enhancer/hooks/register.js` (`isHeadless()`, `sessionSkip()`) | Other plan files |
| Router | `plan/08-model-router.md`, the split jobs part of `plan/06-classifier-and-frameworks.md`. Phase 3 adds `evals/switch-tests.md` and the decision log | None | Other plan files |
| Interface | `plan/04-design-principles.md`, `plan/06-classifier-and-frameworks.md`, `plan/09-integration.md` | `prompt-enhancer/hooks/lib.js` (`gate()` and `stripBypass()`, for the `*` bypass) | Other plan files |
| Context | `plan/07-context-manager.md`, `plan/09-integration.md` (Supporting files in the target project), `verified-flags.md` | `~/jarvis/.claude/settings.json` (Jarvis's own hooks) | Other plan files |
| Reviewer, part review | The part's prompt file, and the plan files and existing code in its builder's row above | — | Unrelated plan files |
| Reviewer, plan audit | `plan.md`, all of `plan/`, `plan-checklist.md`, `progress.md` | The whole repo | `reference/` |
| Helper | Only the diff or log in its handoff | — | All plan and prompt files |

## Who works in which phase

At most three subagents run at once, and only on tasks that don't depend on each other.

| Phase | Tasks and agents |
| --- | --- |
| 0. Baseline | P0-1 setup → P0-2 docs checker → P0-3 lead (verify plan, write shared types) → P0-4 eval (baseline) → P0-5 eval (switch tests) |
| 1. Stage B wrapper | P1-1 gate and classifier, P1-2 framework, P1-3 driver in parallel → P1-4 router → P1-5 lead (pipeline) → P1-6 interface → P1-7 eval (replay) |
| 2. Context manager | P2-1 context → P2-2 eval (replay) |
| 3. Cost-aware router | P3-1 router → P3-2 eval (replay) |
| 4. Tune and roll out | Not started; the lead asks you first |

The reviewer checks every task that produced code, and audits the build against the plan at the end of each phase. The helper writes the commit message for every task.
