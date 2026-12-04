Task: P0-4 part 1 re-review (round 4): eval set, checks and replay harness
Phase: 0, baseline
Goal: Check that your round-3 findings are fixed as the developer and the lead decided, that nothing earlier came undone, and give a verdict. On a pass, the lead runs the developer's approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh).
Read first: handoffs/P0-4a-round4.md (your findings word for word, the developer's three decisions and the lead's decision on each finding).
Code: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, evals/copy-hidden.sh, evals/extract.ts. Git-ignored data you may read but must not quote: evals/prompts.jsonl, evals/set/, evals/cases/.
You own: nothing. Read-only: change no files.

What changed, per the eval agent:
- No MCP in any run: `--strict-mcp-config` with no `--mcp-config` on every row (`strict_mcp` true on 65); `--no-mcp` and the .mcp.json check removed; `mcp__claude-flow__*` deny kept.
- `--no-session-persistence` on every row; no case uses `--resume`.
- Deny list: the four claude-flow rules without the space; added `Bash(ollama pull*)`, `Bash(tailscale*)` (each also with `rtk `) and the gstack browse binary (bare, ` *`, rtk), after checking the deny list against the developer's allow rules in ~/.claude/settings.json, ~/.claude/settings.local.json and each repo's .claude/settings*.json. Allow rules such as `python3 *`, `grep *` and `ln *` left as they are (no fetch, no reach outside the worktree, per the agent).
- `git worktree remove --force --force`; leftovers counted by this invocation's stamp, others listed as stale and not removed; rows not started after a signal are `interrupted`, written to runs.jsonl and summary.md, out of the numbers.
- Claude run environment: `npm_config_offline=true`, `PYTEST_ADDOPTS=-p no:cacheprovider`, `PYTHONDONTWRITEBYTECODE=1`; PWD, OLDPWD and INIT_CWD dropped.
- Each claude run in its own process group: SIGTERM to the group, SIGKILL after 2 s; also on timeout and at the normal end.
- Accepted risks recorded in replay.ts's header: rtk approves `python3 -m pytest` in every row; the user rule `Bash(node .claude/*)`.
- The fake has a `FAKE_CLAUDE_CHILD` knob (a child that ignores SIGTERM) and logs its pids and the three variables.
- Not done, per the agent: plan/10's start-up comparison with and without MCP no longer happens inside eval runs (no run connects MCP).

Lead's rerun (5 December 2026): `bun test ./evals/*.test.ts` 19 pass; full suite 365 pass; tsc clean; evals/runs/check-baseline-r4.txt "65 checks: 65 fail at their commit, fail on wrong.txt and pass on the reference; 0 bad"; evals/runs/fake-r4/runs.jsonl 65 rows ok, strict_mcp on 65; meta.json args hold `--no-session-persistence` and `Bash(npx claude-flow*)`, not the spaced form; ~/wingman-worktrees and ~/jarvis-worktrees empty; ~/jarvis main worktree only; the eval files still untracked, nothing else under evals/ in git status.

Done when: a verdict (pass or needs changes); each round-3 finding (the N1 gap, N6's environment note, new findings 1 to 6) fixed or still open, with evidence; then any new findings with file, line and evidence, most serious first. Check in particular:
1. With `--strict-mcp-config` and no `--mcp-config`, does any MCP server still start (plugin-provided servers, project .mcp.json, user scope)? Answer from the docs or the code path you can read; do not start claude.
2. The deny list against the developer's allow rules: is any allow rule still wider than its deny counterpart for a command that fetches, installs or reaches outside the worktree?
3. The process-group stop on every path (signal, timeout, normal end): can a claude child still outlive the run, and can the group kill reach anything that is not this run's?
4. Do the new environment variables change what any of the 65 checks or reference fixes do (they run outside the claude run: confirm)?
5. Nothing writes to a main checkout or ~/.claude; prompt text stays out of tracked files.
Do not run evals/replay.ts in any mode and make no worktree; read the lead's logs. You may rerun `rtk hook claude` with synthetic input (it executes nothing).
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git status --porcelain -- evals .gitignore; git check-ignore -v evals/prompts.jsonl evals/cases/x evals/runs/x evals/set/x. Read-only git commands in the 8 repos are fine.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/, ~/jarvis, ~/.claude and every other main checkout unchanged. Keep prompt text and any secret out of your reply (do not quote values from settings files). Do not commit.
Reply: Verdict, then the round-3 findings one by one, then new findings with evidence, then the commands you ran.
