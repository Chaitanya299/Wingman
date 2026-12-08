Task: classifier v2 step 5c: the final 3-run eval at the new 6 s limit
Phase: 1, classifier v2 (ADR-0010)
Goal: confirm the new limit on the dev set. Step 5b's 15 s run answered all 63 calls: p50 3,742 ms, p95 4,636 ms, slowest 4,902 ms. The lead set `HAIKU_TIMEOUT_MS = 6000` in engine/pipeline.ts. 5 s lost no call in 5b, but only 98 ms separated it from the slowest call, and the median moved by about 230 ms between runs. 6 s keeps about 1 s of headroom. The limit only bounds the worst case.
The developer's "Measure, then set it" (8 December 2026) covers this run, at about $0.05.

You own: evals/classifier-eval.ts, evals/classifier-eval.test.ts and evals/CONTRACT.md. Make no change to engine/.

1. **Free changes first:**
   - classifier-eval.test.ts:526 expects "classifier call limit: 4000 ms" as the default. Build that string from `HAIKU_TIMEOUT_MS` instead, so the test follows the constant.
   - CONTRACT.md:97 says "the 4 s hard timeout" twice. Name the limit as `HAIKU_TIMEOUT_MS` (6 s since step 5b) and keep the PROPOSED marker. Leave every other PROPOSED marker as it is.
2. **Checks:** `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` must pass, and the free arms' summary must still be byte-identical to step 4a's.
3. **Run once,** at the default limit: `~/.bun/bin/bun --no-env-file evals/classifier-eval.ts --v2 --runs 3 --out evals/runs/classifier-v2-dev-6s`. Use the same sign-in, stop rules and limits as handoffs/C2-5-v2-eval.md part B, and don't restart it.
4. **Reply with counts only:**
   - the same per-arm table as your part B reply, with v2's run 1 at 6 s;
   - the timeout rate per run and over all 3, against the 5% budget;
   - latency of answered calls: n, p50, p95 and the slowest;
   - the flip rate, and the flips among rows answered in all 3 runs;
   - the floor's recall and false positives in each run;
   - the total cost;
   - the five worst v2 misses as ids with label and prediction.

Limits:
- as in handoffs/C2-5-v2-eval.md;
- no tuning, no commit;
- no prompt, transcript or reply text in tracked files or in your reply.
