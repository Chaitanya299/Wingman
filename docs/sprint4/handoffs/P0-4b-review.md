Task: short review before the baseline. Two changes: (1) prompts_hash ignores labels, (2) decision-log fields for the Phase 1 gate's Part A
Phase: 0 and 1
Goal: the full baseline (3 paid passes, hours each) starts on this harness. Confirm it is right before it starts. You are read-only.

Read handoffs/P0-4b-baseline-prep.md (part 2) and evals/CONTRACT.md ("What is compared", "Part A: budgets", "Run procedure", "Stop conditions").

1. **evals/replay.ts and replay.test.ts (eval).**
   - `UNHASHED_FIELDS = ['task_type', 'v2', 'note']`; `promptsHash(path)` hashes each row in file order with those fields removed; meta.json's `prompts_hash` uses it.
   - The new test is "prompts_hash ignores labels: …", and one assert was added to the version test.
   Check:
   - no field that changes what a run does is unhashed: read every place replay.ts reads a row;
   - the hash is still stable across passes;
   - `--summarize` and P1-7's cross-arm check still compare what they should;
   - the tests fail when the change is reverted.
2. **engine/pipeline.ts, engine/types.ts and engine/ui/session.ts (lead).** The decision log gains:
   - `rules_ms`: the gate and rules alone, timed around `decide()`, and carried through an Ask like `call`, via `PrepareOptions.rules_ms` in session.ts's 3 re-prepare calls;
   - `sent_chars`: `p.text.length`, logged even with `--no-text`.
   The test is "send: the log keeps the gate-and-rules time and the sent length, …" in engine/pipeline.test.ts. Check:
   - every path sets `rules_ms` correctly: raw gives null; a gate pass-through gives a number; asTyped, the Ask, the answered turn and a re-route each give the right value;
   - no prompt text can reach the log through the new fields;
   - the contract's other Part A needs are really met by `classifier_call` (time, outcome, cost).

Lead's rerun: 475 tests pass, tsc has 0 errors.

Also untracked: evals/switch-tests.ts and switch-tests.test.ts are another reviewer's scope. Leave them out.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix). Counts and ids only. No paid or live call. No edits.
