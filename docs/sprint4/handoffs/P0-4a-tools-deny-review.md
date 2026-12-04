Task: review the P0-4 follow-up: deny the tools that reach outside an eval run
Phase: 0, baseline
Goal: Check the eval agent's change against handoffs/P0-4a-tools-deny.md (the lead's list of 12 tools to deny and 14 to keep, and why), and give a verdict.
Code: `git diff -- evals/replay.ts evals/replay.test.ts` on top of 7ce6a3b (+12 −1 and +6).
You own: nothing. Read-only: change no files.

What changed, per the eval agent: a new `OUTSIDE_TOOLS` list of the 12 names, grouped by reason, spread into `DISALLOWED_TOOLS` after WebFetch and WebSearch; the header says why (the smoke run's init event; plan/10's silent and contained runs). The names were checked against the smoke run's init `tools` (26 tools: the 12 to deny and the 14 to keep, nothing else). `claude --help` confirms plain tool names in `--disallowedTools`. The flags test checks each of the 12 is denied and none of the 14 kept tools is denied whole. The test fails with the 12 removed.

Lead's rerun (5 December 2026): `bun test ./evals/*.test.ts` 26 pass; tsc clean; fake-r7: 65 rows ok, all 65 calls deny all 12 names, 0 worktrees.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence. Check in particular: is any kept tool able to act outside the run in a way the deny list and -p do not already stop (Task subagents, Skill, Monitor, TaskStop, ListAgents, CronList)? Does a subagent inherit the deny list?
Run: ~/.bun/bin/bun test ./evals/*.test.ts; ~/.bun/bin/bunx tsc --noEmit -p .. Do not run evals/replay.ts in any mode and make no worktree.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
