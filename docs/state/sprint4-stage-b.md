# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders. Plugin tests unchanged: 419 pass.
- The entry point is `bin/wingman.ts` (owner's decision), so `tsc` checks it; `bun run build` compiles it to `dist/wingman`. `bin/build.test.ts` runs the real build script and fails if `--compile` or the entry is broken.
- Wingman's runtime agents in `claude/agents/` (scout and builder on Sonnet, helper on Haiku, reviewer on Opus) and the `/interview` skill in `claude/skills/interview/`, built by the lead at the owner's request. The interview asks in reply text, at most three questions a turn, so it works in headless runs.
- The sprint 4 plan, build prompts and records (`docs/sprint4/`) and ADR-0009 are committed.
- P0-3: the plan fixed where the docs disagree (Stop hook synchronous, Explore off, cost per turn from the cumulative total, runs drop `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, prompts with secrets never logged), and the shared types in `engine/types.ts` (`7be7c16`).
- P0-2 docs checker: flags, hooks and file formats checked against the official docs for Claude Code 2.1.332, in `docs/sprint4/verified-flags.md`.

## In progress
- P0-4 part 1: eval harness built; fixing 13 review findings and adding prompts from the developer's other repos (only 12 fit Jarvis). One smoke run approved once the safety findings pass review.
- P1-1 gate and classifier (129 tests) and P1-2 frameworks and rewriter (64 tests): round 2 failed re-review (4 new findings caused by the fixes); P1-1 passed review and is committed. P1-2 failed its round-3 re-review (an order after a colon reaches the brief); third failed round, waiting for the developer. Full suite 282 pass, tsc clean. P1-3 driver and P1-4 router: review round 1 needs changes; round 2 done for both (driver 19 tests, router 72; full suite 314 pass, tsc clean), in re-review; the driver's live smoke test (2 runs) has the developer's go and runs once the review passes. Eval: evals/replay.ts could import childEnv from drivers/headless.ts (one copy); goes to the eval agent's next round. No live runs.

## Blocked
- (none)

## Known issues
- No task yet copies `claude/agents/` and `claude/skills/` into the target project: assigned to P1-3 (driver), not built.
- A codebase question may go to the built-in Explore agent (the main model) instead of the scout (Sonnet). The driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1`; whether it works in `-p` is checked in P1-3's smoke test, with an `Explore` agent on Sonnet as the fallback.
- The runtime reviewer is read-only by instruction only; under `acceptEdits` its Bash could still write files.
- `docs/architecture.md` does not describe Stage B yet: the owner chose to update it after Phase 1.
