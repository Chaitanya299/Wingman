Task: review the P0-5 rerun build ((c) dropped)
Phase: 0 (P0-5)
Goal: confirm evals/switch-tests.ts and its tests are fit for the live rerun of (a) and (b). You are read-only: no edits, and no live or paid call.

Read handoffs/P0-5-rerun.md for what was asked. The developer's decision: (c) is dropped entirely, after Opus 5.5's safeguards refused it as a request for internal reasoning.

**Check:**
1. **(c) is gone:** no code words, recall turns or verdicts, and `showThinkingSummaries` is removed. No turn's prompt asks about reasoning, thinking, memory or earlier turns, and the new test enforces that.
2. **Every guard from rounds 1 to 3 is still present and still fails a test when removed:**
   - the cap check and the per-turn budget;
   - the model and fallback check;
   - the no-prompt-tokens stop;
   - message ids;
   - num_turns on a session's first turn only;
   - no tools, with Glob and Grep denied;
   - `--strict-mcp-config`;
   - auto memory off;
   - plan sign-in only;
   - worktree removal;
   - the `/usage` probe rules;
   - the dashed and plain home replacements.
3. **The logbook:** about 100K tokens at 2.1 characters per token. Check the `--estimate` numbers: $2.59 expected, $4.41 worst case. The run cap is $8.63, what is left of the $10.
4. **The hazard the builder fixed.** The refusal tests called `main()` without `--claude`. A mutation of the cap guard or the in-repo guard would then have started the real claude from `bun test`.
   - Confirm that every `main()` call in the tests now passes a fake claude or one that cannot run.
   - Only after confirming that, and with the real claude kept off PATH in your scratch copy, run the three mutations that were blocked before: "no cap required", "worktree inside the repo allowed" and "worktree not removed". Say whether each fails a test.
5. **Privacy:** no prompt data, no absolute paths, no username.

**Baseline pass 1 is running during this review.** Create, delete or rename nothing in the repo. Scratch work goes outside it.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix).
