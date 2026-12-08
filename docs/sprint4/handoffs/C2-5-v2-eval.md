Task: classifier v2 step 5: add the v2 arm to the classifier eval, then run it live on the dev set
Phase: 1, classifier v2 (ADR-0010)
Goal: v2's numbers next to pass-through, rules-only and v1 on the 65 confirmed labels. P1-7 waits for them.
The developer approved step 5's paid run on 8 December 2026 ("Yes, run step 5"; proposal §5 puts it at about $1–2 with tuning). This handoff is in two parts. Part B, the live run, starts only after the lead says so, once part A has passed review.

Read first:
- docs/sprint4/classifier-v2-proposal.md §4 and §5, step 5;
- evals/CONTRACT.md "Classifier (ADR-0010)";
- engine/pipeline.ts `prepare()` and `askClassifier()`, and engine/classifier/index.ts `decide()`, `modelInput()` and `combine()`;
- engine/router/index.ts R5 (the floor), and finding 4 of handoffs/C2-4-review.md.

You own:
- evals/classifier-eval.ts, evals/classifier-eval.test.ts and evals/CONTRACT.md;
- git-ignored output under evals/runs/.

Touch nothing else, and make no change to engine/ or frameworks/.

## Part A (free)

1. **The v2 arm.** It is a `LiveArm` run through `runLive()`, so it gets the scoring, latency, flip rate and stop rules the other arms have.
   - It must do what `prepare()` does for one turn, using engine/'s own functions: the gate, the facts, the one `askClassifier` call, then `combine` with the config in config/enhancer.toml.
   - Calling `prepare()` itself is preferred if it fits, with the eval's wrapped claude as `HaikuOptions.claude`. Then the arm is the pipeline and cannot drift from it.
   - Mapping to Pred:
     - a gate pass becomes "sent as typed" with its reason;
     - a failed call becomes "sent as typed", "unsure";
     - an "unknown" workflow becomes "sent as typed", "unknown";
     - a long prompt is still classified, for the model choice and the floor, as prepare does.
2. **The previous turn.** v2 sees the previous typed prompt and the tail of Claude's last reply. The gate also uses the last reply to tell an answer to Claude's question from a new task.
   - Read both from each row's source session transcript under ~/.claude/projects, locally, as the labels' `continues_previous` was decided (handoffs/C2-1-label-columns.md).
   - Cut them to the classifier's own caps: `PREVIOUS_CHARS` and `REPLY_TAIL_CHARS`, exported from engine/classifier.
   - Keep them only in a git-ignored file under evals/runs/, never in a tracked file and never in your reply.
   - A row whose transcript is missing goes with empty context, and the summary counts such rows.
   - Store the context file's text hashes as the frozen files do, so a later run uses the same context or refuses.
3. **The floor that was applied** (finding 4 of the step 4 review). Today the eval scores `risk_high`, the model's meaning flag. The router puts in place a floor only on change outputs, from the type, the domain and the keyword list. Add one metric, the floor that was applied:
   - route the arm's result as prepare does, on a first turn with Haiku requested;
   - count the floor as applied when Opus or above still comes out;
   - report its recall on the labelled high-risk rows and its false positives, next to the `risk_high` numbers.

   For v1 and rules-only, compute the same metric from their frozen predictions if the router can take them. Otherwise show "not comparable".
4. **Tests.**
   - In evals/classifier-eval.test.ts, cover the v2 arm with a fake claude that returns `structured_output`, as the engine's tests do. Cover a reading, a failed call, an "unknown" workflow, a gate pass and the floor metric.
   - No test makes a live call.
5. **CONTRACT.md.** Fix the stale lines:
   - "v2: added in step 4" becomes the v2 arm as built, including where its context comes from;
   - the risk bullet about "rules were unsure" is v1's wording. In v2, a failed call goes as typed and the keyword floor still applies;
   - add the floor-applied metric;
   - say that the held-out run waits for step 6.

   Keep every PROPOSED marker.

Part A is done when:
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass;
- no prompt text and no local path is in a tracked file;
- the free arms' summary is byte-identical to step 4a's.

Then stop and reply. Give the files changed and the test counts, plus how the arm reaches prepare (or why it can't), and where the context comes from.

## Part B (paid, after the lead's go)

- Run the v2 arm on all 65 rows with `--runs 3`: 195 calls, one at a time, on the developer's plan sign-in, through askClassifier's own isolation flags and nothing else.
- Keep `STOP_COST_USD = 1` and `STOP_FAILS = 5`. The live check cost $0.00049 a call, so this should be a few tenths of a dollar.
- Write the combined summary of all four arms to a git-ignored folder.

Reply with counts only, per arm:
- workflow right out of n, and sent as typed;
- cost-weighted confusion;
- fine type for the types with 5 or more rows;
- ask;
- `risk_high` and the floor applied;
- second job and relation;
- continues;
- gate passes;
- p50, p95 and the timeout rate;
- the flip rate;
- the total cost;
- the number of rows with no context.

Then the five worst v2 misses by weight, as ids with label and prediction, with no text.

No tuning in this task. A change to the system prompt or the rules is gate-classifier's, and the lead decides it with the developer from these numbers.

Limits:
- plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE;
- no worktree and no replay;
- leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged;
- no commit;
- never print or quote prompt text, transcript text or excerpts in tracked files or in your replies.
