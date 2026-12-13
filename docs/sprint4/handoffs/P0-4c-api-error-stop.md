Task: P0-4c, stop the replay on an API connection error
Phase: 0 (P0-4)
Owner: eval agent (evals/)

**Why.** Baseline pass 1 (evals/runs/baseline-p1, 13 December) finished with 37 of 65 rows `run_error`.
- Between 16:56:37 and about 16:57:55 UTC, the result was `is_error: true`, `subtype: success`, with the answer "API Error: Unable to connect to API: SSL certificate has expired".
- One row failed after 108 turns, at $3.51. The next 36 each failed in about 2 s at $0, so a blip of about 80 seconds used up more than half the pass.
- The connection was healthy again afterwards.
- The pass is rerun in full in a new folder. baseline-p1 is kept as it is.

**Change (evals/replay.ts, next to the usage-limit stop):**
- A result that `is_error` with an answer starting with "API Error: Unable to connect to API" (and other connection failures of the same "API Error:" form) gets a new status, `api_error`.
- Treat it like `limit`:
  - add it to NOT_RUN, so it's left out of the numbers;
  - set the same stop, so no later row runs;
  - add a summary line;
  - exit 3 with a stderr line saying so.
- A usage limit is still reported as `limit`.
- Update the top comment and the exit-code comment.

**Test (replay.test.ts, using the fake claude):**
- `api_error` stops the run with exit 3, and the rows after it are not run.
- A plain `is_error` stays `run_error`.
- Removing the new branch fails the test.

Done when `bun run test` and tsc pass. This changes `harness_hash`, which is fine: no valid pass exists yet. Do not touch copy-hidden.sh, prompts.jsonl or cases/. Commit nothing.
