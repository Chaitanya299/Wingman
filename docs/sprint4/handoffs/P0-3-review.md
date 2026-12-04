Task: P0-3 review: shared types and plan fixes
Phase: 0, setup
Goal: Check that engine/types.ts matches the plan's contracts and the verified Claude Code field names, and that the plan fixes match docs/sprint4/verified-flags.md.
Read first: engine/types.ts, engine/types.test.ts; docs/sprint4/verified-flags.md rows 1, 2 and the list "Places in docs/sprint4/plan/ that need updating"; docs/sprint4/plan/06-classifier-and-frameworks.md "Classifier output" and the axes and task-type tables; docs/sprint4/plan/09-integration.md "Data contracts"; the uncommitted diff under docs/sprint4/ (git diff -- docs/sprint4).
You own: nothing. Read-only: change no files.
Inputs from earlier tasks: docs/sprint4/verified-flags.md (P0-2: verified flags and field names).
Shared types: all of engine/types.ts (new).
Done when: a verdict (pass or needs changes) with numbered findings, each with file, line and evidence. Check in particular:
1. Every field in plan/06's classifier JSON and plan/09's six data contracts is in types.ts, with no invented fields beyond what a contract needs (say which, if any).
2. Field names and casing for the Claude Code JSON result match verified-flags row 2 (usage snake_case, modelUsage camelCase, total_cost_usd cumulative on resume).
3. The enum values match the plan's tables (20 task types, eight frameworks, axes values, permission modes, effort levels); bypassPermissions is absent on purpose.
4. Each verified-flags plan-update item 1 to 15 is applied correctly in the plan diff, and each has a line under "Changes after verification" in docs/sprint4/plan.md. Item 16 needs no change.
5. Run: ~/.bun/bin/bun run test and ~/.bun/bin/bunx tsc --noEmit -p . from the project root, and report the output.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git: the repo is public. Do not commit; the lead commits.
Reply in the reply format: Verdict, then numbered findings with evidence, then the commands you ran.
