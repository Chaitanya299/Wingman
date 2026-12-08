Task: fixes-only re-review of classifier v2 step 6, part A, round 2
Phase: 1, classifier v2 (ADR-0010)
Goal: check that the review's findings (handoffs/C2-6-review.md) are fixed as the lead decided in handoffs/C2-6b-review-fixes.md, and that nothing else changed.
Code: uncommitted evals/ changes, against HEAD `df5cdb8`. Compare them with your round-1 mirror (scratchpad c26/m4).
Data: git-ignored, in evals/set/ and evals/runs/heldout-*.
The developer is labelling from the regenerated skims now.

You own: nothing. Read-only.

What eval reports it did:
1. `<id>` in both header example lines. Each of the 4 skims has a 2-line header diff, and the row blocks are byte-identical.
2. `found_by` is short_after_reply on all 40 control rows.
3. `checkOut()` runs before a held-out run is logged, and v2 is scored only over the rows run 1 reached.
4. A capped high-risk line, using a new `seeded_rank`. On the real set it keeps 19 of 22 rows.
5. The blind proposals live in evals/set/heldout-blind-proposals.jsonl, 28 of 28, and nothing that builds the set reads it.
   - The 9 stray pre-fills are gone from labels.ts.
   - `loadHeldout` refuses an unconfirmed blind row that has a value. So part B must fill a blind row and set `confirmed: true` in one write. The lead accepts that.
6. Tests: 10 of 10 mutations caught, including the review's six.
7. No change, as decided.

The lead's rerun:
- `bun run test`: 463 pass, 0 fail.
- tsc: exit 0.
- `--heldout` exits 2 and writes no log.
- No real row id appears in any skim header.
- The diff adds no local paths.

Check in particular:
- every skim row block is byte-identical to round 1's, and no header names a real id;
- the `seeded_rank` values reproduce part A's seed+2 order and round 2's for touched_later;
- the proposals file can't reach heldout.jsonl, a skim or the scorer;
- the blind guard can't refuse a correctly confirmed row;
- each new test fails when its fix is reverted.

Done when: a verdict per finding, then anything new with file, line and evidence.

Run:
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun test ./evals/*.test.ts`

Limits: as in handoffs/C2-6-review.md. No model call, no write into evals/, no commit, and no prompt text in your reply.
