Task: P0-4 part 1 re-review (round 3): eval set, checks and replay harness
Phase: 0, baseline
Goal: Check that your round-2 findings N1 to N6 and the left-overs from findings 1 and 9 are fixed as decided, that nothing earlier came undone, and give a verdict. On a pass, the lead runs the developer's approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh).
Read first: handoffs/P0-4a-round3.md (your findings word for word, the developer's and the lead's decisions).
Code: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, evals/copy-hidden.sh (new). Git-ignored data you may read but must not quote: evals/prompts.jsonl, evals/set/, evals/cases/.
You own: nothing. Read-only: change no files.

Developer decisions since the round-3 handoff (5 December 2026):
- Portfolio's project hook appends one line per hook event to $HOME/.claude-hook-debug.log (the developer's own existing file): "Accept it". Recorded in replay.ts's header; not a finding.
- User-scope MCP servers in the other 58 rows: "Deny in eval runs" for claude-flow only. Every run's --disallowedTools now carries `mcp__claude-flow__*`; the other user-scope servers stay.

What changed, per the eval agent:
- N1: --disallowedTools with 143 rules plus `mcp__claude-flow__*`: each listed command bare, with ` *`, and both with an `rtk ` prefix; `Bash(rtk proxy *)`, WebFetch, WebSearch. An rtk probe (80 synthetic commands, nothing executed; script in the scratchpad at rtkprobe/probe.ts): rtk returned allow only for curl, pip install and python3 -m pytest. rtk-rewritten forms of allowed test commands were added to those rows' allowed_tools. The replay.ts comment is fixed.
- N2: a row whose commit tracks .mcp.json gets --strict-mcp-config with no --mcp-config (exactly the 7 portfolio rows in the fake replay; recorded as `strict_mcp`). The portfolio helpers reach no network and start no claude.
- N3: a per-invocation stamp (pid and counter) in every worktree name; addWorktree refuses an existing path; removeWorktree removes only this invocation's own.
- N4: PYTHONDONTWRITEBYTECODE=1 on the claude run; jobcrawler-09aa46996c's setup is `cp -Rc "$REPO/.venv" .venv`.
- N5: Bash(git grep *), Bash(mkdir -p *) and Bash(git log *) dropped; tsc pinned to `npx tsc --noEmit -p tsconfig.build.json` and its rtk form; test runners kept (accepted).
- N6: hidden tests renamed `<name>.hidden`; evals/copy-hidden.sh copies them in and drops the suffix; checks call `sh "$COPY_HIDDEN"`.
- Finding 1 left-over: SIGINT, SIGTERM and SIGHUP send SIGTERM to live children, wait at most 2 s, SIGKILL the rest, remove worktrees, exit 130 (129 for SIGHUP); nothing new starts while stopping.
- Finding 9 left-over: --worktrees inside a git work tree (or whose nearest existing parent is) is refused, exit 2.
- Findings 4 and 5 left-overs: accepted residual risks, noted in the header.

Lead's rerun (5 December 2026): bun test ./evals/*.test.ts 17 pass; full suite 347 pass; tsc clean; evals/runs/check-baseline-r3.txt "65 checks: 65 fail at their commit, fail on wrong.txt and pass on the reference; 0 bad", exit 0; evals/runs/fake-r3/runs.jsonl 65 rows ok, strict_mcp on 7; ~/wingman-worktrees and ~/jarvis-worktrees empty; no hidden test visible to bun; ~/jarvis clean, main worktree only.

Done when: a verdict (pass or needs changes); N1 to N6 and the finding 1 and 9 left-overs each fixed or still open, with evidence; then any new findings with file, line and evidence. Check in particular:
1. The deny list: does every rule's syntax match the permissions docs (Bash prefix rules with ` *`, a bare form, MCP `mcp__<server>__*`)? Is anything on the developer's list or the lead's list missing? Can a listed command still run in a form the rules miss (env prefix, full path such as /usr/bin/curl, `command curl`, `sh -c "curl …"`, `python3 -c` with urllib)? Report what is left as residual risk; the developer accepted test runners running Claude's code.
2. Do the added rtk forms in allowed_tools widen anything beyond the original patterns?
3. Concurrency and cleanup: two invocations, Ctrl-C mid-add, a killed run's leftovers (now refused instead of removed: does a stale path block later runs, and is that reported clearly?).
4. N6: can a hidden test still be read by the claude run before the check copies it (is the case folder reachable from the worktree)?
5. Nothing writes to a main checkout or ~/.claude; prompt text stays out of tracked files.
Do not run evals/replay.ts in any mode and make no worktree; read the lead's logs. You may rerun `rtk hook claude` with synthetic input (it executes nothing).
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git status --porcelain -- evals .gitignore; git check-ignore -v evals/prompts.jsonl evals/cases/x evals/runs/x evals/set/x. Read-only git commands in the 8 repos are fine.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/, ~/jarvis, ~/.claude and every other main checkout unchanged. Keep prompt text out of your reply. Do not commit.
Reply: Verdict, then N1 to N6 and the two left-overs, then new findings with evidence, then the commands you ran.
