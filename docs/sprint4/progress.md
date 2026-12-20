# Sprint 4 task board

One row per task. The lead updates only the row of the task it is working on. Details live in `handoffs/` and in git; the full record up to 14 December 2026 is in [`archive/progress-2026-12-14.md`](archive/progress-2026-12-14.md). Minor review findings go in [`known-issues.md`](known-issues.md).

**Next: P1-7.** Everything else waits until it is done (developer, 14 December 2026).

| Task | Status | Commit | Test result | Note |
| --- | --- | --- | --- | --- |
| P0-1 Project setup | done | `0585285` | bun run test 2 pass; tsc clean; plugin 419 pass | Entry point renamed to `bin/wingman.ts` (`f79cd24`); runtime agents and `/interview` (`fae8f74`) |
| P0-2 Verify flags, hooks, file formats | done | `fcc1896` | no code | `verified-flags.md`, 14 items, Claude Code 2.1.332 |
| P0-3 Fix the plan; `engine/types.ts` | done | `7be7c16` | bun run test 4 pass; tsc clean | Plan fixes listed in `plan.md` |
| P0-4 Eval set, replay harness, baseline | done | `bad8ac5` to `bacf050` | pass 1: 50/65, $49.02; pass 2: 50/65, $50.91 | Pass 3 skipped: passes 1 and 2 agree (success spread 0.000, cost spread about 4%); developer, 14 Dec |
| P0-5 Switch tests | done | `c9b7a52` | 16 switch tests pass; 485 in all | (c) dropped; live runs $4.00 of $10 |
| Phase 0 gate: two passes agree | passed | | success spread 0.000; cost-per-completed spread about 4% | `--summarize` run 15 Dec: success 0.769 both passes, cost spread 3.8% |
| P1-1 Gate and classifier | done | `1b48857`, `962d7f2` | 137 tests at round 3 | Frozen until P1-7 except serious bugs |
| C2 Classifier v2 (ADR-0010 to 0012) | done; held-out part B paused | `dbc6940`, `df5cdb8`, `d045c09`, `fd8f31f` | workflow right 54/65 on the dev set | Frozen until P1-7; held-out labels paused |
| P1-2 Frameworks and rewriter | done | `996dd5c` to `4d61321` | 75 rewriter tests | |
| P1-3 Headless driver | done | `e811899`, `377e447` | 14 contract tests; live smoke $0.21 | |
| P1-4 Router, Phase 1 part | done | `1b72e05` to `6ba85b8` | 62 tests | |
| P1-5 Pipeline with Haiku fallback | done | `c33b7b0` to `4ec2ce7` | 19 tests | |
| P1-6 Interface | done | `5bdf885` to `4f1afec`, `fab21fb` | live check $2.76, every mode works | |
| P1-7 Replay through Wingman vs baseline | in progress: build done and reviewed; smoke run done ($4.14, all ok); plain pass 1 done (48/65, $57.36, 2 h 40 min); plain pass 2 done on the rerun (49/65, $58.89) after the usage limit stopped its first try; rewritten pass 1 done on the rerun (42/65, $63.94; 6 of the 21 gate rows pass against 10 and 10) after its first try was cut off when its session ended; one row left a stray worktree in PR-Review-Tool-master; free analysis of why the briefs lost done (20 December): the test-asking done-when line is the main suspect, not proven, and the lead recommends keeping rewriting off; pass 2 waits for the developer | `a397d66` (part A), `016b848` (npm leak), `995fe85` (build), `2ab4748` (--policy); hashes after the 20 December history rewrite; tag `sprint4-p1-7-rewrite-tested` | 506 pass, tsc clean; review 1 serious (fixed, confirmed), 9 minor (known-issues) | Rewritten arm, fake developer with written answers, reply turn on stdin, compare.ts; noise bound ±0.173 on the 21 |
| Phase 1 gate | not started | | | Inside budgets; rewritten beats plain on bug-fix and feature |
| P2-1 Context manager | not started | | | |
| P2-2 Replay and compare | not started | | | |
| Phase 2 gate | not started | | | |
| P3-1 Router, Phase 3 part | not started | | | |
| P3-2 Replay and compare | not started | | | |
| Phase 3 gate | not started | | | |
| Phase 4 | not started by design | | | Lead reports and asks what to tune first |
