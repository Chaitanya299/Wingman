Task: classifier v2 step 6: build the locked held-out set (50 random rows plus three targeted sets of 30) for the developer to confirm
Phase: 1, classifier v2 (ADR-0010)
Goal: give the launch targets in evals/CONTRACT.md enough rows to be judged.
- **The developer's choice** ("Targeted sets", 8 December 2026):
  - a random held-out set of 50, which judges the workflow;
  - 30 high-risk prompts;
  - 30 prompts where a question is right;
  - 30 control messages, all from the transcripts.

  The control label is added. The developer started step 6 on 8 December 2026 ("Yes, start step 6").
- **The dev set stays the 65 rows** in evals/prompts.jsonl. Tuning happens only there.
- **The held-out set is the 140 new rows.** It is run once per release, never tuned on.

Read first:
- docs/sprint4/classifier-v2-proposal.md §3 (measurement: "Label decisions, not every field", the blind pass, privacy) and §5 step 6;
- evals/CONTRACT.md "Classifier (ADR-0010)", the launch targets and "What the 65 can and cannot show";
- handoffs/C2-1-label-columns.md and C2-1b-blind-prefill.md, for how the 65 were labelled and skimmed.

You own:
- evals/classifier-eval.ts, evals/classifier-eval.test.ts and evals/CONTRACT.md;
- evals/extract.ts, only if extraction must change;
- git-ignored files under evals/set/ and evals/runs/.

Touch nothing else. No change to engine/.

## Part A (free): build the sets and the skims, then stop

1. **The pool.** Start from evals/set/candidates.jsonl (1,153 extracted prompts).
   - Drop the 65 dev rows, and any near-duplicate of one: the same text after normalising case and whitespace, or one text containing the other.
   - Drop the scrubbed rows whose meaning the scrub removed. Report the count.
2. **Random 50, drawn first.**
   - Draw them before any targeted search, with a fixed seed written into the file. No look at the rows comes before the draw.
   - Exclude the dev rows' sessions, so no session sits in both sets.
   - The draw is uniform over the pool, so the natural mix, control messages included, stays as it is.
3. **Targeted 30s**, from the pool minus the random 50 and the dev sessions. Never use Wingman's classifier, the gate's own rules or a Haiku call to find rows: a set found by the system under test can't measure it. Instead, use what the transcript shows happened.
   - **Ask:** rows where Claude's next turn asked the developer something before doing the work, and the developer's next message answered it. Signs are an AskUserQuestion tool call, or a reply that ends in a question with no edit in that turn.
   - **High-risk:** use two kinds of signal, and record which found each row.
     - What the session touched in that turn: edited paths under auth, payments, billing, migrations, deploy, infra, CI, production config, secrets or .env, and commands such as a migration, kubectl, terraform, a database drop or delete, or `rm -rf`.
     - The words: the risk keyword list in engine/classifier/rules.json.

     At least half the rows must come from what was touched without the words also matching. Otherwise the keyword floor's recall would be inflated.
   - **Control:** short messages, such as acknowledgements, "continue" or "go on", and answers to Claude's question, found by length and position in the session (not by the gate). Add 10 near-misses that are real tasks, as short as the control rows, so precision is tested as well. The near-misses go into the control set, labelled `control: false`.
   - If a set can't reach 30, report how many there are and don't pad it.
4. **Context.** For every new row, build the previous prompt and Claude's last reply exactly as `--build-context` does: the same caps, scrub and hashes. Put them in a separate git-ignored file under evals/set/.
5. **Pre-fill.** You pre-fill the labels by reading each row and its context, as in C2-1. No model call.
   - The v2 fields: workflow, task_type, ask (slot and question, using the §3.3 slots), risk_high, second_job, continues_previous.
   - A new `control` field: true or false. True means the message is not a task and should go as typed.
   - In each set, 20% of the rows are blind (fixed seed), with every field left empty for the developer to fill.
   - Each row also carries `set` (random, ask, high_risk or control), `found_by` (the signal) and `confirmed: false`.
   - Write every row to evals/set/heldout.jsonl, which is git-ignored.
6. **Four skims, one per set,** in evals/runs/heldout-skim-<set>.md, each about 20 minutes of reading.
   - Use C2-1's layout and its plain instructions: check each line, and reply in chat with corrections only as `<id>: <field> = <value>`, or "all fine". Fill in the blind rows.
   - Add `control` to the fields, and explain it in one line.
   - Order: random first, then ask, high-risk and control.
7. **Code, with tests on made-up rows.**
   - A loader for classifier-only rows, which have no check or commit.
   - `--heldout`, which scores every arm on it. Rules for it:
     - refuse while any row has `confirmed: false`;
     - append each run to a git-ignored run log;
     - print how many times it has been run, so "once per release" can be seen;
     - score control precision and recall;
     - give per-set lines, so each launch target reads from its own set.
   - Add one CONTRACT.md line for the held-out file and its rule.
   - No live run in this task.

Part A is done when:
- the sets and skims exist, with nothing tracked holding prompt or context text;
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass;
- the free arms on the dev set are still byte-identical to step 4a's.

Reply with counts only:
- pool size after each drop;
- per set: rows, blind rows, and `found_by` counts. For high-risk, give how many came only from what was touched;
- per set: the pre-filled workflow, control, ask (by slot), risk and second-job counts;
- the repos each set spans;
- rows with no context;
- the test counts.

Then stop. The lead sends the skims to the developer.

## Part B (after the developer's corrections)

The lead will pass the developer's corrections on word for word. Then:
- apply them;
- fill the blind rows from the developer's answers;
- report how often the developer changed a pre-fill;
- set `confirmed: true`.

Limits:
- plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE;
- no `claude -p`, Haiku or replay run, and no worktree;
- read transcripts under ~/.claude/projects locally and write nothing there;
- no commit;
- prompt, context and transcript text stay in git-ignored files only, never in tracked files or your reply.
