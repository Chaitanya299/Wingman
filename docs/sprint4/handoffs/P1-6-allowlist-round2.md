Task: P1-6 allow-list re-review (round 2): deny rules for --output
Phase: 1, Stage B wrapper
Goal: Check that your finding is fixed, that the fix stops every --output form the allow rules reach, and that nothing else changed in behaviour. Give a verdict.
Read first: handoffs/P1-6-allowlist.md (round 1) and handoffs/P1-3-disallowed.md (the driver's part).
Code: `git diff -- bin/wingman.ts bin/wingman.test.ts engine/pipeline.ts engine/ui/session.ts engine/ui/ui.test.ts drivers/headless.ts drivers/headless.test.ts engine/types.ts`. Read the changed parts whole.
You own: nothing. Read-only: change no files.

Your round-1 finding, word for word

**Finding (medium, safety): `rtk git diff|log|show … --output=<path>` writes a file at any path, and `log` and `show` let Claude choose its text.**
- Where: `bin/wingman.ts:28-29`, the rules `Bash(rtk git diff *)`, `Bash(rtk git log *)` and `Bash(rtk git show *)`.
- Evidence (`p16al/out.sh` and `abbr.sh`, in a scratch repo, writing only to scratch):
  - `rtk git diff --output=<file>`, `rtk git log -1 --output=<file>` and `rtk git show --output=<file>` each wrote a file.
  - `rtk git log -1 --pretty=format:LINE_CHOSEN --output=<file>` wrote exactly `LINE_CHOSEN`, 11 bytes.
  - `--output <file>`, with a space instead of `=`, works the same way. Abbreviated forms (`--outp=`, `--out=`) did not.
  - `rtk git status --output=<file>` wrote nothing.
- Why Claude Code does not catch it:
  - Its docs say an allow rule matches `git log --output=<file> main` (the wildcard table).
  - Its redirect checks (working directories, protected paths, `~`) apply only to shell redirects like `> file`, not to a program's own flag.
  - So under acceptEdits, Claude could write text it chose into, for example, a shell startup file, without being asked.
- This goes beyond the developer's "read-only" scope and beyond "commands Claude Code already allows": per the handoff, Claude Code's own read-only check catches `--output`.
- The `ponytail:` note at `:26-27` names `git diff` and `git log` only. It misses `git show`, and it misses that the text can be chosen.
- Smallest fix, your call:
  - **a.** Add an option to `drivers/headless.ts` (P1-3's file) that passes deny rules through `--disallowedTools`, then deny `Bash(rtk git diff *--output*)`, `Bash(rtk git log *--output*)` and `Bash(rtk git show *--output*)`. Per the docs, deny rules also match past any leading assignment.
  - **b.** Keep only the exact forms `Bash(rtk git diff)`, `Bash(rtk git log)` and `Bash(rtk git show)`, and send the argument forms through the denial offer.
  - **c.** Use a PreToolUse hook.

The lead's decision: a. It keeps the everyday argument forms (`rtk git diff -- <file>`, `rtk git log --oneline`) pre-approved, which was the point of the developer's "Read-only rtk forms".

What changed
- Driver (built by the driver agent, handoffs/P1-3-disallowed.md): `TurnRequest.disallowed_tools?: string[]` (engine/types.ts); `refusal()` checks it like the allow-list when present (`badRules()`), "deny list …"; `claudeArgs()` puts `--disallowedTools` and its rules, one argv element each, just before `--allowedTools`, which stays last. 2 driver tests (argv shapes; refused lists start no process).
- Lead: `DENIED_TOOLS` in bin/wingman.ts: for git diff, git log and git show, `Bash(rtk <c> --output*)` and `Bash(rtk <c> *--output*)` (the first in case a `*` does not match empty text). `sessionOptions()` passes it as `disallowed_tools`; `SessionOptions.disallowed_tools` and `SendOptions.disallowed_tools` carry it to the driver on every turn, the denial rerun and `run` included. `r` only adds allow rules, and a deny rule wins, so `r` cannot lift these. The round-1 `ponytail:` note is gone; DENIED_TOOLS's comment says why.
- Tests: bin/wingman.test.ts checks the options carry both lists and the six deny rules; ui.test.ts checks a session turn's argv has `--disallowedTools <rule>` before `--allowedTools`.

Lead's rerun (5 December 2026): full suite 409 pass, 0 fail; tsc clean; no fake-claude left.

Done when: a verdict (pass or needs changes) with evidence. Check in particular:
- Does every --output form you found (`=`, a space, after other arguments, first argument) match one of the six deny rules under Claude Code's documented matching? Say which you could settle from the docs and which only a live run can settle (the lead plans a paid live recheck and needs to know what it must cover).
- Could a deny rule refuse an ordinary read-only command it shouldn't (for example a path or a pretty format containing "--output")?
- Do deny rules reach claude on every turn: the first, a resumed one, the denial rerun, after /new, and `run`?
Run: ~/.bun/bin/bun test bin engine/ui drivers; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards. Scratch scripts and the fake claude are fine; keep HOME pointed at scratch for any bin/wingman.ts run.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, your finding fixed or open with evidence, the three checks, then the commands you ran.
