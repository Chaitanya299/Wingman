Task: classifier v2 step 3: the full classifier eval, plus the classifier's launch targets written down
Phase: 1, classifier v2 (ADR-0010)
Goal: One local script that scores any classifier arm against every confirmed label, so v2 (step 4) is judged by numbers that are fixed before it is built. The developer chose "Go on to step 3" on 7 December 2026. Step 3 is free: no live model call.
Read first:
- docs/sprint4/classifier-v2-proposal.md, §3.2 (the output schema), §3.3 (the decision and the ask slots per workflow), §3.4 and §4 (measurement and launch targets);
- your own evals/classifier-eval.ts and its step 2 run (evals/runs/classifier-v1b/);
- evals/CONTRACT.md;
- engine/router/index.ts `floorOf` (v1's risk floor).
You own:
- evals/classifier-eval.ts and evals/classifier-eval.test.ts;
- a new "Classifier (ADR-0010)" section in evals/CONTRACT.md (touch no other section);
- git-ignored output under evals/runs/.
Touch nothing else: no change to engine/.

What to build

1. Arms. Score each arm on the v2 output shape: workflow, task_type, ask {slot} or null, risk_high, second_job {task_type, relation} or null, continues_previous, or "sent as typed".
   - **pass-through:** every prompt sent as typed. This is the floor any classifier must beat.
   - **rules-only:** `decide(text, {})` alone; needs_model counts as sent as typed.
   - **v1 (frozen):** compute it once from the rules plus the Haiku picks recorded in evals/runs/classifier-v1b/rows.jsonl, with `classify(text, { ...pick })`. Write it to a git-ignored file, evals/runs/classifier-v1-frozen.jsonl, and from then on read the v1 arm only from that file. That way v1 needs neither its code nor new calls after step 4 deletes the v1 scoring.
     - workflow: the C2-1 type map;
     - ask: whether `rewrite()` returns an Ask, with no slot (v1's slots are different);
     - risk_high: v1's `risk === "high"`, or a risky type or the security domain, as in `floorOf`;
     - second_job: `second_type`, with no relation;
     - continues_previous: not measured for v1 (it saw no context);
     - a timeout or no pick counts as sent as typed, as v1 does today.
   - **v2:** leave a clear place for it; step 4 adds it. Don't write a stub.
   - Live arms take a `--runs N` option (default 1). With N above 1, report the flip rate: how often a prompt's workflow, ask or risk answer changes between runs. Test this with a fake claude only.

2. Metrics, per arm, counts only. Show n with every percentage.
   - **Workflow:** right n/65. Sent as typed is shown separately and counts as wrong.
   - **Fine type:** right per type (n and %). Mark every type under 80% as "not usable for routing".
   - **Ask:** precision and recall of ask versus no ask, and slot right when both ask.
   - **Risk:** high-risk recall, n/10 from the labels, plus false positives.
   - **Second job:** detected or not (precision and recall), and relation right when both have one.
   - **Continues previous:** right n/N.
   - **Control and pass-through:** what the gate passes, by reason. No row in the 65 is a control message, so put a fixed list of made-up control messages in the test file (yes, continue, /model sonnet, thanks and the like, none from the set). Check that the gate passes all of them.
   - **Latency:** median, 90th and 95th percentile, and the timeout rate, for live arms only.
   - **Cost-weighted workflow confusion,** with these PROPOSED weights:
     - 3: a request that doesn't edit (question, decide_plan, review) read as one that does (change, diagnose), so Claude might edit when asked only to answer;
     - 2: an edit request read as a non-edit one, so the work isn't done;
     - 1: within edit (change and diagnose) or within non-edit (question, decide_plan and review), and write mixed with either;
     - 1: sent as typed, the safe fallback;
     - 0: right.
     Report the total, and the average per prompt.
   - **Too-long rows:** report the 5 rows that v1's gate passes as too long separately, with their labelled workflows. Whether v2 should classify long prompts is a question for the developer, so list it under Questions.

3. Launch targets in evals/CONTRACT.md, new section "Classifier (ADR-0010)", every number marked PROPOSED.
   - Put in the §4 table: control and pass-through, high-risk recall, ask decision, question usefulness, workflow, fine type, latency.
   - The targets apply to the locked held-out set, which step 6 builds. On the 65 dev set they are reported, not judged.
   - Write down the smallest count needed to judge each target, and say what the 65 can and cannot show. The 65 has 10 high-risk rows and 2 asks, so a single miss moves those rates by 10 to 50 points. PROPOSED minimums: 30 high-risk rows and 30 asks in the held-out set.
   - Add the cost weights above, and the rule from §4: any change to the system prompt, schema or rule table reruns the eval on the dev set. It ships only if it meets the targets and doesn't lose on the held-out set.

4. Run it once on the free arms (pass-through, rules-only and v1 frozen) on the 65 dev set. Output goes to a git-ignored folder; the summary holds counts only.

Done when:
- The script scores the three free arms on every metric above, and the frozen v1 file exists.
- Tests cover the metrics on synthetic rows, the flip rate with a fake claude, the control list through the gate, and the cost weights.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- No prompt text is in a tracked file. CONTRACT.md's other sections are unchanged.

Your reply gives:
- every metric for the three free arms, counts only;
- the CONTRACT.md section, in brief;
- what the 65 can and cannot show.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p, Haiku or replay run in this step, so the live arms are tested with a fake claude only. No worktree. No git stash. Do not commit. Never print or quote a prompt or an excerpt in your reply or in any tracked file.

Reply in the reply format: Status, Built, Files changed, Proof (counts only), Not done, Questions, Outside my area.
