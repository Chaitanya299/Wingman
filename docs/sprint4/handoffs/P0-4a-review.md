Task: P0-4 part 1 review: eval extraction, checks and replay harness
Phase: 0, baseline
Goal: Check the eval agent's code before it is committed: evals/extract.ts, evals/replay.ts, evals/fake-claude.ts, evals/replay.test.ts.
Read first: docs/sprint4/prompts/eval.md (steps 1 to 4 and the constraints), docs/sprint4/handoffs/P0-4a.md, docs/sprint4/verified-flags.md rows 1, 2, 8 and 11, engine/types.ts. Look at evals/prompts.jsonl only to check checks and secrets; never copy its text into your reply.
You own: nothing. Read-only: change no files.
Inputs from earlier tasks: engine/types.ts (P0-3: shared types); evals/prompts.jsonl, evals/set/ (git-ignored prompt set from this task).
Shared types: ClaudeJsonResult, ModelUsage, TaskType.
Done when: a verdict (pass or needs changes) with numbered findings, each with file, line and evidence. Check in particular:
1. Safety: every claude run gets an environment with no ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, ANTHROPIC_PROFILE, EVAL_* or CLAUDE* except CLAUDE_CODE_OAUTH_TOKEN; never --bare; never a bypass permission mode; --max-cost-usd is required and enforced before any run; a usage-limit error stops the rest.
2. Runs happen only in worktrees under ~/jarvis-worktrees/, are always removed (also on error or Ctrl-C), and never touch ~/jarvis's main checkout.
3. Tests never start the real claude and never touch ~/jarvis.
4. The JSON parsing uses the verified field names (cost cumulative on resume; modelUsage camelCase) and does not break on missing optional fields.
5. Secrets: extract.ts scrubs before writing; no committed file holds prompt text.
6. Plain bugs: flaky-check handling, the cost reservation and settling, the stream-json parsing, start-up time measurement.
Allowed commands: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; ~/.bun/bin/bun run evals/replay.ts --check-baseline; ~/.bun/bin/bun run evals/replay.ts --claude "$HOME/.bun/bin/bun evals/fake-claude.ts" --runs 1 --max-cost-usd 20. Never run evals/replay.ts without --claude pointing at the fake.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no real claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git and out of your reply: the repo is public. Do not commit.
Reply: Verdict, then numbered findings with evidence, then the commands you ran.
