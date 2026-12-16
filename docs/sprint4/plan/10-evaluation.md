> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 10. Evaluation and observability

The enhancer earns its place only if tasks succeed more often, with fewer corrections, at equal or lower cost. Anthropic's guidance points the same way. Its model guide calls a good evaluation set the most important step in choosing a model, and its cost guide says to adopt a model pairing only after it beats the single model on your own workload.

### What we measure

| Metric | How it is measured | Why it matters |
| --- | --- | --- |
| Verified task success | The task's check passes at the end of the run | The outcome the developer cares about |
| Correction turns per task | Follow-up prompts that fix or redirect, counted from transcripts | Fewer corrections is the enhancer's main promise |
| Cost per completed task | Total cost from headless JSON output, divided by tasks that passed | Catches savings that only come from failing more |
| Characters added per prompt | Decision log | The enhancer's own context cost |
| Enhancer latency, median and 95th percentile | Decision log | Delay felt on every prompt |
| Stage B start-up time, median and 95th percentile | Time from launching each headless run to the first event it sends back, logged per turn once Stage B is built. Also recorded with and without MCP servers connected. | The wait added to every prompt by restarting Claude Code. Estimated at 1 to 3 seconds, not yet measured. The number decides how soon Stage A, under Future: to be built, is worth building. |
| Pass-through and question rates | Decision log | Shows whether the gate is too eager or too timid |
| Cache hit ratio | Cache-read and cache-write tokens per model, from each turn's result | Shows what routing really costs in re-reads |
| Classifier accuracy | Classifier labels against hand labels on the evaluation set | Wrong labels cause wrong briefs and routes |

### The evaluation set

Collect 60 to 100 real prompts from the developer's own history, spread across the 20 task types. Claude Code gathers them itself: it reads the developer's past session transcripts, pulls out the typed prompts, and drops short replies like "yes" or "continue". It removes anything that looks like a key or token and picks a balanced mix across task types. The developer then skims the list and fixes any wrong labels. Each prompt is stored with a repository snapshot and a check that decides pass or fail. Real prompts matter because Wingman's value depends on how the developer actually writes.

The harness runs every prompt in three arms, each in its own git worktree: plain on the default model, rewritten, and rewritten with routing on. Each run uses headless mode with JSON output, so cost and result are captured automatically. Every configuration runs twice, because single runs of an agent vary (developer: two passes for the baseline on 14 December 2026, and for each replay arm on 15 December 2026; it was three). Baseline passes 1 and 2 agreed, with a success spread of 0.000 and a cost spread of about 4%. In P1-7, plain and rewritten each run twice; rewritten with routing runs after those two are compared.

### Where the evaluation runs on this machine

| Item | Where it is |
| --- | --- |
| Past transcripts | `~/.claude/projects/<folder path with every non-alphanumeric character turned into ->/*.jsonl` (cut to 200 characters plus a hash when longer), one folder per project; 52 project folders on 4 December 2026. Jarvis's are in `~/.claude/projects/-Users-me-jarvis/`. The docs call the entry format internal and unstable, so the harness reads cost from the `json` result of its own runs and treats transcript parsing as best effort, pinned to the 2.1.332 shape |
| Test project | Jarvis, at `~/jarvis`. It became a git repo on 4 December 2026, with one commit of its state that day. Its `.gitignore` keeps out the `.venv/`, the dashboard token, `config/*.env`, a named pipe, logs and tool state |
| Other repos | Only 12 of the developer's prompts can be replayed on Jarvis with a check that fails first, none of them bug fixes or features. At the developer's decision (4 December 2026) the set adds prompts from the developer's other repos, replayed at the commit before each prompt and checked with the later commits' tests. Their worktrees go under `~/wingman-worktrees/<repo>-<id>`; no main checkout is ever written to |
| Worktrees | `~/jarvis-worktrees/<id>`, made with `git -C ~/jarvis worktree add`. Never inside `~/jarvis` itself, and never a run in the main checkout |
| Jarvis checks | Its tests are self-check scripts: `python3 tests/test_<name>.py`. Some need the packages in `~/jarvis/.venv`, which a worktree does not have, because `.venv/` is git-ignored |
| Evaluation files | `evals/` in the project root. The prompt set and run output hold prompt text, so they are git-ignored (Section 9, Public repo) |

**Jarvis is a voice assistant, and that loads in every run.** Its `CLAUDE.md` tells Claude to act as Jarvis and talk through the VoiceMode `converse` tool. Its `.claude/settings.json` runs voice and progress-ticker hooks on tool calls and on Stop. Headless runs in a worktree load both, because Wingman never uses bare mode. In a worktree the progress-ticker hook fails on every tool call, because it starts `.venv/bin/python` and a worktree has no `.venv`; it runs in the background and cannot block a tool. The baseline must show that these runs stay silent and do the coding task, or the developer decides how to turn the voice parts off for evaluation runs. Nothing in `~/jarvis` changes without the developer's yes.

### What already exists for evaluation

