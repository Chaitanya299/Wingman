Task: P1-3 follow-up: one low finding from the round-3 re-review
Phase: 1, Stage B wrapper
Goal: Close N5. P1-3 passed review and is committed; this is a small change on top.
You own: drivers/. Touch nothing else.
Shared types: unchanged.

Lead decision
- N5: take the reviewer's fix. Race the stdout reader against p.exited as well as the timeout; once the process has exited, give the reader at most EXIT_GRACE_MS before treating stdout as ended, then report the exit as kind "process" with its exit code.
- Residual risks from the same review are recorded, not changed: SIGTERM after the grace may land during SessionEnd hooks or the session save; a setsid grandchild escapes the group stop; the leftover `ps` call has no time limit.

Reviewer's finding, word for word
N5 [P1-3, low] A crash with no result is reported as a timeout when a child of the run holds stdout open.
- Where: `drivers/headless.ts:217` waits only for the stdout reader or the timeout. The reader ends only when stdout closes, so the exit at `:221` is never reached.
- Evidence: I used a scratch fake that starts a `sleep` inheriting stdout and then exits 1 with no output. `runTurn` with `timeout_ms` 4000 returned `{"kind":"timeout","after_ms":4000}` after 4003 ms, not a `process` failure with exit code 1. With the default timeout, that report would take 30 minutes. Nothing is left running, because `end()` stops the group.
- Unsure: how often Claude Code's children inherit its stdout. Its tools, hooks and MCP servers normally get their own pipes.
- Smallest fix: also race `p.exited` at `:217`. Once the process has exited, give the reader `EXIT_GRACE_MS` before treating stdout as ended.
The reviewer's probe (fake-stdout-hold.ts, probes3.ts) is in the session scratchpad; you may read it.

Done when: a test where the fake starts a child that inherits stdout and then exits 1 with no output returns kind "process" with exit_code 1 within about EXIT_GRACE_MS plus a little, with timeout_ms 60_000, and leaves nothing running; a normal result whose process exits while a child still holds stdout still returns the result; all 22 earlier tests pass. bun test drivers passes and pgrep -fl fake-claude is empty afterwards; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run and make no worktree. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
