Task: classifier v2 step 3, round 2: fix the review findings in the classifier eval
Phase: 1, classifier v2 (ADR-0010)
Goal: The round-1 review (handoffs/C2-3-review.md) said "needs changes". Fix every finding below, then a fixes-only re-review follows. Its findings are copied word for word, followed by the lead's decisions on the two points the reviewer left open.
You own: evals/classifier-eval.ts, evals/classifier-eval.test.ts, the "Classifier (ADR-0010)" section of evals/CONTRACT.md, and git-ignored output under evals/runs/. Touch nothing else: no change to engine/.

## The reviewer's findings, word for word

Verdict: needs changes.

The frozen v1 arm matches today's code, apart from one risk row covered in finding 6. A fresh `freezeV1()` today is identical to the frozen file on all 65 rows. Today's `prepare()`, replaying step 2's recorded picks through a local stand-in, agrees on sent as typed, ask, type and second job on all 65.

The live wrapper keeps the isolation flags and the 4 s limit, and leaves no stray process. The contract section is consistent with §4 and ADR-0010 apart from finding 8. Every new file and output is free of prompt text.

But the wrapper can bring an API key back into claude (finding 1). Two metrics score arms in ways that don't match how the code behaves (findings 2 and 3). A reused output folder or a stale frozen file is read without warning (findings 4 and 5).

### Findings (most serious first)

**1. Medium-high: the wrapper loads a `.env` file and passes its API key to claude.**
- Where: classifier-eval.ts:277 and :390. askHaiku filters the environment with `childEnv`, but it then starts `bun classifier-eval.ts --wrap`. Bun 1.3.10 loads `.env` from the working folder by default, and the wrapper passes `env: process.env` to claude.
- Failing scenario (scratch folder only): a folder whose `.env` sets `ANTHROPIC_API_KEY` and `CLAUDE_CODE_SIMPLE`.
  - Through the wrapper, the stand-in claude saw "key=set simple=set".
  - The same command without the wrapper saw "unset unset".
- The repo root has no `.env` today, so this is latent. It would break "plan sign-in only, no API key" the day one appears.
- Smallest fix: in `wrap()`, spawn with `env: childEnv(process.env)` (it is exported from replay.ts). Optionally also start the wrapper with `bun --no-env-file`; bun's help lists that flag.

**2. Medium: a high-risk row sent as typed always counts as a risk miss, but today's code still applies the risk floor.**
- Where: `asTyped` (:58-61) sets `risk_high: null`, which `score()` counts as a false negative (:167).
- This hits both the rules-only arm (`needs_model`) and v1 (`no_answer`). Today's `prepare()` sends an unsure prompt as typed, yet `unsure()` still routes the rules' result through `route()`, so a risky change is still lifted to Opus.
- Failing scenario: a labelled high-risk row whose Haiku call times out scores `{tp 0, fn 1}`, though production runs it on Opus.
- On the dev set this changes nothing yet: 3 rows had no pick, and none would be lifted.
- On the held-out set, step 2's timeout rate (7 of 65) would put about 3 of 30 high-risk rows in this case, against a 99% target. That punishes every live arm, v2 included.
- Smallest fix: give `asTyped('needs_model' | 'no_answer')` the rules' floor as `risk_high`, using the same rule `unsure()` applies. Keep `sent_as_typed` set.

**3. Medium-low: "not usable for routing" is judged on recall alone and ignores how many rows a type has.**
- Where: :202.
- An arm that answers "feature" for every prompt prints "feature 5/5 (100%)" with no flag (synthetic probe). Routing on predicted "feature" would still be wrong most of the time.
- A type with 1 row that is right (1/1) is also shown as usable. The contract says a type with fewer than 5 rows is "reported, not judged, and not used for routing".
- Smallest fix: per type, also report precision (right ÷ times predicted). Print "usable" only when n ≥ 5 and both precision and recall are 80% or more; otherwise print "not judged".

**4. Low-medium: reusing an `--out` folder reads the previous run's call log.**
- Where: :281 (`loggedCalls(o.log).find(...)`) and :362, where the log is appended to and never cleared.
- Failing scenario (made-up prompts, local stand-ins):
  - the first run into a folder logs cost 0.4 per call;
  - a second run into the same folder, where every call times out, reads "error/0.4" for each row instead of "timeout/null";
  - it then stops with "the recorded cost passed $1" after spending nothing.
- Smallest fix: in `run()`, refuse an `--out` that already holds `calls*.jsonl` or `rows*.jsonl`, or truncate each log at the start of its run.

