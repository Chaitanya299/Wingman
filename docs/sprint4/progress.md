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
| P0-3 Fix the plan from verified-flags.md; write engine/types.ts | lead (Opus) | P0-2 | done (review round 1: 11 findings, 9 fixed, 2 left to the developer; round 2: 1 finding, fixed; committed at the developer's word after two rounds) | `7be7c16` | bun run test 4 pass; tsc clean |
| P0-4 Evaluation set, replay harness, baseline | eval (Opus) | P0-3 | part 1 built (extraction, 12 prompts with checks, replay harness, fake claude; no live runs). Review: needs changes (13 findings), sent back. Developer: add prompts from other repos' history; baseline on Opus; one smoke run approved after findings 1 to 3 pass review. Round 2 built: 13 findings fixed; 65 prompts from 8 repos (21 bug_fix or feature, 13 of 20 task types), case folders git-ignored; lead reran: 15 tests, --check-baseline 65 of 65 ok, fake replay 65 rows, 0 worktrees left. Lead: 65 is within plan/10's 60 to 100; partial checks kept with notes; armor-1d3b19af27 kept. Re-review (handoffs/P0-4a-rereview.md) sent. The developer skims the labels before the full baseline (plan/10) | | bun run test 13 pass; tsc clean; lead reran --check-baseline (12 of 12 fail first) and a fake replay (0 worktrees left) |
| P0-5 Three switch tests (evals/switch-tests.md) | eval (Opus) | P0-4 | not started | | |
| Phase 0 gate: baseline repeats across three runs | lead | P0-5 | not started | | |

## Phase 1, Stage B wrapper

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P1-1 Gate and classifier | gate-classifier (Opus) | Phase 0 gate | built (gate.ts, classifier/ with rules.json; 109 tests). Review: needs changes (15 findings across P1-1 and P1-2); modifier and missing-fact names pinned in engine/types.ts. Round 2 fixed (129 tests). Re-review: needs changes (round 2 failed: 13 of 15 round-1 findings fixed, 2 answered; new N3 yes-reply after Claude's question gets classified, N4 done-check clause loses its action words; finding 14's bare `/` still open). Two failed rounds: the developer chose round 3 (5 December 2026). Round 3 (handoffs/P1-1-round3.md) fixed: 137 tests; yes-replies after Claude's question stay replies, done-check words (not clauses) are dropped, a bare `/` is a control message. Round-3 re-review (handoffs/P1-1-2-round3-review.md): pass. Committed. A single trigger word no longer decides (confidence capped at 0.65), so all 12 real prompts now go to the Haiku fallback; tune the rules on a separate sample only if P1-7 shows a latency problem. Started before the Phase 0 gate at the developer's word ("do everything as planned parallely"); no live runs. On the 12 real prompts the rules decide 4 (2 wrong), 8 go to the Haiku fallback | | |
| P1-2 Frameworks and rewriter | framework (Opus) | Phase 0 gate | built (8 templates, rewriter.ts; 32 tests). Review: needs changes; round 2 (handoffs/P1-2-round2.md) fixed: 64 tests, incl. a 25-row end-to-end table (real gate and classifier into the rewriter); whole-project tsc clean. Scout summary and pointers are screened on their own (checkOptions plus order verbs) instead of being left out of known. Lead: clear questions going light or as typed is intended (ADR-0008, P1-7 decides). Re-review: needs changes (round 2 failed: new N1 the pointer screen rejects ordinary paths such as deploy.sh and drops the brief and the answer; N2 mid-sentence orders pass the screen). Developer chose round 3, and for N2 "accept, fix the comment" (5 December 2026). Round 3 (handoffs/P1-2-round3.md) fixed: 67 tests; a failing pointer or scout summary is dropped on its own (listed in the brief's `dropped`), the brief and answers still go out; verbs inside file names no longer count. Lead: pointers skip the one-way and link checks (repo facts per plan/07), keep order, shell and injection. Round-3 re-review: needs changes (R3-1: with `:` no longer a boundary, an order right after a colon reaches the brief from a pointer or the scout summary, partly reopening round-1 finding 2). Third failed round: the developer chose "pointers = paths only" (5 December 2026). Round 4 (handoffs/P1-2-round4.md) fixed: 69 tests; a pointer must be a bare path (optionally :line), anything else is dropped as "not a path"; the scout summary treats ": " as a sentence break again. Round-4 re-review: pass (handoffs/P1-2-round4-review.md). Committed. Follow-up (handoffs/P1-2-followup.md) done and committed: pointers starting with / or ~ or holding a .. segment are dropped as "outside the repo"; at most five pointers of at most 200 characters (70 tests, full suite 317). Non-ASCII paths stay dropped (fails safe). Residual risk for the context manager: an order written as one path-shaped token passes the shape check; the pointer index must emit only paths that exist in git. Started before the Phase 0 gate at the developer's word; no live runs | | |
| P1-3 Headless driver | driver (Opus) | Phase 0 gate | built (drivers/headless.ts, fake claude, 14 contract tests, installs Wingman's agents and skill without overwriting; smoke.ts not run). Review round 1: needs changes (7 findings: installer follows symlinked folders, Claude's child processes survive a timeout, smoke guard accepts a symlink to ~/jarvis, a malformed request throws, a result before a timeout is lost, two weak tests, a doc gap). Round 2 (handoffs/P1-3-round2.md) fixed: 19 tests; installer refuses any symlink on its path; runs get their own process group and are stopped as a group, also when wingman exits or gets a signal; smoke guard needs a linked worktree; malformed requests return a refusal; a result before a timeout is kept. Round-2 re-review (handoffs/P1-3-4-rereview.md): needs changes. All 7 round-1 findings fixed; new N1 Ctrl-\\ (SIGQUIT) kills wingman and leaves the run going (one-word fix), N2 nohup does not protect wingman (doc), N3 a run that hangs after its result holds the turn until the timeout, N4 the group is not stopped after a normal exit. None touch the smoke test's path. Second failed round: the developer chose round 3 (handoffs/P1-3-round3.md) and to run the smoke test now. Smoke test run 5 December 2026 on the round-2 driver (2 runs, $0.21, log evals/runs/p1-3-smoke.txt, git-ignored): plan sign-in (apiKeySource none); same session on both turns; turn 2 on Haiku accepted --effort low; Wingman's 4 agents loaded; Explore and Plan off; first event at 0.41 to 0.45 s, walls 9.1 s and 4.6 s; the prompt-enhancer plugin skips headless runs. modelUsage is cumulative on --resume, like total_cost_usd. A fresh session starts with about 60k tokens of the developer's global setup (hooks, plugins, agent list): turn 1 wrote 48k to cache on Sonnet ($0.20), the switch to Haiku wrote 58k. Round 3 sent. Lead: stream-json stays, plan/09 updated. Lead: a refused request stays kind "process"; duration_ms is wall time; no install guard in the product, the live-test scripts check the worktree. Live smoke test (2 runs): developer's go given 5 December 2026, runs once the review passes | | |
| P1-4 Router, Phase 1 part (one fixed tier per task type) | router (Opus) | one of P1-1 to P1-3 | built (engine/router/, 62 tests; routing part of config/enhancer.toml), Review round 1: needs changes (8 findings, incl. a delegate turn has no main-session model, a delegated model the agent file does not enforce, policy inlined at build time). Round 2 drafted (handoffs/P1-4-round2.md) with lead decisions: floor follows risk high; Decision carries the session's model and effort; delegate only when the agent file pins the same model; R8 effort step stays (plan/08 "reach for effort first"); policy read at run time. Round 2 fixed: 72 tests; Decision carries session_model and session_effort; delegation only when the agent file pins the same model; route() takes the config read at run time. Lead: migration, security types and the security domain stay in the floor. Round-2 re-review: pass (low notes N5, N6 go to P1-5). Committed. Lead: risk floor follows risk high, not the DevOps type, so plan/06 and plan/08 agree | | |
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

- 5 Dec 2026, lead: the eval cases copied from other repos broke `bun run test` and `tsc`; `tsconfig.json` now excludes `evals/cases` and the test script runs `./evals/*.test.ts`. 154 tests pass.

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
| P1-3 smoke test | `modelUsage` is session-wide on `--resume`, so the decision log's per-turn cache tokens need the previous turn's figures subtracted per model. Each new session loads about 60k tokens of the developer's global Claude Code setup, so a new session or a model switch costs that re-read | Lead, P1-5 (log); Phase 3 router (switch cost) |
| P1-4 re-review, N5 and N6 | On a delegate turn, a side job that stays (`side: null`) runs in the main session on `session_model`, never in the subagent's brief. The pipeline must resolve `config/enhancer.toml` from Wingman's own location or a user config folder, not the target project's folder | Lead, P1-5 |
| P1-4 review, finding 12 (side note) | The agent files pin their models (helper haiku, builder and scout sonnet, reviewer opus). When Claude picks a subagent on its own, that model is used even if the policy's allowed_models leaves it out (checklist 8.7) | Lead, P1-5: decide whether the install step or the brief handles it |
| Runtime agents review, finding 8 | A codebase question may go to the built-in Explore agent (Opus on a subscription) instead of the scout (Sonnet). Either the brief names the scout, or the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` | Done: the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` after the env filter (P1-3); the smoke test checks Explore and Plan are absent |
| Runtime agents review, finding 1 | The runtime reviewer is read-only by instruction only: Bash can still write files under `acceptEdits` | Accepted for now; a blocking hook is possible later |
