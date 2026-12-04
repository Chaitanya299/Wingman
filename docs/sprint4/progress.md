# Sprint 4 task board

Kept by the lead. Statuses: not started, in progress, blocked, done (with commit id and test result).
If a session is compacted or restarted, read this file and `handoffs/` first.

## Before any task (lead)

| Step | Status | Note |
| --- | --- | --- |
| 1. Jarvis repo path | done | Developer said "git init in the folder". `~/jarvis` is now a git repo on `main`, commit `a17158a` "Initial commit: Jarvis as of 4 December 2026" (229 files). A new `.gitignore` keeps out `.venv/`, the dashboard token, `.env` files, `config/*.env`, `.claude/settings.local.json`, the wake pipe, logs, router-eval results and tool state |
| 1a. Where Wingman's code lives; reuse earlier code | done | Developer: "use this folder itself and reuse the older code". Code goes in the project root beside `prompt-enhancer/`, package name `wingman`. Recorded in ADR-0009 (`docs/decisions/0009.md`, not committed yet) and in `plan/12` |
| 1b. Branch `sprint4-stage-b` | done | Created from `main` (`89fbed5`) on 4 December 2026. Never pushed |
| 2. Read README, plan.md, prompts.md | done | Also read plan/11 and plan/12 (lead's row in the reading map) |
| 2a. Rewrite the sprint 4 docs to match the project folder | done | Developer asked for this before anything else. plan.md, README.md, prompts.md, plan/01, 05, 06, 07, 09, 10, 11, 12 and all 12 prompts rewritten or corrected. Checked by script: every existing path named in backticks exists; every reused function or constant is defined where the docs say; each prompt's header matches the roster and reading map |
| 3. Check the subagent format; create 11 files in `.claude/agents/` | done | Format checked at code.claude.com/docs/en/sub-agents. Recopied after the rewrite; all 11 bodies match their prompts word for word (checked by script). reviewer: Read, Grep, Glob, Bash. docs-checker: Read, Grep, Glob, Bash, WebFetch, WebSearch, Write. Others inherit all tools. `.claude/` is git-ignored |
| 4. Subagents callable | done | The 11 agent types are listed in this session, so no restart was needed |
| 5. progress.md | done | This file |
| 5. plan-checklist.md | done | Developer said "read it". 98 rows from plan/04 to plan/12. The two rows no task owned, 9.10 (`claude/agents/`) and 9.11 (`claude/skills/interview/`), were built by the lead at the developer's request on 4 December 2026; P1-3 driver copies them into the target project |
| 6. Kickoff update | done | All six questions answered on 4 December 2026. Waiting on the developer's go for P0-1 |

## Phase 0, baseline

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P0-1 Project setup | setup (Sonnet) | — | done (review passed on round 2; round 1 found the build ran nothing, fixed with --loader :ts) | `0585285` | bun run test 2 pass; dist/wingman runs; tsc clean; claude plugin test 419 pass |
| P0-2 Verify flags, hooks and file formats | docs-checker (Sonnet) | P0-1 | done (14 items; 15 plan changes listed; one wrong value corrected on request) | see `git log -- docs/sprint4/verified-flags.md` | no code; lead spot-checked permission modes, desktop variables and three hooks claims against the docs |
| P0-3 Fix the plan from verified-flags.md; write engine/types.ts | lead (Opus) | P0-2 | built; review round 1 needs changes (11 findings, 9 fixed, 2 left to the developer), round 2 needs changes (1 finding: secrets in the decision log, fixed). Two rounds failed, so waiting on the developer: commit or review again | | bun run test 4 pass; tsc clean |
| P0-4 Evaluation set, replay harness, baseline | eval (Opus) | P0-3 | part 1 built (extraction, 12 prompts with checks, replay harness, fake claude; no live runs), in review. Blocked: only 12 of 60 prompts fit Jarvis at a17158a, none bug-fix or feature; asked the developer | | bun run test 13 pass; tsc clean; lead reran --check-baseline (12 of 12 fail first) and a fake replay (0 worktrees left) |
| P0-5 Three switch tests (evals/switch-tests.md) | eval (Opus) | P0-4 | not started | | |
| Phase 0 gate: baseline repeats across three runs | lead | P0-5 | not started | | |

## Phase 1, Stage B wrapper

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P1-1 Gate and classifier | gate-classifier (Opus) | Phase 0 gate | not started | | |
| P1-2 Frameworks and rewriter | framework (Opus) | Phase 0 gate | not started | | |
| P1-3 Headless driver | driver (Opus) | Phase 0 gate | not started | | |
| P1-4 Router, Phase 1 part (one fixed tier per task type) | router (Opus) | one of P1-1 to P1-3 | not started | | |
| P1-5 engine/pipeline.ts with the Haiku fallback | lead (Opus) | P1-1, P1-2, P1-4 | not started | | |
| P1-6 Interface (bin/wingman.ts, engine/ui) | interface (Sonnet) | P1-3, P1-5 | not started | | |
| P1-7 Replay through Wingman vs baseline | eval (Opus) | P1-6 | not started | | |
| Phase 1 gate: inside latency and size budgets; rewritten beats plain on bug-fix and feature prompts | lead | P1-7 | not started | | |

## Phase 2, context manager

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P2-1 Context manager | context (Sonnet) | Phase 1 gate | not started | | |
| P2-2 Replay and compare | eval (Opus) | P2-1 | not started | | |
| Phase 2 gate: compacted sessions keep changed files and check commands; always-loaded context shrinks on Jarvis | lead | P2-2 | not started | | |

## Phase 3, cost-aware router

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P3-1 Router, Phase 3 part | router (Opus) | Phase 2 gate | not started | | |
| P3-2 Replay and compare | eval (Opus) | P3-1 | not started | | |
| Phase 3 gate: cost per completed task falls, no drop in verified success; predicted switch costs match measured | lead | P3-2 | not started | | |

## Phase 4, tune and roll out

Not started by design: the lead reports and asks the developer what to tune first.

## Developer-directed work

| Work | Status | Commit | Test result |
| --- | --- | --- | --- |
| Rename `bin/wingman` to `bin/wingman.ts`, so `tsc` checks the entry point (developer: "rename them") | done; review passed | `f79cd24` | bun run test 2 pass; tsc lists bin/wingman.ts; build test fails if `--compile` or the entry is broken |
| Wingman's runtime agents (scout, builder, helper, reviewer) and `/interview` skill, built by the lead (developer: "build the agents yourself") | done; review passed on round 2 | `fae8f74` | YAML parses; `claude plugin validate --strict` passes |
| Commit `docs/sprint4/` and ADR-0009 (developer: "commit") | done | this commit (see `git log -- docs/sprint4`) | secret scan clean |
| `architecture.md` update | after Phase 1, as the developer said; the uncommitted date marker was undone | | |

## Open items from reviews

| From | Item | Goes to |
| --- | --- | --- |
| P0-1 review, finding 2 | Decided: renamed to `bin/wingman.ts` | done |
| P0-1 re-review, minor | Build test repeated the build command and needed `bun` on PATH | done: it now runs `scripts.build` with `process.execPath` |
| Runtime agents review, finding 8 | A codebase question may go to the built-in Explore agent (Opus on a subscription) instead of the scout (Sonnet). Either the brief names the scout, or the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` | P0-2 verifies the variable; P1-2 and P1-3 decide |
| Runtime agents review, finding 1 | The runtime reviewer is read-only by instruction only: Bash can still write files under `acceptEdits` | Accepted for now; a blocking hook is possible later |