The plugin's evaluation from sprints 2 and 3 is in this folder. Stage B reuses its method, not its cases (Section 9, What Stage B reuses).

| Existing piece | What it does | Reuse in `evals/` |
| --- | --- | --- |
| `prompt-enhancer/evals/fair.py` | Runs each case in a sandbox under several arms, three runs each; a fake developer answers questions; scores the final state with regex graders plus one judge call against a hidden intent; `paired()` reports each arm's mean difference with a 95% range; `--max-cost-usd` stops a run at a cap | The paired comparison, the budget cap, the judge against a hidden intent, the fake developer, and the leak check on what was sent |
| `tools/judge/judge.py` | No-key `claude -p` calls (`child_env()`, `claude()`, `claude_timed()`), the pairwise judge, the blind labelling flow, `wilson_lower()` | The no-key call, and pairwise judging if a replay needs it |
| `docs/sprint3/CONTRACT.md` | How a decision rule was written down before any paid run | The same habit: the Phase 1 gate's exact numbers are written in `evals/` before the replay runs |

Sprint 3's results bear directly on the Phase 1 gate. Rewording a prompt without asking anything scored worse than sending it as typed on the 20 original cases (`docs/sprint3/reports/evals.md`, and ADR-0008). Asking for a value only the developer knows scored better. The Phase 1 replay tests whether Wingman's framework rewrites do better than that rewording did.

### Rollout stages

| Stage | Behaviour | Moves on when |
| --- | --- | --- |
| Shadow | The rewrite and route are computed and logged; the prompt is sent as typed on the default model | Latency and size are inside budget; classifier accuracy is acceptable |
| Review | The developer sees each rewrite and route, then accepts, edits or rejects it | Enhanced runs beat plain runs on the evaluation set for that task type |
| Automatic, per task type | Automatic for task types that passed; the rest stay in review | Live correction turns do not rise |

### Observability

The decision log is the primary record. Claude Code can also export per-user token and cost metrics through OpenTelemetry, which gives a team view without extra tooling. For a qualitative check, the built-in `/insights` report summarises friction points across recent sessions.

### Tuning later

Once the evaluation set and logs exist, the classifier prompt and the framework templates can be tuned automatically. [DSPy](https://dspy.ai/) is built for this: its optimisers take a program, a metric and training examples, and search for better prompts. This is a later phase because it needs the labelled data the earlier phases produce.

### Core levers: tune again and again

Wingman's quality comes from ten levers, and none of them is ever finished. Each one has settings in `config/enhancer.toml` or a template file in `frameworks/`, a number in the decision log that shows when it's off, and a regular time to revisit it.

| Lever | What it controls | Settings to tune | Sign it's off | Revisit |
| --- | --- | --- | --- | --- |
| Gate | Which prompts get rewritten | The five clarity checks, the vague-word list, score cut-offs | Prompts sent as written still need correction turns, or clear prompts get rewritten anyway | Weekly at first, then monthly |
| Classifier | Which task type a prompt is | Trigger words and their points, the 0.7 confidence line, the tie margin | Classifier accuracy drops, or you change the task type on the review screen | Weekly at first, then monthly |
| Frameworks | How the brief is written | Slot wording, which slots each type fills, order of sections | Correction turns stay high for one framework, or you keep editing the same slot | Monthly |
| Modifiers | Extra pieces added for risk, size and vagueness | Risk keywords, size limits, when to ask a question | Plans added to tiny jobs, or risky changes that skipped a plan | Monthly |
| Router | Which model and effort each turn uses | Tier per task type, effort levels, the switch-cost limit | Opus doing routine work, or Sonnet failing and being upgraded often | Monthly, and on every model release |
| Split jobs | When a side job goes to a subagent | Which pairs split, what the subagent receives | Side-job output needs redoing, or splits that should have stayed together | Monthly |
| Context budget | How much Wingman adds to the conversation | Brief length cap, number of pointers, ledger size, scout summary size, compaction triggers | Characters added per prompt keep climbing, or quality drops late in long sessions | Monthly |
| Questions | When Wingman asks instead of guessing | Which missing slots trigger a question, the limit of one to three | You skip most questions, or answers that would have changed the work were never asked for | Monthly |
| Project rules | What every session loads up front | CLAUDE.md, skills, subagent files | `wingman doctor` warnings, CLAUDE.md over 200 lines | Monthly |
| Speed | The delay Wingman adds | Haiku timeout, graph lookup timeout, start-up time | Median or 95th percentile latency rises | After each phase |

**The tuning loop.**

1. Collect: the decision log records every rewrite, route and result. Your edits on the review screen are the most valuable signal, because each one shows what Wingman got wrong.
2. Find: a weekly report lists the lever with the worst number.
3. Change one lever at a time, so any gain or loss has a clear cause.
4. Test: replay the evaluation set and run the change in shadow mode.
5. Keep it only if verified success holds and correction turns or cost go down. Otherwise roll it back.

Why one lever at a time: these levers affect each other. A stricter gate sends more prompts to the classifier, and a new framework changes what the router sees. Changing two at once makes it impossible to tell which one helped.
