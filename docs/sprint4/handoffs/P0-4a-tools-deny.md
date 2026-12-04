Task: P0-4 part 1 follow-up: deny the tools that reach outside an eval run
Phase: 0, baseline
Goal: The smoke run (5 December 2026, evals/runs/smoke-p04b/, git-ignored) passed: plan sign-in, Opus only, no MCP, no plugin from the project, no new session folder or memory change, repos unchanged, $0.17. Its init event lists 26 tools, and some of them act outside the run: plan/10 requires eval runs to stay silent and contained. Deny those before the full baseline. P0-4 part 1 is committed (bad8ac5, 7ce6a3b); this is a small change on top.
You own: evals/replay.ts, evals/replay.test.ts. Touch nothing else.

Lead decision: add these tool names to the deny list (bare tool-name rules, as WebFetch and WebSearch already are):
- PushNotification, RemoteTrigger, CronCreate, CronDelete, ScheduleWakeup: notify the developer or schedule work outside the run.
- PublishPlugin, ShareOnboardingGuide, DesignSync, SendMessage: publish, upload or message outside the run.
- EnterWorktree, ExitWorktree: create or remove git worktrees in the shared .git.
- Workflow: fans out many agents (cost).
Keep the rest (Bash, Read, Edit, Write, NotebookEdit, Task, ToolSearch, Skill, TaskStop, Monitor, ListAgents, CronList, McpTaskCheck, ReportFindings): they are part of plain Claude Code and act inside the run.
Check each name against the smoke run's init event (`tools` in evals/runs/smoke-p04b/dbe6a5ade9-r1.stream.jsonl; names only, no other content) and against `claude --help` or the docs for the tool-name rule form. Note in replay.ts's header why they are denied.

Done when: a test checks every name is in the deny list; ~/.bun/bin/bun test ./evals/*.test.ts passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors; a fake replay of all 65 (evals/runs/fake-r7/) is ok with 0 worktrees left.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --help` is fine). No git stash. Keep prompt text out of tracked files and your reply. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
