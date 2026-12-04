Task: P1-3 re-review (round 3): headless driver
Phase: 1, Stage B wrapper
Goal: Check that your four round-2 findings (N1 to N4) are fixed as the lead decided, that rounds 1 and 2 stay fixed, and give P1-3 a final verdict.
Read first: handoffs/P1-3-round3.md (your findings word for word and the lead decisions).
Code: drivers/headless.ts, drivers/headless.test.ts, drivers/fake-claude.ts, drivers/smoke.ts.
You own: nothing. Read-only: change no files.

What changed, per the builder:
- N1: SIGQUIT is handled with SIGINT, SIGTERM and SIGHUP; it stops the run's group, and wingman exits 131 when nothing else listens. Test covers 143, 129, 130, 131 and process.exit 7.
- N2: the header comment says nohup does not protect wingman, and suggests setsid, tmux or screen.
- N3: after the result event the driver waits at most EXIT_GRACE_MS (10 s, exported), then returns the turn and stops the group. On a failure with no result, the group is stopped before stderr is read, and that read is capped at 10 s. timeout_ms still caps everything.
- N4: after every turn the driver stops what is left in the group (SIGTERM, SIGKILL 5 s later only if something is still there). New optional RunOptions.onLeftovers(processes) is called once per turn, before the stop, with live non-zombie group members from one ps call; an error in it cannot break the turn. smoke.ts prints what it gets.
- fake-claude.ts: the FAKE_PIDS grandchild is unref()'d so a normal exit leaves it behind; on crash it holds stderr open.
- All of a turn's timers are cleared when it ends. The model_usage doc says it is the session's running total on --resume.

Lead's rerun (5 December 2026): bun test drivers 22 pass, 0 fail; pgrep -fl fake-claude empty; tsc clean; smoke.ts refuses /tmp/not-a-worktree (exit 2); ~/jarvis has only its main worktree and no changes.

Done when: a final verdict for P1-3 (pass or needs changes); N1 to N4 each fixed or still open, with evidence from rerunning your probes (parent.ts, linger-check.ts, kill-check.ts) against the new code; then any new findings with file, line and evidence. Check in particular: can the 10 s grace or the after-turn stop kill something a later turn needs (the session stays resumable from disk; nothing should be shared across turns)? Can onLeftovers or the ps call hang or throw into the turn? Is any timer or listener left after a turn, or after many turns (listener build-up on process)? Does the group stop reach a process that left the group (setsid inside claude)? Say so if it cannot, as residual risk.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run and make no worktree. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit.
Reply: the verdict, N1 to N4 status, new findings with evidence, then the commands you ran.
