Task: review classifier v2 step 5, part A (the v2 eval arm), before the paid run
Phase: 1, classifier v2 (ADR-0010)
Goal: before the developer's approved live run spends anything, confirm that the v2 arm measures v2 as the pipeline runs it, and that the run cannot leak prompt or transcript text.
Code: uncommitted, in three files:
- evals/classifier-eval.ts
- evals/classifier-eval.test.ts
- evals/CONTRACT.md

Compare with HEAD `dbc6940`. The task is handoffs/C2-5-v2-eval.md, part A.

The lead's answers to eval's questions, already built:
- a gate pass counts as no floor, because it is never classified or routed;
- latency and the timeout rate cover only rows that made a classifier call, with n printed.

You own: nothing. Read-only: change no files.

Check in particular:
1. **The arm is the pipeline.** `v2Arm` calls `prepare()` with the eval's wrapped claude. Check that nothing scored comes from copied logic. Also check that `predOf` maps every `Prepared` shape:
   - Ready: pass, unsure, unknown, as typed, facts, brief, error or raw;
   - Ask.

   Workflow, ask and risk_high come from combine(). Type, second job and "continues" come from the model's own reading, because `reliable_types` is empty. Is that the right thing to score, and is it labelled as such in the summary and CONTRACT.md?
2. **The previous turn.** `--build-context` ports C2-1's previous-turn rules. Check:
   - the caps are the classifier's own (`PREVIOUS_CHARS` and `REPLY_TAIL_CHARS`);
   - the scrub runs on both texts;
   - sidechain and meta lines are skipped;
   - a first-in-session row gets empty context;
   - the file is git-ignored, hashed, and refused when edited;
   - the build refuses to overwrite.

   The gate uses `last_reply` too. Does the arm give the gate the same context prepare gets in a live session?
3. **The floor applied.** A Ready uses its own decision. An Ask is routed with `route(routeView(c), first turn, requested haiku)`. Check that this matches what prepare does once the ask is answered. Also check:
   - after a failed call, the keyword floor still holds;
   - the free arms show "not comparable" and their summary is byte-identical to step 4a's.
4. **The stop rules and cost.**
   - "unsure" and "error" count as failures;
   - `STOP_COST_USD = 1` and `STOP_FAILS = 5` hold across the three runs;
   - a killed call logs no cost, and the summary says so;
   - nothing in the live path can make more than one call per row per run.
5. **Privacy.** Check that the summary, combined.md, rows, calls, the context file and the CLI output hold:
   - no prompt text;
   - no transcript text;
   - no reply text;
   - no local paths.

   The only exception is the git-ignored context file, which must hold only the capped context. Also check that `--wrap` logs nothing of the prompt or reply.
6. **Tests.** Check that each new test fails when its piece is reverted. The eval agent reports 7 mutations, plus the latency one.
7. **CONTRACT.md.**
   - the stale lines are fixed;
   - all 21 PROPOSED markers are still there;
   - it says the held-out run waits for step 6;
   - the gate-pass and latency lines are in.

The lead's rerun (8 December 2026):
- `bun run test`: 455 pass, 0 fail.
- tsc: exit 0.
- Eval tests: 62 pass, 0 fail.
- The free arms' summary is byte-identical to step 4a's.
- The context file is git-ignored.
- The diff has no local paths.

Done when: a verdict (pass or needs changes), then findings by severity, each with file, line and evidence.

Run:
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `git diff --stat -- prompt-enhancer tools/judge .claude-plugin`

You may run the CLI against a fake claude in your scratchpad.

Limits:
- no real `claude -p` or Haiku call;
- no `--build-context` into evals/runs/: use a copy, or a made-up HOME, in your scratchpad;
- no worktree, no replay, no commit;
- keep prompt, transcript and reply text out of your reply.

Reply: the verdict, the findings, then the commands you ran.
