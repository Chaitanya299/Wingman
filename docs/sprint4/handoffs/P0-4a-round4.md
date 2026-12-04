Task: P0-4 part 1, round 4: the round-3 re-review's findings
Phase: 0, baseline
Goal: Fix what the round-3 re-review (handoffs/P0-4a-round3-review.md) left, as the developer decided on 5 December 2026, so the approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh) can go after a round-4 re-review passes.
You own: evals/ (replay.ts, replay.test.ts, fake-claude.ts, extract.ts, copy-hidden.sh and the git-ignored data). Touch nothing else.
Read first: handoffs/P0-4a-round3.md (round 3's decisions; still in force).

Developer decisions (5 December 2026, third failed round)
- "Round 4, then smoke": apply the reviewer's fixes below; on a passing re-review the lead runs the smoke run.
- "No MCP in any eval run": `--strict-mcp-config` with no `--mcp-config` on all 65 rows, not only the rows whose commit tracks .mcp.json. This replaces round 3's "user-scope servers stay". Keep recording `strict_mcp` (now true on every row) and keep the `mcp__claude-flow__*` deny rule (harmless, and it covers a server that slips through).
- "Don't save them": `--no-session-persistence` on every eval run (verified-flags row 9). If any case needs a second turn with `--resume`, stop and tell the lead instead of adding the flag there.

Lead decisions on the reviewer's other findings
- N1 gap: drop the space in the claude-flow deny rules, giving `Bash(npx claude-flow*)`, `Bash(npx @claude-flow*)`, `Bash(rtk npx claude-flow*)` and `Bash(rtk npx @claude-flow*)`. Then check every other deny rule the same way: where the developer's own allow rules (in ~/.claude/settings.json and the 8 repos' project settings; read-only) use a no-space prefix for a command on the deny list, the deny rule must match at least everything that allow rule matches. List any rule you changed.
- Finding 3, cleanup: pass `--force --force` on both worktree remove calls; the "worktrees left" count names only this invocation's stamped paths, and lists stale ones from other or killed invocations separately (named, not removed); rows not started because of Ctrl-C get status `interrupted`, are written to runs.jsonl and summary.md as such, and stay out of the numbers.
- Finding 4: set `npm_config_offline=true` in the claude run's environment, so no npx or npm call fetches a package during a run. Confirm `--check-baseline` still passes 65 of 65 (the checks run outside the claude run, so they should not see it).
- Finding 5: set `PYTEST_ADDOPTS=-p no:cacheprovider` in the claude run's environment.
- Finding 6: start each claude run in its own process group (`detached: true`) and stop the group (SIGTERM, then SIGKILL after the 2 s wait), as drivers/headless.ts does (read it, do not import or change it).
- N6 note: drop `PWD`, `OLDPWD` and `INIT_CWD` from the claude run's environment, so the run cannot learn the case folder's path from them.
- Accepted, recorded in replay.ts's header, no code: rtk approves `python3 -m pytest` in every row (test runners were accepted); the developer's user rule `Bash(node .claude/*)` can run a JS file under the worktree's .claude/.

The reviewer's findings, word for word

**The gap (N1):** the deny rules `Bash(npx claude-flow *)` and `Bash(npx @claude-flow *)` need a space after the name.
- They do not match `npx claude-flow@alpha …` or `npx @claude-flow/cli@latest …`.
- The developer's allow rules `Bash(npx claude-flow*)` and `Bash(npx @claude-flow*)` have no space, so they do match those commands.
- rtk rewrites them to `rtk npx …` with no decision. If Claude Code checks permissions against the original command, the run fetches and runs claude-flow; if against the rewritten one, it is denied. I have not verified which.
- Fix: drop the space, giving `Bash(npx claude-flow*)`, `Bash(npx @claude-flow*)` and the same two with `rtk `.

**N6, can the run read hidden tests early?** The case folder is outside the worktree, and the run never gets `CASE`. By the docs as I recall them (not checked for 2.1.332), reading outside the working directory needs approval, which `-p` denies. Two routes remain:
- The stafflo row's `ls *` and `rtk ls *` can list file names (rtk rewrites `ls /…/evals/cases` to `rtk ls …`).
- Accepted test-runner code can read the folder.
- The path is discoverable: `childEnv` passes the harness's `PWD` and `OLDPWD` through. Smallest fix: drop `PWD`, `OLDPWD` and `INIT_CWD` from the claude run's environment.

