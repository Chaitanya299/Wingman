Task: P1-3 follow-up, round 2: close the other ways a second result can follow
Phase: 1, Stage B wrapper
Goal: Fix the reviewer's finding below as the lead decided.
Read first: handoffs/P1-3-nobackground.md (round 1) and handoffs/P1-3-nobackground-review.md.
You own: drivers/headless.ts and drivers/headless.test.ts. The lead adds `Monitor` to wingman's deny list in bin/wingman.ts; do not touch it.

The reviewer's finding, word for word

**Finding (low-medium):**
- Where: `drivers/headless.ts:214-215`, the new comment ("The result is the last event, since background tasks are off").
- Problem: the comment overstates. Monitor watches, MCP tasks and `/loop` wakeups can still produce another turn.
- Smallest fix, your choice:
  - **a.** Set `CLAUDE_CODE_DISABLE_CRON: "1"` beside the other two, and add `Monitor` to the deny list. A deny rule naming only a tool removes it from Claude's tools, per the permissions docs. Optionally also set `CLAUDE_CODE_DISABLE_WORKFLOWS: "1"`. MCP tasks would remain.
  - **b.** Keep the code and reword the comment to "the last event unless a Monitor watch, MCP task or /loop wakeup is running; anything after it is cut off".

Supporting facts from the review: env-vars.md says of CLAUDE_CODE_DISABLE_BACKGROUND_TASKS "MCP tasks and the Monitor tool still run in the background"; headless.md "Background tasks at exit" says a `-p` run also waits for Monitor watches and pending `/loop` wakeups; `/loop` and CronCreate are turned off only by `CLAUDE_CODE_DISABLE_CRON`; workflows are listed as background work and `CLAUDE_CODE_DISABLE_WORKFLOWS` exists.

The lead's decision: a, with workflows. Nothing in a wingman turn may outlive it (the driver stops the run's group EXIT_GRACE_MS after the first result), so these features can only lose answers. Checked: env-vars.md documents `CLAUDE_CODE_DISABLE_CRON` ("The `/loop` skill and `CronCreate` become unavailable") and `CLAUDE_CODE_DISABLE_WORKFLOWS` ("disable workflows"), and both names are in the 2.1.332 binary.

What to build
- `spawn()`: also set `CLAUDE_CODE_DISABLE_CRON: "1"` and `CLAUDE_CODE_DISABLE_WORKFLOWS: "1"` after `childEnv()`, each with a one-line reason.
- The reader's comment in `runTurn()`: say plainly what is left. With background tasks, cron and workflows off and Monitor denied by wingman, the result is the last event, except that a long MCP call can still run in the background and start another turn; anything after the first result is cut off.
- Test: the child-environment test expects the two new variables as `"1"` over a parent's `"0"`, and the exact set of CLAUDE* variables.

Done when: the above, with `bun test drivers` and the full `bun run test` passing and `tsc` clean.
Run: ~/.bun/bin/bun test drivers; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: what you changed (file and line), the test results, and anything you were unsure about.
