# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

The step-by-step record, with every review round and the developer's words, is in docs/sprint4/progress.md.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders. Plugin tests unchanged: 419 pass.
- The entry point is `bin/wingman.ts` (owner's decision), so `tsc` checks it; `bun run build` compiles it to `dist/wingman`. `bin/build.test.ts` runs the real build script and fails if `--compile` or the entry is broken.
- Wingman's runtime agents in `claude/agents/` (scout and builder on Sonnet, helper on Haiku, reviewer on Opus) and the `/interview` skill in `claude/skills/interview/`, built by the lead at the owner's request. The interview asks in reply text, at most three questions a turn, so it works in headless runs.
- The sprint 4 plan, build prompts and records (`docs/sprint4/`) and ADR-0009 are committed.
- P0-3: the plan fixed where the docs disagree (Stop hook synchronous, Explore off, cost per turn from the cumulative total, runs drop `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, prompts with secrets never logged), and the shared types in `engine/types.ts` (`7be7c16`).
- P0-2 docs checker: flags, hooks and file formats checked against the official docs for Claude Code 2.1.332, in `docs/sprint4/verified-flags.md`.
- P1-1 gate and rule-based classifier (`1b48857`; Haiku-type follow-up `962d7f2`), P1-4 router (`1b72e05`), P1-2 frameworks and rewriter (`996dd5c`, follow-up `a8df14b`: pointers are bare repo paths, at most five). Each passed review after 2 to 4 rounds.
- P1-3 headless driver (`e811899`, follow-up `377e447`: an exit that beats the timeout is reported as an exit). Live smoke test on 5 December (2 runs, $0.21): plan sign-in, resume, Haiku at effort low, agents loaded, Explore and Plan off; modelUsage is cumulative on resume.
- P1-5 pipeline (lead): one prompt through gate, classify, rewrite and route (`c33b7b0`). Follow-ups: a Haiku call stops when wingman exits, and "brief too long" is a reason (`a3d6250`); a guard refusal is reported as "rewrite refused" (`4ec2ce7`).
- P1-4 follow-ups: a security or migration second job lifts the session to Opus (`647feb5`, E38); reasons name the missing tier when Opus is out of reach (`6ba85b8`, E39).
- P1-2 follow-ups: a brief never exceeds 4,000 characters (`b15d92e`); no role-only brief, and the guard's fallback keeps the developer's answers (`4d61321`).
- P1-6 interface (lead): the wingman command and its screen (`5bdf885`). Live check done ($2.76, every mode works). Follow-ups:
  - runs turn off background tasks, cron and workflows (`48c18ac`), and wingman denies Monitor (`5ae76d7`);
  - deny rules reach claude (`0e7a749`), and Wingman's own denials show as blocked, with no r offer (`4f1afec`);
  - read-only rtk commands are pre-approved, with `--output` denied on rtk git diff, log and show (`0c95826`);
  - no framework is shown for a send that wasn't rewritten, and log files use the local day;
  - two clear actions count as two jobs and skip the goal question, on 14 of 65 eval prompts instead of 19 (`fab21fb`, rewriter tests `1258730`).
- P0-4 part 1: a dev set of 65 prompts from 8 repos, with proven checks (git-ignored).
  - The replay harness runs isolated (`bad8ac5`, `7ce6a3b`, `55186d7`): project settings only, no MCP, no saved transcripts, network, install and outward-facing tools denied. The Task tool stays allowed (developer, 7 December: "Keep Task").
  - Smoke run passed on 5 December ($0.17).
  - Pre-baseline fixes and the Phase 1 rules, every number PROPOSED, in evals/CONTRACT.md (`4cbc912`).
- Classifier v2 (ADR-0010, approved 7 December, `c21c288`): rule facts plus one strict-schema Haiku call; a prompt goes as typed unless the policy says otherwise.
  - Fail open: when the rules are unsure and Haiku gives no answer, the prompt goes as typed on the named or current model, under the router's risk floor (`1b23fbb`). The `haiku: false` behaviour is documented in prepare() (`bb17aef`).
  - The developer confirmed all 65 dev labels (`47b4445`, `cac9430`).
  - The classifier eval measured v1 with Haiku: workflow right on 42 of 65 (`3a38701`, tagged `classifier-v1`, local only).
  - v2 is built (`dbc6940`). A long prompt is checked, never rewritten ("Check, never rewrite"). A failed classifier call never starts a new task ("Yes, stay in task").
  - The v2 eval (`df5cdb8`): workflow right on 53 of 65 (v1: 42), risk floor on 6 of 10 with no false positives, and 0 of 189 calls timed out at the new 6 s Haiku limit. About $0.10.
  - Step 6 part A (`d045c09`): 142 held-out rows, git-ignored (random 50, ask 30, high-risk 22, control 40), 28 of them blind. `--heldout` refuses until every row is confirmed.
  - A 21st task type, `progress`, for where the work stands (ADR-0011). It sits under question with `codebase_question`'s rules row and is never delegated to a subagent (ADR-0012) (`fd8f31f`).

## Done (14 December 2026)
- P0-4 baseline: pass 1 50/65, $49.02; pass 2 50/65, $50.91. Success spread 0.000, cost-per-completed spread about 4%. Pass 3 is skipped (developer), and the Phase 0 gate is now two agreeing passes. `--summarize` over passes 1 and 2 has not been run.
- P0-5 switch tests committed (`c9b7a52`); (c) dropped.
- Sprint process changed (developer): one review round, with only serious findings fixed and minor ones in docs/sprint4/known-issues.md; questions asked in one batch; progress.md is one row per task, and the old one is in docs/sprint4/archive/.

## In progress
- Next: P1-7, the replay through Wingman against the baseline. It waits for the developer's go and the questions below. Everything else waits until P1-7 is done.
- P1-7 part A: `rules_ms` and `sent_chars` are in the decision log (`21536af`).

## Paused
- Classifier frozen until P1-7 is done, except serious bugs. Classifier v2 step 6 part B (held-out labels and run) is paused.

## Questions for the developer
1. P1-7: who answers Wingman's questions during the replay? Blocks P1-7.
2. P1-7: the PROPOSED numbers in evals/CONTRACT.md (the Phase 1 gate). Blocks P1-7.
3. P1-7: the cost approval, and should each rewritten arm run twice, like the baseline, instead of three times? One pass of 65 rows cost about $50. Blocks P1-7.
4. The PROPOSED diagnose tier in the router.
5. The two folders that baseline pass 2 left in this repo's root, `.agents/` and `.opencode/` (16 orient files): delete them? Left alone until then.
6. evals/CONTRACT.md still defines the Phase 0 gate over three passes: change it to two (doc only), and run `--summarize` over passes 1 and 2 (no cost)?

## Known issues
- The driver stops everything left in a run's process group when the turn ends, so a dev server Claude starts in a turn does not outlive it. A process Claude starts with setsid escapes that stop.
- The developer's rtk PreToolUse hook approves most Bash commands in every `claude -p` run, Wingman's included, so an allow list does not limit what runs; only deny rules do (docs: a deny rule wins over a hook's allow). The eval adds a deny list; Wingman's own runs match the developer's interactive setup.
- The runtime reviewer is read-only by instruction only; under `acceptEdits` its Bash could still write files.
- `docs/architecture.md` does not describe Stage B yet: the owner chose to update it after Phase 1.
- Under a "brief" rewrite policy, RTF has no `progress` wording, so such a prompt goes as typed. The type-agnostic `scout_first` line can also point a whole-repo status question at the scout. Both are left to P1-7, which sets the policies; today every policy is "pass".
- With `haiku: false` (rules only, set only by tests), an unsure prompt is still rewritten from the rules' guess. The developer chose a doc line, not a change.
- evals/replay.ts keeps its own copy of `childEnv`; it could import the one in drivers/headless.ts.
