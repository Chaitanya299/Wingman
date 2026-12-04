Task: P1-6 re-review (round 2): the wingman command and its screen
Phase: 1, Stage B wrapper
Goal: Check that your round-1 findings 1 to 8 are fixed as the lead decided, that nothing else changed in behaviour, and give a verdict.
Read first: handoffs/P1-6-review.md (round 1's handoff).
Code: `git diff -- engine/pipeline.ts` (keepModel) and the untracked engine/ui/ (screen.ts, session.ts, terminal.ts, ui.test.ts), bin/wingman.ts, bin/wingman.test.ts (new), bin/build.test.ts, package.json. Read them whole.
You own: nothing. Read-only: change no files.

Your round-1 findings, word for word

**1. Medium: a failed decision-log write crashes wingman after the turn has already run and been paid for.**
- Where: `engine/ui/session.ts:47` and `:81` (the loop), `:179` (`runOnce`). `writeLog` throws, and nothing catches it.
- Evidence (`p16/logfail.ts`, with HOME set to a read-only scratch folder):
  - `runSession` threw `EACCES … mkdir` after 1 turn had run.
  - `runOnce` threw the same, so `wingman run` prints no JSON for a turn that ran.
  - The error text holds only the path, no prompt text.
- Smallest fix: wrap the log call, print one line ("decision log not written: …") and go on.

**2. Medium-low: a missing editor crashes the session from the review screen.**
- Where: `engine/ui/terminal.ts:53`. `Bun.spawnSync` throws `ENOENT: posix_spawn '/nonexistent/editor'`, which escapes through `session.ts:145`.
- Evidence (`p16/editfail.ts`): "edit THREW". The temp folder was still removed (0 `wingman-edit-*` left). An editor that exits non-zero correctly returns the text unchanged.
- Smallest fix: catch the error in `edit`, print a short message, and return `text`.

**3. Medium-low: an option before the command is not parsed.**
- Where: `bin/wingman.ts:28` takes only `argv[0]` as the command; `:58` takes only `argv[1]` as the prompt.
- Evidence (`p16/main.sh`, with a fake claude and scratch HOME):
  - `wingman --cwd <dir> run "<prompt>"` starts the interactive loop. With stdin closed it prints "> " and exits 0, with no JSON, so a script sees success.
  - `wingman run --no-text "<prompt>"` exits 2 ("needs a prompt").
- Smallest fix: take the first argument that is neither an option nor an option's value as the command, and the next such argument as the prompt.

**4. Low: checklist 8.6 is only partly met. A model switch is not shown when the prompt goes without a brief.**
- Where: `engine/ui/screen.ts:66`. `autoLine` returns `passLine` before it adds `switchLine`.
- Evidence (`p16/swline.ts`): a risky prompt on a Sonnet session routes to a switch to Opus. With a brief, the line includes "switch: Sonnet → Opus (…re-reads ~20k tokens.)". With the same route and reason "brief too long", "rewrite refused" or "already clear", it shows only "… on Opus".
- These sends also skip the review screen in review mode.
- Reachability: "brief too long" and "rewrite refused" can carry a switch. I could not build an "already clear" prompt that switches, because the risky prompts I tried all got guardrail briefs.
- Smallest fix: add `switchLine(p, current)` on the pass-line path whenever `p.decision` is set.

**5. Low: `--max-budget-usd Infinity` is accepted at `bin/wingman.ts:40` (`Number(budget) > 0`).**
- The driver then refuses every turn. `run` gives `{"ok":false,"error":"process",…}` and exit 1, with no reason given.
- Fix: `Number.isFinite(n) && n > 0`.

**6. Low: Ctrl-C at the denial offer ends the session with exit 1, not 130.**
- Where: `session.ts:87` returns false, and `:154` then returns 1.
- Evidence: scripted run, exit code 1 after 1 turn.

**7. Low: tools allowed with `r` carry over `/new`.**
- Where: `session.ts:46` and `:105`.
- Evidence: after `/new`, the fresh session (no `--resume`) still passes `--allowedTools Bash(rm -rf build)`.
- The handoff calls it "the session's allow list". Whether it should outlive `/new` is your call.

**8. Low, plan question: the developer has no way to name a model.**
- `requested` is never passed to `prepare` (`session.ts:109`, `:120`), so R4 cannot be reached, and Fable "only on explicit request" (8.1) has no way in except an R6 ask.
- The handoff records only that a Fable "yes" is not carried forward. I am not sure whether P1-6 owns this; you decide.

Your notes and the decision you raised: SIGHUP or SIGTERM before the first driver turn skips the exit hook; answering `n` to a switch forced by the risk floor keeps risky work on Sonnet, below 8.8's floor.

What the lead changed
- 1: the loop's log call is wrapped: "decision log not written: <message>" and the loop goes on. `runOnce` keeps its JSON and adds `log_error`.
- 2: `edit` catches a spawn failure, prints "editor <name> did not start (…); the text is unchanged" and returns the text; the temp folder is still removed.
- 3: new `parseArgs()` in bin/wingman.ts: options anywhere, `--` ends them, value options take the next argument, unknown options and extra arguments are refused (exit 2), everything after `eval` passes through. `main()` uses it; `eval` reports a missing bun instead of throwing.
- 4: `autoLine` adds the switch line on the pass-line path too.
- 5: `Number.isFinite(n) && n > 0`.
- 6: `sendTurn` returns an exit code; Ctrl-C at the denial offer gives 130.
- 7 (lead: reset): `/new` resets the allow list to the command line's, and clears a requested model.
- 8 (lead: P1-6 owns the way in): `/set model <tier>` (one of the config's allowed models) sets `requested` for prepare until `/set model auto` or `/new`; the risk floor still applies (router R4). A yes to a Fable ask sets `requested` to fable for the task (R6). In HELP.
- SIGTERM and SIGHUP: the session listens and leaves with 128 + n through process.exit, so the exit hooks run (a run or a Haiku call is stopped).
- The floor decision (lead): a switch forced by the risk floor cannot be declined into a lower model: `keepModel` returns null when the route's reason holds "stays on Opus or above", so n sends nothing and the key reads "[n] do not send". `ponytail:` it reads the router's reason text; a test pins the wording with a real router decision; a `floor` field on Decision would be sturdier.
- New tests: bin/wingman.test.ts (4: parsing both orders, eval pass-through, refusals incl. Infinity and NaN, main's early exits); ui.test.ts +7: a failing log (loop and run), a missing editor, Ctrl-C at the denial offer (130) and /new dropping allowed tools, /set model, a switch line without a brief, the floor-forced decline, SIGTERM (143 with the exit hook run). The earlier decline test now uses a size-driven switch (the migration prompt is floor-forced now).

Lead's rerun (5 December 2026): `bun test engine/ui bin/wingman.test.ts` 26 pass; full suite 404 pass, 0 fail; tsc clean; no fake-claude left; ~/.wingman absent; no wingman-edit-* folder left.

Done when: a verdict (pass or needs changes); findings 1 to 8 and the two raised points each fixed or still open, with evidence; then any new findings with file, line and evidence. Check in particular: can `/set model` reach a model outside allowed_models or below the floor; can the reworked parser misread a prompt as an option or a command; does the SIGTERM listener change anything during a turn (the driver also listens)?
Run: ~/.bun/bin/bun test engine/ui bin; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards; git diff --stat -- prompt-enhancer tools/judge drivers. Scratch scripts and the fake claude are fine; keep HOME pointed at scratch for any bin/wingman.ts run.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, the items one by one, new findings with evidence, then the commands you ran.
