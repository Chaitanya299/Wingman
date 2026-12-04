Task: P1-5 follow-up review: two low findings from round 2, and the brief-too-long reason
Phase: 1, Stage B wrapper
Goal: Check three small changes to the lead's pipeline on top of c33b7b0 (P1-5, reviewed) and give a verdict.
Code: `git diff -- engine/pipeline.ts engine/pipeline.test.ts`.
Depends on: the rewriter's brief cap (handoffs/P1-2-brief-cap.md, uncommitted, in review): its `send` fallback carries the reason `size: brief over 4,000 characters`.
You own: nothing. Read-only: change no files.

Your round-2 findings, word for word

**N2. Low, P1-5 (a side effect of the F5 fix): a Haiku call that is running outlives wingman's Ctrl-C.**

- **Evidence:** `p15r2/ctrlc-parent.ts` ran in its own group (perl, with SIGINT reset to the default). It called `askHaiku`, whose stand-in hangs for 12 s. I sent SIGINT to the parent's group.
  - Result: the parent was gone and the stand-in was alive, in its own process group.
  - It exited on its own by 13 s.
- **Impact:** a real call has no tools, so it ends in about 3 s and writes to a closed pipe. The cost is one Haiku call, capped at $0.05. Only an API stall would keep it longer, and wingman no longer bounds that. Before round 2, the terminal's Ctrl-C reached it.
- **Smallest fix:** in `askHaiku`, `process.once("exit", kill the group)`, with `process.off` in the finally.
  - This covers exits through `process.exit`: the driver's guard after the first turn, or P1-6's Ctrl-C handler.
  - Do not add a SIGINT listener there. `drivers/headless.ts:151` exits only when it is the signal's single listener.
  - Before the first driver turn there is no SIGINT handler, so a bare Ctrl-C skips 'exit' handlers. P1-6 would need to stop the Haiku group itself.

**N3. Low, F4, unverified against a real run: two cases where context_tokens is less accurate.** Both err on the safe side (the router asks more often).

- **Synthetic last event:** if the last main assistant event has all-zero usage, `lastContext` becomes 0 (unknown) and replaces a known figure from earlier in the turn.
  - Probe case 2: 0.
  - Claude Code writes `<synthetic>` messages with zero usage for API errors. I have not checked whether `-p` stream-json emits them.
  - Fix: only set the figure when the sum is above 0 (`pipeline.ts:343`).
- **/compact turn:** if a /compact turn emits no assistant event, the fallback uses modelUsage. That would count the compaction request's input, which is the size before compaction.
  - Probe case 7: 152700, although the session is small afterwards.

What the lead changed
- N2: taken as written. askHaiku registers `process.once("exit", stop)` after the spawn and removes it in the finally; `stop` kills the group (falls back to the one process). No SIGINT listener. The bare-Ctrl-C gap before the first driver turn is left to P1-6 (noted in a `ponytail:` comment; it goes into P1-6's handoff).
- N3, synthetic event: taken as written; a main event whose sum is 0 leaves the earlier figure.
- N3, /compact: no change. It errs on the safe side, and the next turn's figure corrects it. Recorded as a known limit.
- New: `Ready.reason` gains "brief too long". When the rewriter returns `send` with a reason starting `size:`, the pipeline reports "brief too long" instead of "already clear" (the text is the prompt plus `<slot>: <answer>` lines, not the bare prompt).
- Tests: a child wingman that calls askHaiku on a hanging stand-in and exits after 400 ms leaves no stand-in (fails with the exit hook removed: checked by mutation); the context_tokens test has a zero-usage main event after the real ones; long answers give "brief too long" with the prompt first.

Lead's rerun (5 December 2026): 26 pipeline tests pass; full suite 359 pass, 0 fail (the router agent is working in engine/router/ at the same time); tsc clean; nothing left running.

Done when: a verdict (pass or needs changes); N2, N3 and the reason each fixed or open, with evidence; then any new findings. Check in particular: the exit listener never leaks (a normal return, a throw, a timeout, many calls), and it cannot stop another call's group or a driver run.
Run: ~/.bun/bin/bun test engine/pipeline.test.ts; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl "fake-claude|sleep 3" afterwards. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run, make no worktree, do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not write to ~/.wingman. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, the three items, new findings with evidence, then the commands you ran.
