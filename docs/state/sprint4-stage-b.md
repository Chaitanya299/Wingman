# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders. Plugin tests unchanged: 419 pass.
- The entry point is `bin/wingman.ts` (owner's decision), so `tsc` checks it; `bun run build` compiles it to `dist/wingman`. `bin/build.test.ts` runs the real build script and fails if `--compile` or the entry is broken.
- Wingman's runtime agents in `claude/agents/` (scout and builder on Sonnet, helper on Haiku, reviewer on Opus) and the `/interview` skill in `claude/skills/interview/`, built by the lead at the owner's request. The interview asks in reply text, at most three questions a turn, so it works in headless runs.
- The sprint 4 plan, build prompts and records (`docs/sprint4/`) and ADR-0009 are committed.
- P0-3: the plan fixed where the docs disagree (Stop hook synchronous, Explore off, cost per turn from the cumulative total, runs drop `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, prompts with secrets never logged), and the shared types in `engine/types.ts` (`7be7c16`).
- P0-2 docs checker: flags, hooks and file formats checked against the official docs for Claude Code 2.1.332, in `docs/sprint4/verified-flags.md`.
- P1-1 gate and rule-based classifier (`1b48857`; Haiku-type follow-up `962d7f2`), P1-4 router (`1b72e05`), P1-2 frameworks and rewriter (`996dd5c`, follow-up `a8df14b`: pointers are bare repo paths, at most five). Each passed review after 2 to 4 rounds.
- P1-3 headless driver (`e811899`, follow-up `377e447`: an exit that beats the timeout is reported as an exit). Live smoke test on 5 December (2 runs, $0.21): plan sign-in, resume, Haiku at effort low, agents loaded, Explore and Plan off; modelUsage is cumulative on resume.

## In progress
- P1-5 pipeline (lead): committed (`c33b7b0`, follow-up `a3d6250`: a Haiku call stopped when wingman exits, a zero-usage event ignored, a "brief too long" reason). A guard refusal is now reported as "rewrite refused" (`4ec2ce7`).
- P1-4 follow-up committed (`647feb5`): a security or migration second job lifts the session to Opus too (E38). Follow-up 2 committed: reasons name the gap when Opus is out of reach; a question with a security second type going to Opus is documented (E39).
- P1-2 brief cap committed (`b15d92e`): a brief never exceeds 4,000 characters. Follow-up committed (`4d61321`): no role-only brief; the guard's fallback keeps the developer's answers. The rules mark 52 of the 65 eval prompts unsure, so the Haiku call runs on most prompts; live calls took 2.4 to 3.3 s, and the developer chose to keep it with a 4 s limit (was 2 s).
- P0-4 part 1: set is 65 prompts from 8 repos with proven checks (git-ignored). Second review failed: the developer's own rtk hook approves most Bash commands in -p runs, the portfolio rows start a networked MCP server, plus 4 harness fixes. The developer chose a deny list for network and install commands (claude-flow's MCP tools included), no MCP for rows with a .mcp.json, and accepted portfolio's hook log line. Round 3's re-review failed (third failed round): two claude-flow deny rules need the space dropped; the user-scope claude-flow MCP server still starts; real runs save transcripts with prompt text under ~/.claude; worktree cleanup gaps; rtk lint and pytest side effects. The developer chose round 4 with no MCP in any eval run and no saved transcripts; round 4 failed its re-review (the developer's own settings still widen eval runs). The developer chose project settings only for eval runs; round 5 failed its re-review (auto memory, a project-enabled plugin and the home CLAUDE.md still reach runs). The developer chose round 6 with a fixes-only re-review, then the smoke run; round 6 passed its fixes-only review and the harness is committed (`bad8ac5`). The smoke run passed on 5 December ($0.17; plan sign-in, Opus only, isolation held, nothing leaked). Outward-facing tools are being denied before the baseline; the full baseline waits for the developer's label skim and cost approval. The approved Opus smoke run waits for it to pass; the developer skims the labels before the full baseline. Eval: evals/replay.ts could import childEnv from drivers/headless.ts (one copy).

- P1-6 interface (lead): the wingman command and its screen are built; round-2 review found two small gaps (a floor-forced switch can be declined in configs without Opus; a requested model outlives its task); the developer chose to block the decline and end a named model at the next task; both fixed (405 tests pass); round-3 review passed. Its live check in a Jarvis worktree is paid and waits for the developer.

## Blocked
- (none)

## Known issues
- The driver stops everything left in a run's process group when the turn ends, so a dev server Claude starts in a turn does not outlive it. A process Claude starts with setsid escapes that stop.
- The developer's rtk PreToolUse hook approves most Bash commands in every `claude -p` run, Wingman's included, so an allow list does not limit what runs; only deny rules do (docs: a deny rule wins over a hook's allow). The eval adds a deny list; Wingman's own runs match the developer's interactive setup.
- The runtime reviewer is read-only by instruction only; under `acceptEdits` its Bash could still write files.
- `docs/architecture.md` does not describe Stage B yet: the owner chose to update it after Phase 1.
