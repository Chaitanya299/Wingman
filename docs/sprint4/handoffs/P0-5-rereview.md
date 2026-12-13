Task: fixes-only re-review of P0-5 round 2
Phase: 0 (P0-5)
Goal: confirm the six findings of handoffs/P0-5-review.md are fixed in evals/switch-tests.ts and evals/switch-tests.test.ts, as handoffs/P0-5-round2.md asks, before the live run. You are read-only.

**While the baseline runs:** create no file in this repo, delete none, and commit nothing. Its snapshot covers this repo. Scratch copies go in your scratchpad, outside the repo.

Check:
- each finding is fixed;
- each new guard fails a test when removed;
- nothing new is broken: isolation, the cap, worktree removal, and no prompt data;
- `--estimate` still runs.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix). No live or paid call. No edits.

---

## Round 3 check (after the developer's "One more fix round")

Check only the round 3 items in handoffs/P0-5-round2.md ("Round 3"): `wrong-label` dropped, the nearest labels recorded, the dashed home replaced and tested, the four mutations M21, M20b, M26 and M30 caught, and the num_turns stop on a session's first turn only. Confirm nothing from rounds 1 and 2 regressed. The same rules apply: read-only, no file created in the repo, no live or paid call.
