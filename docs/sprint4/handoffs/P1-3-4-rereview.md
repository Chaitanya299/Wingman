Task: P1-3 and P1-4 re-review (round 2): headless driver and Phase 1 router
Phase: 1, Stage B wrapper
Goal: Check that your round-1 findings are fixed, that the lead decisions are applied, and that the fixes broke nothing. Give each part a final verdict.
Read first: handoffs/P1-3-round2.md and handoffs/P1-4-round2.md (your findings, word for word, with the lead decisions); handoffs/P1-3-4-review.md for context.
Code: drivers/ (headless.ts, headless.test.ts, fake-claude.ts, smoke.ts); engine/router/ (index.ts, router.test.ts, README.md).
You own: nothing. Read-only: change no files.

What changed, per the builders:
- P1-3 (19 tests): the installer works from realpathSync(target)/.claude and lstats every step, so any symlink on the path is a conflict before anything is written; each run starts detached in its own process group and every stop goes to the group (SIGTERM, then SIGKILL after 5 s); the driver stops running groups on wingman's exit, SIGINT, SIGTERM and SIGHUP (handlers installed on the first runTurn); notAWorktree() in smoke.ts resolves symlinks and requires --git-dir to differ from --git-common-dir, and the live part runs only under import.meta.main; refusal() checks types and runs inside the try; a result that arrived before a timeout is returned as a finished turn; reading stdout stops at the result event; stronger timeout and start-up tests; the previous_total_usd doc covers failed turns. The builder ran mutation checks for each fix.
- P1-4 (72 tests): decisions A to G applied. Decision carries session_model and session_effort; PINS map with a test against claude/agents/*.md; delegation only when the route's model equals the pin; route(input, cfg) takes the parsed config and index.ts no longer imports the TOML; unknown or zero context size asks; the policy-value test removed; E32 and E33 rows added, plus E35 to E37.

Lead decisions (do not report these as findings):
- Everything listed under "Lead decisions" in both round-2 handoffs.
- P1-3: because each run is its own process group, a terminal Ctrl-C reaches wingman only; the driver stops the turn on SIGINT. How the loop handles Ctrl-C is the interface's (P1-6) call.
- P1-4: the migration and security task types and the security domain stay in the Opus floor; only devops_config and infra left it.
- The developer has given the go for the driver's live smoke test after this review passes. Do not run it.

Done when: two final verdicts (P1-3: pass or needs changes; P1-4: pass or needs changes). For each of your round-1 findings 1 to 18: fixed, answered, or still open, with evidence. Rerun your probe scripts (kill-check.ts, parent.ts, sym-check.ts, throw-check.ts, gt/, router-check.ts) against the current code. Then any new findings from the fixes, each with file, line and evidence and marked P1-3 or P1-4. Check in particular: the new signal handlers do not swallow a signal wingman should die on and do not leave a process running; a detached group cannot outlive wingman in the cases the tests cover; notAWorktree() rejects ~/jarvis and anything that resolves to it.
Run: ~/.bun/bin/bun test drivers engine/router; pgrep -fl fake-claude afterwards (must be empty); ~/.bun/bin/bunx tsc --noEmit -p .; git -C ~/jarvis status --short and git -C ~/jarvis worktree list (read-only). Never run smoke.ts against a real worktree, never run evals/replay.ts, never start claude -p.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: two final verdicts, a status for each round-1 finding, new findings with evidence, then the commands you ran.
