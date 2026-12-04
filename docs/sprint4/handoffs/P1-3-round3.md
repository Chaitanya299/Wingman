Task: P1-3 round 3: headless driver, re-review fixes
Phase: 1, Stage B wrapper
Goal: Fix the round-2 re-review's new findings without undoing round 2.
You own: drivers/. Touch nothing else.
Inputs: the round-2 re-review (handoffs/P1-3-4-rereview.md was its task). Its verdict: all 7 round-1 findings fixed; four new findings caused or left by the process-group change, below. The reviewer's probe scripts are in the session scratchpad (parent.ts, linger-check.ts, kill-check.ts); you may read them.
Shared types: unchanged.

Lead decisions
- N1: add SIGQUIT to the handled signals, with a test like the SIGTERM, SIGHUP and SIGINT ones (exit 131).
- N2: document it. In the driver's header comment: nohup does not protect wingman, because the driver's SIGHUP handler replaces an inherited "ignore"; use setsid or a terminal multiplexer instead.
- N3: once the result event is in, wait for the process to exit for at most 10 seconds, then stop the group and return the finished turn. Test it with the linger fake and a long timeout_ms: the turn must come back in about 10 s, not at the timeout.
- N4: after every turn, normal exit included, stop whatever is left in the run's process group (SIGTERM to the group, then SIGKILL after 5 s if anything is still there). Wingman owns each run; in -p mode nothing from a finished turn should outlive it. smoke.ts reports, after each turn and before that stop, whether the group still had live processes, so the live run shows whether claude -p leaves anything behind.
- Smoke test: the developer had it run before this round (5 December 2026), on the round-2 driver. Log: evals/runs/p1-3-smoke.txt (git-ignored). All four checks passed: plan sign-in (apiKeySource "none"), the same session on both turns, turn 2 on Haiku accepted --effort low, Wingman's agents loaded with Explore and Plan off. First event at 0.41 to 0.45 s. modelUsage is cumulative on --resume, like total_cost_usd: turn 2's modelUsage repeats turn 1's Sonnet entry. Update the TurnResult.model_usage doc comment in headless.ts to say so; the decision log (P1-5, lead) subtracts per model. Do not run the smoke test again.

Reviewer's findings for P1-3, word for word
N1 [P1-3] A terminal Ctrl-\ (SIGQUIT) now leaves the run going after wingman dies.
- Where: `drivers/headless.ts:115` handles only SIGINT, SIGTERM and SIGHUP. With `detached: true` (`:218`), the terminal's SIGQUIT reaches wingman only. Its default action kills wingman without running the exit handler at `:114`.
- Evidence: I ran `parent.ts` in its own group and sent SIGQUIT to the group, as a terminal would. Result: "parent alive? no; fake left: 1".
- Before this round: Ctrl-\ reached claude directly, because claude was in the terminal's group.
- Smallest fix: add `"SIGQUIT"` to the list at `:115`.

N2 [P1-3, low] The SIGHUP handler overrides an inherited "ignore SIGHUP", so `nohup wingman run …` dies when the terminal closes.
- Evidence: I started the parent with SIGHUP ignored, then sent SIGHUP. Result: "parent alive? no". A control `bun` without the driver: "alive? yes".
- Cause: `headless.ts:116-118` exits with 129 when its handler is the only listener.
- Smallest fix: document that `nohup` does not protect wingman, and suggest `setsid` or a terminal multiplexer instead. Bun cannot read the inherited disposition, so the handler cannot simply skip it.

N3 [P1-3, low] A run that hangs after its result holds the finished turn until `timeout_ms` (30 minutes by default).
- Where: `headless.ts:170` still waits for `p.exited` after the result arrives. The same happens at `:175` when a child keeps stderr open.
- Evidence: `linger-check.ts` with `timeout_ms: 4000` returned after 4004 ms, with `duration_ms` 4003.
- Smallest fix: once the result is in, wait for exit with a short grace period (about 10 s), then stop the group and return the turn.

N4 [P1-3, low, unsure] After a normal exit the group is not stopped.
- Where: `headless.ts:206-207`.
- Effect: anything Claude leaves behind (a background Bash task, an MCP server) keeps running in a session with no controlling terminal, out of reach of the terminal's signals. I do not know whether `claude -p` leaves such processes.
- Suggestion: the smoke test could check after each turn that the run's process group is empty.

Done when: N1 to N4 are handled as the lead decisions say, each with a test (N2 is a comment). Round 1 and 2 tests still pass. bun test drivers passes and pgrep -fl fake-claude is empty afterwards. ~/.bun/bin/bunx tsc --noEmit -p . has no errors. The smoke script still refuses /tmp/not-a-worktree and ~/jarvis.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run and make no worktree. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
