Task: classifier v2 step 5b: measure the classifier call's real latency with a long limit
Phase: 1, classifier v2 (ADR-0010)
Goal: pick `HAIKU_TIMEOUT_MS` from data. Step 5's run hit the 4 s limit on 50 of 189 calls (26%), and Part A's budget is 5%. Answered calls ran p50 3,510 ms and slowest 3,943 ms, so the real tail is hidden by the cut-off.
The developer chose this on 8 December 2026 ("Measure, then set it"): one pass of 65 with a 15 s limit, about $0.02. After it, the lead sets the limit, and a final 3-run eval at that limit follows (about $0.05).

You own: evals/classifier-eval.ts and evals/classifier-eval.test.ts, plus git-ignored output under evals/runs/. Make no change to engine/.

1. **The flag (free).** `--timeout-ms N` on `--v2`, passed as runLive's `timeout_ms`, so it reaches prepare()'s classifier call.
   - The default stays `HAIKU_TIMEOUT_MS`.
   - Refuse anything that isn't a whole number from 1,000 to 30,000 (exit 2).
   - Print the limit in the summary.
   - Add a test with the fake claude.
2. **Run once, after the checks pass:** `~/.bun/bin/bun --no-env-file evals/classifier-eval.ts --v2 --runs 1 --timeout-ms 15000 --out evals/runs/classifier-v2-latency`. Use the same sign-in, stop rules and limits as handoffs/C2-5-v2-eval.md part B.
3. **Reply with counts only:**
   - Answered-call latency: n, p50, p90, p95, p99 and the slowest, in ms. Also any call that still hit 15 s, or failed.
   - For each limit from 4,000 to 10,000 ms in 500 ms steps:
     - how many of the calls would have timed out (calls slower than the limit, plus real timeouts and failures), and what share that is;
     - workflow right out of 65 if those rows were sent as typed;
     - how many high-risk rows would lose the floor.
   - The same metrics as part B for this run: workflow, sent as typed, risk_high and floor applied, and the cost.

Done when:
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass;
- the run has finished or stopped by its rule, and you have said why.

Limits:
- as in handoffs/C2-5-v2-eval.md;
- one run only, with no restart if it stops;
- no tuning and no commit;
- no prompt, transcript or reply text in tracked files or in your reply.
