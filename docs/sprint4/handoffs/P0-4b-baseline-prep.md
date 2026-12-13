Task: dev-set rerun for classifier v2, and a prompts_hash that ignores labels (before the baseline)
Phase: 0 and 1 (P0-4, ADR-0010, ADR-0011, ADR-0012)
Goal: two small pieces before the full baseline starts. Do them in this order and report each on its own.

You own: evals/.

## Part 1: dev-set rerun (paid, about $0.05, approved by the developer)
CLASSIFIER_VERSION changed to 3c83f226849b when `progress` was added under question (ADR-0011, ADR-0012, commit `fd8f31f`). ADR-0010 says every prompt change is proven on the dev set first.
- Rerun the live v2 arm on the 65 dev rows, 3 runs, at the 6 s Haiku limit. Use the same command and flags as step 5's final run (handoffs/C2-5-v2-eval.md and the step 5 follow-ups). Plan sign-in only.
- Report, with denominators:
  - workflow right of 65 (step 5: 53);
  - type right;
  - risk floor right of 10, and any false positives;
  - calls that timed out, of how many;
  - the cost.
- Compare each figure with step 5's, and name the rows whose workflow pick changed.
- No dev label is `progress`, so a `progress` pick counts as a miss. Report how many picks were `progress`, by row id.
- Update evals/CONTRACT.md:
  - "Seven types have no rows" (line 67) becomes the true count and list for 21 types (`progress` has no dev rows);
  - the type table, if it needs it.
  - Change nothing else in CONTRACT.md.

## Part 2: `prompts_hash` ignores labels
`prompts_hash` in evals/replay.ts hashes the whole evals/prompts.jsonl, labels included. The developer will still relabel rows later: 3 dev rows are on the `progress` candidate list. A label change would then break the cross-arm check between the baseline and P1-7, even though labels never change what a run does. The baseline has not run yet, so fix it now.
- Make `prompts_hash` cover only the fields that change what a run does. That means the prompt text, the repo, the commit, the setup, the check and anything else the run reads. It must not cover labelling fields, such as the `v2` object and the task-type label.
- Prefer naming the excluded label fields over naming the included ones. Then a new run field is hashed by default.
- Add a test:
  - changing a label leaves `prompts_hash` unchanged;
  - changing the prompt text or the check changes it.
- This changes `harness_hash`. That's fine: no real pass exists yet.

## Hard rules
- Do not start the baseline or any replay pass. The lead starts it after review.
- After part 2, do not edit evals/replay.ts, evals/copy-hidden.sh, evals/prompts.jsonl or evals/cases/ again. The baseline's hashes cover them, and an edit between passes stops the passes from combining.
- Never put prompt text in a tracked file or in your report: ids and counts only.
- Plan sign-in only. No API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE.
- Commit nothing.

Done when:
- `bun run test` passes and `bunx tsc --noEmit -p .` is clean;
- you report part 1's numbers;
- you report part 2's diff, in lines per file, and the new test's name.
