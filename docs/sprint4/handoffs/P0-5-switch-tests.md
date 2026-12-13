Task: P0-5, the three switch tests
Phase: 0 (plan/12 "Switch cost: measure it"; plan/08 "What a switch costs"; docs/sprint4/prompts/lead.md P0-5)
Goal: measure what a model switch really costs on the developer's plan, so the router's thresholds come from numbers. Results go in evals/switch-tests.md.

You own only these new files: evals/switch-tests.ts, evals/switch-tests.test.ts and evals/switch-tests.md. Another eval agent is working in evals/ at the same time. Never edit evals/replay.ts, evals/copy-hidden.sh, evals/prompts.jsonl or evals/cases/: the baseline's hashes cover them. You may import from them.

The three tests (lead.md):
- **(a) One uncached re-read.** How much of the plan's limit one uncached re-read uses, on Opus, Sonnet and Haiku (`claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`).
- **(b) Returning to a model.** Opus, then Sonnet, then Opus again within one hour: does the second Opus turn read from cache?
- **(c) Reasoning across a switch.** After each switch, ask a question that needs the earlier turn's thinking: does that reasoning carry over?

How:
- Build a made-up conversation, long enough that a re-read is clearly visible in the tokens. Make it up yourself: no prompt text from evals/, and nothing from the developer's transcripts.
- Use the headless driver's way of running claude: `--resume` across models, with JSON output.
- Read each turn's `usage.cache_read_input_tokens`, `cache_creation_input_tokens`, `input_tokens` and `modelUsage`, plus `total_cost_usd`.
- For "how much of the plan's limit", find out from the official docs whether `/usage` (or any other plan-usage figure) can be read in a headless run.
  - If it can, record it before and after each switch.
  - If it can't, say so plainly and use tokens and API-equivalent cost as the stand-in. The developer can then read `/usage` by hand, and you tell them exactly when.
- For (c), design the question so the answer is checkable: it depends on a fact only the earlier turn's reasoning established, never written in a message. Then a carried-over answer and a re-derived one can be told apart. Say how you tell them apart.
- Live runs happen in a fresh Jarvis worktree, `~/jarvis-worktrees/p05-switch`, made with `git -C ~/jarvis worktree add --detach`. Never run in ~/jarvis itself. Remove the worktree at the end and say that you did.
- Use the same isolation as replay.ts where it applies: project settings only, no MCP, the deny list, auto memory off.
  - Session persistence must stay on so `--resume` works. That saves the synthetic conversation under ~/.claude/projects. It's made-up text, so that's acceptable. Name the folder in your report.
- Plan sign-in only. No API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE.

Two stages:
1. **Build now.** Write the tests with a fake claude (evals/fake-claude.ts) so they run free. Then report:
   - how many live turns the run makes, on which models;
   - the expected API-equivalent cost;
   - how long it takes.
   Then stop and wait.
2. **Live run, only when the lead says go.** A baseline pass on the same plan would skew plan-usage readings, so the lead times it between passes.
   - Cap: $10 API-equivalent in all. Stop at the cap and report.
   - Write evals/switch-tests.md: the method, a table per test, what the numbers mean for the router's switch thresholds (plan/08), and what could not be measured.
   - No prompt text from evals/ in it. The synthetic conversation may be described.

Done when:
- stage 1: `bun run test` passes, and `bunx tsc --noEmit -p .` is clean;
- stage 2: evals/switch-tests.md is written, and the worktree is removed.

Commit nothing.
