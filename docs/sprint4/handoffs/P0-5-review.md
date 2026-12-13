Task: review the P0-5 switch-test harness before its live run
Phase: 0 (P0-5)
Goal: the live run makes 7 model turns on the developer's plan (about $2.66 API-equivalent, $10 cap) in a fresh Jarvis worktree. Confirm it is safe, isolated and measures what it claims, before it runs. You are read-only.

Read:
- handoffs/P0-5-switch-tests.md: the task and its rules;
- plan/08-model-router.md "What a switch costs";
- plan/12-risks-and-decisions.md, the switch-cost rows.

Files: evals/switch-tests.ts and evals/switch-tests.test.ts (7 tests, all new).

What it does:
- runs turns through drivers/headless.ts `runTurn()`, resuming across models;
- uses a made-up ~100K-token conversation;
- denies every built-in tool, so a turn is one request;
- turns auto memory off via `--settings`;
- sets `showThinkingSummaries: true` to check test (c);
- probes `/usage` in a separate run that saves no session;
- checks the cost cap before each turn;
- makes the worktree with `git -C ~/jarvis worktree add --detach` and removes it in `finally`.

Please check:
1. **Safety and isolation.** Check each of these:
   - nothing can run in ~/jarvis itself;
   - plan sign-in only: no API key, no --bare, no permission bypass, no EVAL_PROMPT_ENHANCER_MODE;
   - no MCP;
   - no tool can act;
   - the worktree is removed on every exit path, a thrown error and Ctrl-C included;
   - nothing from evals/ prompt data or the developer's transcripts is used;
   - nothing lands in a tracked file.
2. **The cap.** It must stop before the cap is passed, including when tokens run larger than estimated.
3. **The measurements.**
   - (a) gives one uncached re-read per model;
   - (b) really tests a return to Opus after a Sonnet turn, with the 360 s wait;
   - (c) can tell carried reasoning from re-derived reasoning, and the "leaked" check really catches a code word in visible text.
   Name any way a result could be misread.
4. **`/usage` probing.** It must not start a model call that costs anything unnoticed.
5. **Tests.** Each guard is caught by a test when removed: the cap, the model check, worktree removal, and the leak check.

Lead's rerun: 475 tests pass, tsc has 0 errors.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix). No live call; `--estimate` is fine. No edits.
