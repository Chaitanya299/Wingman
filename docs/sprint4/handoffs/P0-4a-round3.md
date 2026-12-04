Task: P0-4 part 1 round 3: eval set, checks and replay harness
Phase: 0, baseline
Goal: Fix the round-2 re-review's findings without undoing round 2, so the developer's approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh) can go ahead.
You own: evals/ (code and the git-ignored data). Touch nothing else.
Inputs: the round-2 re-review (handoffs/P0-4a-rereview.md was its task). Its verdict: needs changes. Findings 1 and 2 fixed, 3 fixed as filed but open in a wider form, 4 to 13 fixed; six new findings, below word for word.
Shared types: unchanged.

Developer decisions (5 December 2026)
- N1: "Add a deny list". Keep the developer's hooks and setup as they are, and refuse network and install commands with --disallowedTools. The docs (permissions, "Precedence among rules, hooks, and mods") say: "PreToolUse hook decisions don't bypass permission rules ... a matching deny rule blocks the call ... even when the hook returned "allow"".
- N2: "No MCP for those rows". The 7 portfolio rows run with --strict-mcp-config and no --mcp-config.
- Round 3 approved; "Test runners running code Claude wrote is accepted" (N5's last point). On a pass, the lead runs the one approved smoke run.

Lead decisions
- N1:
  - Every claude run gets --disallowedTools with at least: Bash(curl *), Bash(wget *), Bash(pip install *), Bash(pip3 install *), Bash(python3 -m pip *), Bash(npm install *), Bash(npm i *), Bash(npm ci *), Bash(bun install *), Bash(bun add *), Bash(npx -y *), Bash(npx --yes *), Bash(brew *), Bash(git push *), Bash(git clone *), Bash(git fetch *), Bash(git pull *), Bash(rtk proxy *); each of those again with an `rtk ` prefix (the hook rewrites `curl x` to `rtk curl x`); plus WebFetch and WebSearch.
  - Probe `rtk hook claude` the way the reviewer did (synthetic PreToolUse input; it executes nothing): for every allowed_tools pattern's risky form (git grep -O<cmd>, git log --output=<file>, tsc --generateTrace <dir>, mkdir -p /outside, npx <missing package>), record whether rtk returns allow. For each one it allows, add a deny rule. Report the table.
  - Fix the comment at replay.ts:28-29: on this machine, the developer's rtk hook approves most Bash commands; the deny list, not the allow list, is what blocks network and install commands.
- N2: decide per row by whether the row's commit tracks a .mcp.json (`git cat-file -e <commit>:.mcp.json`). Today that is exactly the 7 portfolio rows (lead checked); this also covers a future row. Those rows' project hooks run local helpers from the worktree (.claude/helpers/hook-handler.cjs and auto-memory-hook.mjs, lead checked at all 7 commits). Read those helpers at the commits: does any reach the network, start a claude process, or write outside the worktree? Report it; change nothing for them unless one does, and then ask under Questions instead of guessing.
- N3: put a per-invocation stamp (the out-folder's stamp or the pid) in every worktree name, so two invocations never share a path. Keep removing a same-named path only when it is this invocation's own.
- N4: set PYTHONDONTWRITEBYTECODE=1 on the claude run too. In jobcrawler-09aa46996c's setup, replace the .venv symlink with an APFS clone (`cp -Rc "$REPO/.venv" .venv`). Check that the case's check still passes --check-baseline.
- N5: drop Bash(git grep *), Bash(mkdir -p *) and Bash(git log *); Claude's own Read, Grep and Glob tools cover searching. Pin tsc to the exact command(s) the checks need, without a trailing *. Keep the test runners (accepted).
- N6: store hidden tests under a name bun does not pick up (for example `<name>.test.ts.hidden`) and rename them on copy into the worktree. Keep the package.json test script and the tsconfig exclude (the lead made both; they stay).
- Left over from finding 1: Ctrl-C and SIGHUP: send SIGTERM to live children, wait at most 2 s, then SIGKILL whatever is left, remove the worktrees, then exit (130 for SIGINT, 129 for SIGHUP).
- Left over from finding 9: refuse a --worktrees folder that is inside any git work tree.
- Left over from findings 4 and 5 (a key after `/` kept as a path; the reference step runs in a worktree the earlier steps touched): accepted as residual risk; note them in the file header, no change.

Reviewer's new findings, word for word
N1. The developer's own settings widen every run's permissions.
- `~/.claude/settings.json` has a PreToolUse Bash hook, `rtk hook claude`, and `claude -p` loads user settings because the runs are not bare.
- I fed it sample hook input (`acceptEdits` mode). It printed a decision and executed nothing:
  - `curl https://example.com` → `"permissionDecision":"allow"`, rewritten to `rtk curl …`
  - `pip install requests` → `allow`
  - `python3 -m pytest -q` → `allow`
- So curl and pip install would run without approval whatever `--allowedTools` says. I did not start claude to confirm the effect.
- It also rewrites commands without a decision, so the per-repo patterns may stop matching: `npx vitest run x` → `rtk vitest x`, `npx tsc --noEmit` → `rtk tsc …`, `npm run lint` → `rtk lint`, `bun run tests/x.ts` → `rtk bun run …`. That would mean `permission_denials` and lower success; unverified.
- The user allow list also has `Bash(npx claude-flow*)`, `Bash(node .claude/*)` and `mcp__claude-flow__*`.
- The comment at `replay.ts:28-29` ("everything else asks, and -p denies") is not true on this machine.

N2. Portfolio rows start a third-party MCP server from the network.
- The 7 portfolio rows' commits track `.mcp.json`, which runs `npx -y @claude-flow/cli@latest mcp start`. They also track `.claude/settings.json` with claude-flow hooks, allow `mcp__claude-flow__:*`, and set `CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`.
- Per verified-flags row 13, `-p` starts these servers with no trust prompt. So each run fetches and runs an unpinned `@latest` package, which also skews start-up time. All claude-flow tools are pre-approved; I could not tell whether any of them start claude processes.

N3. Concurrent runs delete each other's worktrees.
- Worktree names no longer carry a per-run stamp (`replay.ts:132-134`, `:240`, `:343`), and `addWorktree` force-removes any existing path (`:137`).
- A second invocation on the same id therefore deletes a live run's worktree mid-run instead of failing.
- Fix: put the out-folder stamp or the pid in the name, or `git worktree lock` and refuse when the lock is held.

N4. Python can write into a main checkout's `.venv`.
- The `jobcrawler-09aa46996c` setup is `ln -s "$REPO/.venv" .venv`, and Jarvis's allowed `~/jarvis/.venv/bin/python` runs the main checkout's venv.
- The claude run's environment is `childEnv` only (`:255`); only checks get `PYTHONDONTWRITEBYTECODE` (`:150-151`). Python that Claude starts may write `__pycache__` into `$REPO/.venv`.
- Write or Edit through the symlink would also land in the main checkout, unless Claude Code resolves the link before its working-directory check; I have not verified which.
- Fix: set `PYTHONDONTWRITEBYTECODE=1` on the claude run, and clone the venv with `cp -Rc` instead of linking it.

N5. Some per-repo patterns can write anywhere or run any command, going by their text.
- `Bash(git grep *)` (armor): `git grep -O<cmd>` runs a command.
- `Bash(git log *)` (stafflo): `--output=<file>` writes any file.
- `Bash(mkdir -p *)` (armor): creates any directory.
- `Bash(npx tsc --noEmit *)`: `--generateTrace <dir>` writes anywhere, and npx in a non-TTY installs a missing package without asking.
- Every test-runner pattern runs code Claude can write first under `acceptEdits`: `python3 -m pytest *`, `npx vitest run *`, `bun run tests/*`, `npm test`, `npm run lint`, `python3 tests/test_*`.
- The claude check at `:89` only looks at the pattern's text. I don't know whether Claude Code adds its own flag checks for `git grep` or `git log`.
- Fix: drop `git grep *` and `mkdir -p *`, pin `git log` to fixed flags, and accept the test-runner risk explicitly.

N6. Edits outside `evals/`, and hidden tests are still picked up by plain `bun test`.
- `package.json:7` (the test script now ends `./evals/*.test.ts`) and `tsconfig.json` (`exclude: ["evals/cases"]`) were changed, both outside `evals/`. Both are needed: there are 8 hidden test files under `evals/cases/*/hidden/`.
- A bare `bun test`, or `bun test ./evals`, still runs them in place.
- Fix: give hidden tests a suffix bun does not match and rename them on copy, or add a `bunfig.toml` test root.

Left over from round-1 findings, word for word
- Finding 1: `cleanupNow` sends only SIGTERM before `process.exit(130)` (`:103`), so a child that ignores SIGTERM can outlive the harness. SIGHUP is not handled.
- Finding 4: a key preceded by `/`, for example inside a URL path, is still kept as a path.
- Finding 5: the reference step runs in a worktree the earlier steps already touched (hidden files copied in, temp state). The real replay checks a clean worktree once.
- Finding 9: `--worktrees` can point inside a repo.

Done when:
- A fake-claude test shows every run's arguments carry the deny list, and --strict-mcp-config appears on exactly the rows whose commit tracks a .mcp.json.
- Two fake replays started at the same time on the same id both finish, and neither removes the other's worktree.
- The claude run's environment has PYTHONDONTWRITEBYTECODE=1; jobcrawler-09aa46996c's setup no longer links into $REPO.
- `find evals/cases \( -name '*.test.*' -o -name '*_test.*' -o -name '*.spec.*' -o -name '*_spec.*' \) -not -name '*.hidden'` is empty, and hidden tests still run inside the worktree.
- A Ctrl-C test with a fake that ignores SIGTERM: exit 130, the fake dead, no worktree left. A --worktrees folder inside a git work tree is refused.
- The rtk probe table, and the portfolio helper report.
- ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors; --check-baseline gives 65/65 again and the fake replay leaves 0 worktrees (run each once, with --claude "$HOME/.bun/bin/bun evals/fake-claude.ts" for the replay; the lead reruns both afterwards).
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run: never run evals/replay.ts without the fake --claude. Worktrees only under ~/wingman-worktrees/ and ~/jarvis-worktrees/; never write to a main checkout of any of the 8 repos. Leave prompt-enhancer/, tools/judge/, ~/jarvis and ~/.claude unchanged. Keep prompt text out of git and out of your reply. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
