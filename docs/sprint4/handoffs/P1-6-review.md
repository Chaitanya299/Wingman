Task: P1-6 review: the wingman command and its screen
Phase: 1, Stage B wrapper
Goal: Review the interface the lead built (new agents cannot be spawned in this session: the context-mode hook changes every Agent call, so auto mode refuses it) and give a verdict.
Read first: docs/sprint4/prompts/interface.md (the task's acceptance criteria and mock-ups), plan/04 "The nine rules", plan/09 "Commands" and "Safety details", the checklist rows naming P1-6: 4.1, 4.4, 4.8, 5.7, 5.8, 6.2, 6.10, 6.12, 8.6, 8.11, 9.7, 9.13, 9.15, 9.16, 9.17, 12.3, 12.5.
Code (new): engine/ui/screen.ts (pure screens), engine/ui/session.ts (the loop, `runSession`, and `runOnce` for `wingman run`), engine/ui/terminal.ts (real terminal IO), engine/ui/ui.test.ts, bin/wingman.ts (commands). Changed: engine/pipeline.ts (`mergeJobs`, `keepModel`: `git diff -- engine/pipeline.ts`), bin/build.test.ts (checks `--version`), package.json (version 0.1.0).
You own: nothing. Read-only: change no files.

What it does, per the lead:
- Commands: `wingman [--review|--auto] [--raw] [--no-text]`, `wingman new` (same; the ledger summary arrives with P2-1), `wingman run "<prompt>" [--max-budget-usd N]` (JSON out), `wingman doctor` (not built: exit 2, P2-1), `wingman eval <args>` (runs evals/replay.ts with bun from PATH), `--cwd`, `--permission-mode`, `--version`, `--help`. Bad values exit 2.
- In the loop: `/help`, `/set auto`, `/set review`, `/raw` (toggle), `/new`, `/quit`; Ctrl-D ends.
- Review mode (default) shows framework, model, what was added, switch and delegate lines, numbered split jobs, left-out pieces and a secret note, then the brief; keys: Enter sends, e edits ($VISUAL/$EDITOR on a private temp file, removed after; an edited text is re-checked for secrets), o sends the original as typed, a switches to automatic and sends, m merges split jobs (`mergeJobs`). Shown for a brief or for any prompt with routing lines added; a prompt going exactly as typed prints one line ("sent as written: already clear").
- Automatic mode prints one line: framework, model, added, job 2's model, and a switch line.
- Ask: the questions are shown and answered (Enter skips) before the rewrite; interview-only asks suggest /interview and send nothing.
- A switch the router wants confirmed: y goes ahead, n stays on the session's model (`keepModel`, logged as "the developer kept …"); on a first turn n sends nothing.
- After the turn: the answer, one line (model, this turn's cost, seconds, or why it failed), the decision log event (writeLog by default). A denied tool call is listed as an allow rule; r adds it to the session's allow list and sends "Carry on: the denied tool calls are now allowed." in the same session.
- Install conflict or install error: says nothing was run and ends with exit 1.
- Ctrl-C: during a turn the driver stops the run (it also listens) and the loop says "turn cancelled" and goes on; a second Ctrl-C, or one outside a turn (the Haiku call included), exits 130, so the Haiku call's exit hook stops its group (closes the P1-5 N2 gap). At the prompt, Ctrl-C or Ctrl-D ends the session.
- `wingman run`: a prompt that needs facts goes as typed with `unanswered` listed; a switch that needs confirming is not made (exit 2).
- Not built, recorded: shadow mode (compute and log, send as typed; checklists 4.9, 10.6) is left to P1-7, which decides rewriting's rollout; session state is not kept between wingman invocations; a Fable "yes" does not set `requested` for later turns of the task.

Lead's rerun (5 December 2026): `bun test engine/ui` 15 pass (incl. a child process cancelled mid-turn by SIGINT that carries on, one that exits 130 at the prompt, and piped input); full suite 393 pass, 0 fail; tsc clean; `wingman --version`, `--help`, `doctor` (2), an unknown command (2), `run` with no prompt (2), a bad budget (2) checked by hand; no fake-claude left; ~/.wingman not created.
Not done yet: the brief's live check (one prompt in review mode, one automatic, one split job, one bypassed, in a Jarvis worktree). It is paid; the lead asks the developer after this review.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence, most serious first. Check in particular:
1. Each acceptance criterion in prompts/interface.md and each checklist row above: met, partly met (say what is missing) or not met.
2. Key handling: can any key sequence send something other than what the screen showed (edit then merge, merge then o, a after e)? Can a Ctrl-C leave a run, a Haiku call or the terminal's raw mode behind?
3. Privacy: can prompt text reach anything but the decision log under ~/.wingman (the edit temp file, argv, a crash message)? Does --no-text hold on every path, `run` and the denial rerun included?
4. `wingman run` and `wingman eval`: exit codes and JSON fields right; anything that can throw out of main()?
5. Does the loop ever send on a model the developer did not see (switch line, keepModel, the denial rerun)?
Run: ~/.bun/bin/bun test engine/ui; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards; git diff --stat -- prompt-enhancer tools/judge drivers. You may write throwaway scripts in the session scratchpad, and drive the loop with scripted IO and the fake claude.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no real claude -p run (fake claude only), make no worktree, do not run evals/replay.ts. Do not write to ~/.wingman. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
