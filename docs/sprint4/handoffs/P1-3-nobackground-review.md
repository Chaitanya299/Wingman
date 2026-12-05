Task: review the P1-3 follow-up: no background tasks in wingman's runs
Phase: 1, Stage B wrapper
Goal: Check that every run the driver starts has `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, that the reasoning holds, and that nothing else changed. Give a verdict.
Read first: handoffs/P1-3-nobackground.md (the finding, the documented facts, the lead's decision) and verified-flags.md row 19.
Code: `git diff -- drivers/headless.ts drivers/headless.test.ts`.
You own: nothing. Read-only: change no files.

Built by the driver agent: `spawn()` sets `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1"` after `childEnv()`, beside `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS`; the reader's comment says the result is the last event because background tasks are off; the child-environment test passes the parent a `"0"` and checks the child gets `"1"` and only the three expected CLAUDE* variables.
Lead's rerun (5 December 2026): full suite 409 pass, 0 fail; tsc clean; no fake-claude left.

Done when: a verdict (pass or needs changes) with evidence. Check in particular:
- Does every way the driver starts claude carry the variable (runTurn, and anything else that spawns claude in drivers/, e.g. smoke.ts)? Does evals/replay.ts intentionally not set it (the baseline measures plain Claude Code)?
- From the docs and the 2.1.332 binary (strings only, no run): is anything wingman relies on turned off with it (the scout, builder, reviewer and helper subagents in the foreground; the Explore variable; hooks), and does anything suggest the variable is not honoured in `-p`?
- Is the first-result reader still right with background tasks off, or is there another documented way a second result can follow (for example a Monitor watch or a `/loop` wakeup)?
- What must a live recheck show to settle it?
Run: ~/.bun/bin/bun test drivers; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, the checks one by one with evidence, new findings with file and line, then the commands you ran.
