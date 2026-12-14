> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 11. Implementation roadmap

The build runs in five phases, and each phase ends at a gate that must pass before the next one starts. The order puts measurement first and the simplest useful version second, so every later feature can be judged against real numbers.

```mermaid
flowchart LR
    P0["Phase 0<br/>Baseline"] --> P1["Phase 1<br/>Stage B wrapper"]
    P1 --> P2["Phase 2<br/>Context manager"]
    P2 --> P3["Phase 3<br/>Cost-aware router"]
    P3 --> P4["Phase 4<br/>Tune and roll out"]
```

| Phase | What gets built | Gate to pass | Rough size |
| --- | --- | --- | --- |
| 0. Baseline | Evaluation set of real prompts with checks; replay harness; baseline numbers for success, corrections and cost | Two baseline passes agree (changed from three runs on 14 December 2026) | About 1 week |
| 1. Stage B wrapper | `wingman` loop over headless runs; gate, rule-based classifier, rewriter with eight frameworks; one fixed tier per task type; review and shadow modes; decision log with cost per turn | Inside latency and size budgets; rewritten beats plain on at least bug-fix and feature prompts | 1 to 2 weeks |
| 2. Context manager | `wingman doctor` lint; session ledger; compaction hooks; test-output trimming; fresh-session handover | Sessions that compact keep their changed-file list and check commands; always-loaded context shrinks on Jarvis | About 2 weeks |
| 3. Cost-aware router | Switch-cost model built from real cache data; boundary and stay-put rules; tier subagents; budget caps; effort tuning | Cost per completed task falls with no drop in verified success; predicted switch costs match measured ones | About 2 weeks |
| 4. Tune and roll out | Automatic template tuning; advisor experiment; packaging for the team; telemetry dashboards | Each change beats the previous version on the evaluation set | Ongoing |

The sizes are planning estimates for one or two engineers, not commitments. Phases 0 and 1 are the ones that prove the idea; if Phase 1 cannot beat the baseline, the later phases should be reconsidered before more is built.

### First week, concretely

- [x] Bun is installed: `bun --version` printed 1.3.10 on 4 December 2026 (`~/.bun/bin/bun`). Setup confirms it again in P0-1.
- [ ] Confirm Claude Code is up to date and signed in with the Team plan. On 4 December 2026 it was 2.1.332 and no `ANTHROPIC_API_KEY` was set in the shell; setup checks the sign-in and the latest version in P0-1.
- [x] Use Jarvis, at `~/jarvis`, as the test project. It became a git repo on 4 December 2026 so worktrees can be made from it.
- [ ] Confirm Jarvis's tests run from the command line: `python3 tests/test_<name>.py`, in a worktree.
- [ ] Have Claude Code pull 60 or more recent prompts from past session transcripts and label each with a task type. Skim the list and correct wrong labels.
- [ ] Write a pass or fail check for each prompt, or drop it from the set.
- [ ] Build the replay script on headless mode with JSON output and worktrees, reusing the method of `prompt-enhancer/evals/fair.py` (Section 10).
- [ ] Record baseline success, correction turns and cost per task.
- [ ] Write the wrapper skeleton: send every prompt through headless mode unchanged, and log the cost of each turn.

### Future: to be built

These ideas are agreed but not part of Phases 0 to 4. Each one waits until the evaluation shows it is needed.

| Idea | What it does | Why later | Start when |
| --- | --- | --- | --- |
| File tagging with [code-review-graph](https://github.com/tirth8205/code-review-graph) | When a prompt names a function or feature but no file, `wingman` asks the locally installed graph where it lives and what depends on it. It puts those exact files, and anything affected, into the rewrite as pointers. | Phases 1 and 2 already find files with pointers and a scout. The graph adds a dependency and can go stale. | The evaluation shows pointer misses, or scout runs take a large share of time or plan usage |
| Stage A: Agent SDK app | Replaces one headless run per turn with one long-lived Agent SDK session. Wingman streams each rewritten prompt in, switches the model between turns with setModel(), streams output, allows interrupts, and handles tool approvals and Claude's own questions live. | Stage B must be fully built and checked first. Stage A takes about 3 to 4 weeks and reuses the same engine, so nothing built for Stage B is lost. | All Stage B phases have passed their gates, and the measured start-up time or the lack of live approvals has become a real cost |

How file tagging would work:

1. The classifier finds a symbol, such as `login`, but no file, so the "named target" check fails.
2. `wingman` queries the graph from the command line, with a 1-second timeout. If the graph is missing or slow, `wingman` falls back to the scout.
3. One match: the file goes into the brief. Several matches: the review screen lists them and the developer picks one.
4. The graph's list of affected files sets `size` and `risk`. A change touching many callers counts as large.

What it gains: exact files with no model call, so it's faster and uses less of the plan than a scout. What it costs: one more tool to keep updated, and a wrong tag if names repeat. The pick-one step on the review screen covers that.
