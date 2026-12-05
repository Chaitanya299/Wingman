Task: P1-3 follow-up: no background tasks in wingman's runs
Phase: 1, Stage B wrapper
Goal: Every `claude -p` run the driver starts has `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1`, so Claude waits for a subagent before it ends the turn.
Why (live check, 5 December 2026, progress.md P1-6 finding L1): on a split job, Claude launched the helper subagent in the background and ended its turn ("the commit message is still being written"). The run stayed open, the helper finished, and Claude took another turn relaying the commit message (the session transcript shows both). The driver had already stopped at the first `result` event, so the developer never saw it, and the driver stops the run's group EXIT_GRACE_MS after that result in any case: background work can never outlive a wingman turn.
Facts:
- code.claude.com/docs/en/headless, "Stream responses": "a message such as a task notification can follow a result and start another turn"; "Background tasks at exit": a `-p` run stays open for background subagents, commands and workflows.
- code.claude.com/docs/en/sub-agents, "Let Claude wait for a subagent": with `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` set to `1`, "Claude waits for subagents to finish before it continues. Background commands are off too."
- The string `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS` is in the 2.1.332 binary (verified-flags row 19).
The lead's decision: disable background tasks rather than read results past the first. The router allows it (README E24: a side job that runs after the main job is "always correct, only slower"), and nothing in the plan relies on work outliving a turn.
You own: drivers/headless.ts and drivers/headless.test.ts. Change nothing else.

What to build
- `spawn()`: set `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1"` beside `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS`, after `childEnv()` (which drops CLAUDE* variables), with a short comment saying why (the reason above in a line or two).
- Update `runTurn()`'s comment on the result event if it needs it: the result is still the run's last event once background tasks are off.
- Test: the child's environment has `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1` (the fake claude reports its env), alongside the existing check for the explore variable if there is one; an inherited `CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=0` in the parent does not reach the child as 0.

Done when: the above, with `bun test drivers` and the full `bun run test` passing and `tsc` clean.
Run: ~/.bun/bin/bun test drivers; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: what you changed (file and line), the test results, and anything you were unsure about.
