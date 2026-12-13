Task: P0-5 rerun without the code-word check
Phase: 0 (P0-5)
Owner: the P0-5 builder (evals/switch-tests.ts, evals/switch-tests.test.ts, evals/switch-tests.md)

**Developer's decision (13 December):** "Drop it, rerun rest".
- On the live run, Opus 5.5's safeguards refused the (c) code-word question as a request for its internal reasoning.
- (c) is dropped entirely. Do not redesign it, reword it or replace it with anything that asks a model about its reasoning.

**Change:**
- Remove (c):
  - the code words A1 asks for;
  - the recall turns and their verdicts (`carryVerdict`, `labelsNear`, `leaked` and the visible-text check);
  - the (c) table and legend;
  - `showThinkingSummaries`, if it served only (c).
- Every turn is a neutral prompt that asks for a one-word reply about the made-up logbook, with no question about reasoning, memory or earlier thinking.
- Keep (a), the uncached re-read on Opus, Sonnet and Haiku, and (b), the warm or cold return to Opus after the 360 s wait.
- Keep every guard:
  - the cap;
  - the model and fallback check;
  - one request per turn;
  - no tools (Glob and Grep stay denied);
  - `--strict-mcp-config`;
  - plan sign-in only;
  - the worktree under ~/jarvis-worktrees, removed in `finally`;
  - the `/usage` probes.
- Size the logbook from the measured 2.1 characters per token, so `--doc-tokens 100000` gives about 100K tokens, and update `--estimate`.
- Leave the num_turns rule as it is.

**Tests:** delete the tests of (c). Keep every guard's test, and add one that asserts no turn's prompt mentions reasoning or thinking.

**Done when:**
- `bun test evals/switch-tests.test.ts` and `bun run test` pass, and tsc is clean;
- removing any kept guard still fails a test;
- `--estimate` prints the new plan and cost.

Then stop for the review. The live rerun waits for the lead's go: it runs between baseline passes, with a $10 cap total; $1.37 is already spent.

**After the run:**
- Update evals/switch-tests.md: keep the first run's (a) Opus figures and the `/usage` finding, add the new (a) and (b) results, and say plainly that (c) was dropped and why. The safeguard refusal belongs there in one line, without quoting the refused turn.
- No absolute paths, no prompt text.

**While a baseline pass runs:** create, delete or rename no file in the repo, and commit nothing. Editing your three existing files is fine.