**5. Low-medium: the frozen v1 file is not tied to the prompts it was made from.**
- Where: `readFrozenV1` (:114-116) and `score()` (:158, `preds.get(l.id) ?? asTyped('no_answer')`).
- An id that is missing from the frozen file is scored as sent as typed with no warning (probe: 1 of 2 rows counted as typed).
- A prompt whose text is edited later keeps its old prediction.
- `--freeze-v1` also fills in "no answer" for every row that is missing from a partial `--from` file.
- The refusal to overwrite works (:412).
- Smallest fix: store a per-row text hash in the frozen file. In `freeArms()` and `--freeze-v1`, refuse when the id sets or hashes differ.

**6. Low: v1's risk rule is not exactly `floorOf`.**
- Where: :75-85.
- `c.risk === 'high'` counts even when the output is not a change, but `floorOf` requires a change for all three conditions. The second job's floor (E38) is also left out.
- On the dev set, 1 row differs: frozen says high, today's floor does not, and the row is not labelled high-risk, so v1 gets one extra false positive. The second-job floor affects 0 rows.
- This follows the C2-3 handoff's wording. I am not sure which meaning was intended, since `risk: high` also drives v1's guardrail lines.
- Smallest fix: either copy `floorOf` exactly, with the second-type clause, or change the comment to say "risk high, or the floor".

**7. Low: the wrapper logs part of the reply.**
- Where: :396-399. On an error it writes up to 200 characters of the reply's `result` to `calls.jsonl`, and the test at test.ts:204 asserts that it does.
- That contradicts the file header (:11-12, "nothing of the prompt or the reply") and the review rule (ids, labels and predictions only). The file is local and git-ignored, and step 2's log holds no error text (0 of 58).
- Smallest fix: log `subtype` plus a coded reason (for example usage limit or sign-in, matched by pattern) instead of the text, and update the test.

**8. Low: the contract's statistics mix two methods, and one §4 step is missing.**
- "30 of 30 has a 95% lower bound of about 89%" matches a two-sided bound: Clopper-Pearson 88.4%, Wilson 88.6%.
- "About 300 rows … to show 99%" matches a one-sided bound: Clopper-Pearson 299. Done two-sided, it is about 370 (Clopper-Pearson 368, Wilson 381).
- §4's "The release then has a short shadow period" is missing from "The rule".
- Everything else matches §4 and ADR-0010, and every number is marked PROPOSED.
- Smallest fix: name one method (one-sided, with the bound at about 90.5% for 30 of 30, or two-sided with about 370 rows), and add the shadow line.

### Tests that claim more than the code guarantees
- **test.ts:114, "risk with the router floor":** `v1Pred`'s rule is a copy, and no test ties it to `route()`/`floorOf`. If the router's floor changes, nothing fails.
- **test.ts:174-192, the privacy checks:** the stand-ins never echo prompt text, so a leak through the error field can't fail them. test.ts:204 asserts that reply text is logged.
- **Untested:**
  - the refusal to overwrite the frozen file;
  - the "no frozen file" exit;
  - a reused `--out` (finding 4);
  - a frozen file missing ids (finding 5);
  - a high-risk row sent as typed (finding 2).
- **test.ts:185:** this assertion adapts to whichever branch the rules take, so it doesn't pin which path ran.

## The lead's decisions on the open points

- **Finding 6:** don't limit v1's risk to changes. v2's `risk_high` is a meaning flag set for every workflow (proposal §3.2), so v1 is scored the same way.
  - v1's risk_high is true when any of these holds: `risk === "high"`, a risky type (migration or security), the security domain, or a risky second type (E38).
  - Say exactly that in the comment.
  - Add a test that runs `route()` on a few synthetic change results and checks that the router lifts to Opus exactly when `v1Pred` says high risk. That way a change to the router's floor fails a test.
- **Finding 2:** for `needs_model` and `no_answer`, set risk_high from the rules' result by the same rule as finding 6, as `unsure()` does through `route()`. Keep `sent_as_typed`.
- **Finding 8:** use one-sided Clopper-Pearson throughout: 30 of 30 gives a 95% lower bound of about 90.5%, and showing 99% takes about 300 rows. Add the shadow-period line.
- **Finding 4:** refuse an `--out` that already holds `rows*.jsonl` or `calls*.jsonl`, rather than truncating them.
- **Finding 5:** store a hash of each row's text, and refuse on any id or hash difference. Re-freeze v1 after the change (the old file has no hashes). Delete only `evals/runs/classifier-v1-frozen.jsonl`, which you made, and check that the new file still matches step 2's recorded v1 on all 65 rows, except for finding 6's change.
- Close every untested case in the list above, and pin the path in test.ts:185.

Done when:
- Every finding is fixed, and every test gap above has a test that fails on the old code. Show this per finding.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- Rerun the three free arms. Report the numbers that changed and why.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p, Haiku or replay run. No worktree. No git stash. Do not commit. Never print or quote a prompt or an excerpt in your reply or in any tracked file.

Reply in the reply format: Status, Built, Files changed, Proof (per finding), Not done, Questions, Outside my area.
