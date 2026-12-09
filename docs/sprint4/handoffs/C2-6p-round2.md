Task: fix the review's findings on the `progress` candidate list and skims (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: the candidate list proposes nothing for a blind row, the skims list `progress` as allowed, and CONTRACT.md counts 21 types. The review (handoffs/C2-6p-progress-review.md) said needs changes. The code change itself passed.

You own: evals/ (as before).

The review's findings 1–3, word for word:
> 1. **Medium: the candidate list proposes `progress` for 3 blind rows.**
>    - Where: evals/runs/heldout-build/progress.ts:11-12, the `HELD` list.
>    - The 3 blind ids: c-4bdb9c1207 (control set), 20b07f9cb2 (random), fe652ddd87 (random).
>    - Each block shows only **BLIND**, with no type, but the file is titled "Rows that may be `progress`". Being in the list is a type suggestion for those rows.
>    - The hidden proposals for these 3 in heldout-blind-proposals.jsonl are codebase_question, control and codebase_question. So in part B, the comparison with the proposals for these 3 would run against proposals that no longer match the builder's reading.
>    - Blind rows have no label to re-check, so listing them does nothing for the re-check ADR-0011 asks for.
>    - Smallest fix: remove the 3 blind ids from `HELD` and regenerate the list (8 held-out rows instead of 11). Keep a line saying `progress` is allowed on any blind row.
>    - If the list has already reached the developer, leave these 3 rows out of the blind proposal comparison.
> 2. **Low: the four skims don't list `progress` as an allowed task type.**
>    - Where: the "Allowed values" `task_type` line in evals/runs/heldout-skim-*.md, built at evals/runs/heldout-build/assemble.ts:88. I counted 0 skims with it.
>    - The developer fills all 28 blind rows from these skims. Only the candidate list's header mentions the new type.
>    - Fix: tell the developer in chat, or add `progress` to that template line and regenerate the headers only. assemble still allows it, because no row is confirmed yet.
> 3. **Low: evals/CONTRACT.md:48 still says "covering 13 of the 20 task types".** Fix: "13 of the 21".

Lead's decisions:
1. **Fix both ways.**
   - Remove the 3 blind ids from `HELD`, regenerate the list (3 dev and 8 held-out rows), and keep a line saying `progress` is allowed on any blind row.
   - The lead had already pointed the developer to the list, so assume they saw it. In part B, leave c-4bdb9c1207, 20b07f9cb2 and fe652ddd87 out of the blind proposal comparison, and say so in the part B report.
   - Record the 3 ids where part B will read them: a git-ignored note next to the proposals file, or a constant in the part B script. Don't touch the proposals file.
2. **Fix in the template.** Add `progress` to the `task_type` allowed-values line, after `planning`, and regenerate the four skims' headers only. The row blocks must be byte-identical. Report each skim's diff as a line count.
3. **Fix:** "13 of the 21".

Done when:
- `bun test evals/` passes;
- `bunx tsc --noEmit -p .` is clean;
- you report the diff in lines per file, the new candidate counts, and each skim's header diff.

Give counts and ids only, never prompt text. Change no label. No paid or live run.
