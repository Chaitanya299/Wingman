Task: classifier v2 step 6, part A, round 2: the lead's answers to part A's three questions, before the skims go to the developer
Phase: 1, classifier v2 (ADR-0010)
Goal: settle the set sizes and the random draw, so the developer labels the final rows once.

You own: as in handoffs/C2-6-label-sets.md.

The lead's decisions:
1. **High-risk is 19 of 30.** Widen "touched" from the prompt's own turn to the rest of the same task: the turns after it until the developer starts a new task, at most 5 turns. It must still be what was touched, never the words.
   - Record those rows as `found_by: touched_later`, and give their count apart.
   - Read candidates in seeded order, with at most 3 per session as before.
   - If the set is still under 30, stop there, report the count, and don't pad it. The lead tells the developer the lower bound that count gives.
2. **Control.** Yes, add 10 more control rows to the control set, from the same short-after-reply candidates in seeded order. The contract's target needs 30 rows labelled control in the held-out set, and the control set has about 19 after the blind rows.
3. **The 4 random rows that were not typed** (3 side-session briefs and 1 interrupt marker): drop them and take the next 4 ids in the seeded order. A brief or marker is never typed by the developer, so Wingman never sees one. Write the rule into the file's seed note: rows not typed by the developer are skipped in draw order.
   - Make extraction skip such rows in future: both the side-session brief marker and the interrupt marker. Add a test in evals/.
4. **Scrub.** `scrub()` in evals/extract.ts misses keys in URL query parameters. Catch credential-like query values: `sk`, `key`, `token`, `secret`, `password`, `auth`, `sig`, `signature` and `access_token`, in any case. Add a test.
   - Rerun the scrub over the git-ignored candidates.jsonl, heldout.jsonl and heldout-context.jsonl, and report how many rows changed.
   - If a change touches a dev-set row's text, stop and report it, so the frozen hashes are not broken silently.
5. **Contact details in one ask row:** leave them. They are the developer's own, in git-ignored files only.

Then regenerate the four skims.

Done when:
- the three checks pass: `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .`;
- the free arms on the dev set are still byte-identical to step 4a's;
- `--heldout` still refuses.

Reply with counts only:
- each set's rows, blind rows and `found_by` counts;
- control rows across the held-out set, pre-filled and blind;
- the 4 replacement draws;
- the scrub changes;
- the skims' word counts;
- the test counts.

Then stop.

Limits: as in handoffs/C2-6-label-sets.md.
