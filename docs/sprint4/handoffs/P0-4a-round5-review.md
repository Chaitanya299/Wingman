Task: P0-4 part 1 re-review (round 5): eval set, checks and replay harness
Phase: 0, baseline
Goal: Check that your round-4 findings are fixed as the developer and the lead decided, that nothing earlier came undone, and give a verdict. On a pass, the lead runs the developer's approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh).
Read first: handoffs/P0-4a-round5.md (your findings word for word, the developer's decision and the lead's decisions).
Code: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, evals/copy-hidden.sh, evals/extract.ts. Git-ignored data you may read but must not quote: evals/prompts.jsonl, evals/set/, evals/cases/.
You own: nothing. Read-only: change no files.

Developer decision (5 December 2026): "Project settings only": eval runs load only each repo's tracked project settings; no user settings (rtk hook, user allow rules, plugins), no local settings.

What changed, per the eval agent:
- `--setting-sources project` on every run (help line: "Comma-separated list of setting sources to load (user, project, local)."; `project` alone accepted). Now in verified-flags.md row 15. Rounds 3 and 4 measures kept.
- Denies: `Bash(./scripts/proactive.py*)`, `Bash(./scripts/look.sh*)`, `Bash(./scripts/project-status.sh*)` (found by the sweep), `Bash(node .claude/*)` (portfolio's project settings carry it; reverses round 4's acceptance of the user rule), `mcp__voicemode__*`, `mcp__brain__*`; each Bash rule also with `rtk `.
- Sweep of every row's tracked .claude/settings.json at its commit: 46 rows have none; portfolio (7 rows, one file) and Jarvis (12 rows) swept, counts and shapes in the agent's reply; no project allow rule reopens reads outside the worktree except Jarvis's `permissions.additionalDirectories` (14 absolute directories, 6 of them other eval repos' main checkouts).
- Jarvis's additionalDirectories: denied per row at run time from the row's tracked settings, `Read(//<dir>/**)` and `Edit(//<dir>/**)` for each entry outside the worktree (28 rules on each Jarvis row, none elsewhere); no directory name in a tracked file. The lead accepted this and the `node .claude/*` deny.
- Descendant walk: `ps -A -o pid=,ppid=,pgid=` every 250 ms while claude runs and before every SIGTERM and SIGKILL; every descendant's group is recorded (never 0, 1 or the harness's own) and signalled; empty groups dropped at each walk. `ponytail:` limit: a detached process born and orphaned between two samples can escape. Fake knob `FAKE_CLAUDE_DETACHED`; fake children exit on their own after 60 s.
- The timeout's SIGKILL timer cleared in the `finally` (`killAfterMs` option for the test).
- Snapshot: `bun run evals/replay.ts --snapshot` prints HEAD, worktree count, `for-each-ref` and `stash list` (count and hash) and `status --porcelain` (hash) with `--no-optional-locks`; the method is the log's first line.
- Wall time stops when claude exits.
- Not verified with a real run: that the additionalDirectories deny rules block Bash path commands; whether project allow rules apply in a worktree (trust record).

Lead's rerun (5 December 2026): `bun test ./evals/*.test.ts` 22 pass; full suite 374 pass; tsc clean; check-baseline-r5.txt "65 checks: 65 fail at their commit, fail on wrong.txt and pass on the reference; 0 bad"; fake-r5 65 rows ok; fake-r5-calls.jsonl: all 65 calls carry `--setting-sources project`, `--strict-mcp-config` and `--no-session-persistence`; repos-before-r5 and repos-after-r5 identical after the header line; both worktree roots empty; no fake left running.

Done when: a verdict (pass or needs changes); each round-4 finding (1 to 7) fixed or still open, with evidence; then any new findings with file, line and evidence, most serious first. Check in particular:
1. With `--setting-sources project`, does anything from the user scope still load in a -p run (hooks from plugins, `~/.claude/CLAUDE.md` memory, managed settings, `~/.claude.json` state)? What still reaches the run, and does any of it widen permissions?
2. The descendant walk: can it signal a group that is not this run's (pid reuse, a group shared with the harness, a race between samples)?
3. The additionalDirectories denies: right syntax for absolute paths (`//`), and do they cover Bash reads as well as the Read and Edit tools? If not, what is left?
4. The sweep: anything it missed (hooks that run commands, env keys, statusLine, `apiKeyHelper`, `otelHeadersHelper` and similar settings that run a program)?
5. Nothing writes to a main checkout or ~/.claude; prompt text and settings values stay out of tracked files.
Do not run evals/replay.ts in any mode (`--snapshot` included) and make no worktree; read the lead's logs. You may rerun `rtk hook claude` with synthetic input and read the claude binary.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git status --porcelain -- evals .gitignore; git check-ignore -v evals/prompts.jsonl evals/cases/x evals/runs/x evals/set/x. Read-only git commands in the 8 repos are fine.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/, ~/jarvis, ~/.claude and every other main checkout unchanged. No git stash. Keep prompt text and any settings value out of your reply. Do not commit.
Reply: Verdict, then the round-4 findings one by one, then new findings with evidence, then the commands you ran.
