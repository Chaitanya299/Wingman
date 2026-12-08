Task: classifier v2 step 6: fix the review's findings on the held-out build and `--heldout`
Phase: 1, classifier v2 (ADR-0010)
Goal: the skims show no label for a blind row, and `--heldout` scores and logs correctly. The review (handoffs/C2-6-review.md) said needs changes. The developer has not sent any labels yet, so nothing they wrote needs redoing.

You own: as in handoffs/C2-6-label-sets.md.

The review's findings, word for word, except that local paths are shortened to repo-relative:
> 1. **Possibly blocking, 4 blind rows: each skim's header shows a full example label next to a real blind row's id.**
>    - Where: evals/runs/heldout-build/assemble.ts:78 builds the example from `rs.find((r) => r.blind)!.id`, followed by fixed example values (control no, bug_fix, diagnose, ask none, risk normal, second_job none, continues yes).
>    - The four ids, all blind in heldout.jsonl: random 44b370c8ea, ask 7047b00c63, high_risk bf05ae1908, control c-54604c3a98.
>    - So a blind row carries a suggested label in the skim. In the high-risk skim the example even says "risk = normal".
>    - The same header, at assemble.ts:77, shows "`<id>: continues = no`" on four real non-blind rows: fdd8235965, bf435b0669, a93a1abbd8 and c-2e320b1949. All four are pre-filled "continues yes", so the example reads like a correction. This part is not blocking.
>    - Smallest fix: put `<id>` in both example lines and regenerate the header.
> 2. **Medium: `found_by` on blind control rows reveals the builder's control call.** sets.ts:51-52 writes `isControl ? 'short_after_reply' : 'short_after_reply_task'`. assemble.ts:28 strips only `control_pick`. [...] Fix: set `found_by: short_after_reply` on all 40 control rows. sets.json already keeps `control_pick` as the build record.
> 3. **Medium: `--heldout --v2` crashes if the stop rule fires in run 1, after the run is already logged.** `heldoutMarkdown` → `controlCounts` throws `no prediction for <id>` for rows that runLive never reached. `logHeldoutRun` runs before `runLive`. [...] A second probe reused the same `--out`. runLive refused it, but the log count still rose to 2 with nothing run. Fix: score the v2 held-out arm only over rows in `live.rows` and show the stopped line. Log after runLive's folder check, or move that check before logging.
> 4. **Medium: no high-risk recall capped at 3 rows per session.** `heldoutMarkdown` gives only the per-set line over all rows.
> 5. **Low: labels.ts still holds pre-fills for 9 of the 28 blind rows.** random 4, high_risk 2, control 3, ask 0. assemble.ts:26 ignores them, so heldout.jsonl and the skims are clean. Risk: one could be merged by mistake when the blind rows are filled from the developer's answers. If they are meant as the hidden proposals for the "how much the proposals sway" measure, they cover only 9 of 28 rows.
> 6. **Low: some new pieces have no test that fails when they are reverted.** H6b: 'too-long' and 'image' removed from `NOT_CONTROL`. H16: the held-out v2 run uses the context without `checkContext`. H17: the "rules-only and v1 (frozen): not scored here" line removed. H22: the `continues_previous` check removed from `loadHeldout`. H23: the ask-slot check removed from `loadHeldout`. X6: the URL rule's value allowed to run past `&` and eat later parameters. The test only checks `startsWith`.
> 7. **Low: the URL scrub rule also eats trailing punctuation.** [...] Already the case before this change.

Lead's decisions:
1. **Fix:**
   - put `<id>` in both example lines;
   - regenerate the four skims, changing the headers only, with the row blocks byte-identical;
   - report each skim's diff as a line count.
2. **Fix:** set `found_by: short_after_reply` on all 40 control rows. The text and context hashes don't change.
3. **Fix:**
   - score the held-out v2 arm only over the rows runLive reached, and show the stopped line;
   - log a run only after runLive has accepted its output folder, so a refused or reused `--out` is never counted;
   - add a test for each.
4. **Fix:** "the report" means `--heldout`'s output. Add a high-risk line that keeps at most 3 rows per session, the first 3 in seeded order, next to the all-rows line. Add a test.
5. **Keep the blind proposals, but hidden and complete,** so the sway measure works:
   - move the builder's proposals for blind rows out of labels.ts into a separate git-ignored file, evals/set/heldout-blind-proposals.jsonl;
   - fill it for all 28 blind rows by reading, with no model call;
   - nothing that builds the skims or heldout.jsonl may read it;
   - part B compares the developer's blind answers with it (agreement per field), and compares the pre-filled rows' change rate with that, and never merges it;
   - add a guard and a test: the assembler refuses if any blind row in its output carries a value.
6. **Fix:** add tests so that each of the six mutations fails a test.
7. **Accept with no change.** Over-redaction is the safe direction for a scrub. The X6 test covers the `&` boundary.

Done when:
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass;
- the free arms on the dev set are still byte-identical to step 4a's;
- `--heldout` still refuses, and writes no log.

Reply with counts only:
- the files changed;
- the skim header diffs;
- the blind proposals: 28 of 28 filled, and kept separate;
- the tests and mutations caught.

Limits: as in handoffs/C2-6-label-sets.md. No model call, no commit, and no prompt text in your reply.