1. **The user-level claude-flow MCP server still starts in 58 rows.**
   - `~/.claude.json` defines it as `npx -y @claude-flow/cli@latest mcp start`. Denying `mcp__claude-flow__*` blocks its tools, but the server process still starts at every run in the 58 rows without `--strict-mcp-config`. Each start fetches and runs an unpinned `@latest` package.
   - `voicemode` (`uvx --refresh …`) also re-fetches from PyPI at every start. Jarvis's project settings allow `mcp__voicemode__converse` and `mcp__voicemode__service`, which bears on plan/10's requirement that runs stay silent.
   - Whether "Deny in eval runs" meant blocking the tools or stopping the server is the developer's call. If it meant stopping it: use `--strict-mcp-config` with a generated `--mcp-config` (in a temporary, git-ignored file) listing every user-scope server except claude-flow.

2. **Real runs write session files, including prompt text, under `~/.claude` (N7).**
   - `claudeArgs` (`:49-63`) has no `--no-session-persistence` (verified-flags row 9), so every `-p` run saves a transcript under `~/.claude/projects/<worktree folder>/`.
   - Evidence: `~/.claude/projects/-Users-me-jarvis-worktrees-p1-3-smoke` exists from the P1-3 smoke run.
   - Adding the flag removes the transcript. Claude Code still updates `~/.claude.json` and its other local state; that part cannot be avoided without moving the config folder and losing the sign-in.

3. **Cleanup gaps.**
   - **Ctrl-C during `git worktree add`:** git locks a new worktree while it is being created. A killed add leaves that lock, and both remove calls use a single `--force` (`:135`, `:185`). git needs `--force` twice to remove a locked worktree, and `prune` skips locked entries, so a stale entry stays in the main repo's `.git/worktrees`. This is from git's documented behaviour; I did not reproduce it, and no test covers it. Fix: pass `--force --force`.
   - **"worktrees left by this run" is misleading:** the count at `:529-535` includes every worktree under the root, including other invocations' live ones and stale ones from killed runs. Leftovers from SIGKILLed runs are never cleaned or named. Fix: count only paths carrying this invocation's stamp, and list the stale ones separately.
   - **A stale path blocks a run only on pid reuse.** The row is then `setup_error` with the message "already exists and is not this run's", which is clear.
   - **After Ctrl-C, the remaining queue becomes `setup_error` rows.** They are written to `runs.jsonl` and `summary.md` before exit 130. They are left out of the numbers, but the record reads as setup errors rather than "interrupted".

4. **`Bash(rtk lint)` may do more than `npm run lint`.**
   - rtk rewrites `npm run lint` to `rtk lint`, which runs ESLint itself ("ESLint with grouped rule violations", from `rtk help lint`) rather than the package script.
   - 4 of the 5 portfolio rows that allow it have no `node_modules`. If rtk falls back to npx there (I could not confirm this from the binary), a non-TTY npx installs without asking.
   - The other added rtk forms (`rtk pytest *`, `rtk vitest`, `rtk vitest *`, `rtk tsc …`, `rtk bun run tests/*`, `rtk ls *`) map one-to-one onto the original patterns.
   - Smallest broad guard: set `npm_config_offline=true` on the claude run's environment. That is npm's documented offline switch; I have not tested it with npx.

5. **rtk-approved pytest can write into a main checkout.**
   - The probe shows `python3 -m pytest ~/jarvis/tests` returns `allow`. pytest's cache plugin then writes `.pytest_cache` in that checkout; bytecode is already off.
   - Fix: set `PYTEST_ADDOPTS=-p no:cacheprovider` on the claude run's environment.

6. **Children of claude can be orphaned.** If claude is SIGKILLed after the 2 s wait, its MCP servers (`npx`/`uvx`/`node` processes) may be left running. I have not verified this. Fix: start claude in its own process group and kill the group.

Also from the review: your round-3 logs predate the final replay.ts (changed at 01:32:05; logs written 01:27 to 01:28, and the fake run's meta.json shows 143 deny rules without `mcp__claude-flow__*`). Write new logs after these fixes.

Done when: tests cover the no-space deny rules, `--strict-mcp-config` and `--no-session-persistence` on every row, the three environment variables set and the three dropped, `--force --force`, stamp-only leftover counting, `interrupted` rows, and the process-group stop (a fake whose child ignores SIGTERM leaves nothing running). Then, with the fake only: `--check-baseline` 65 of 65 ok (log evals/runs/check-baseline-r4.txt), a fake replay of all 65 (evals/runs/fake-r4/), 0 worktrees left, and the before/after repo snapshots of the 8 repos unchanged. ~/.bun/bin/bun test ./evals/*.test.ts passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; start no real claude -p run. Worktrees only under ~/wingman-worktrees/ or ~/jarvis-worktrees/; never write to a main checkout, ~/jarvis or ~/.claude. Leave prompt-enhancer/, tools/judge/ and drivers/ unchanged. Keep prompt text out of tracked files and out of your reply. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
