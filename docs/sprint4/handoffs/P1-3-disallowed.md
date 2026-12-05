Task: P1-3 follow-up: the driver passes deny rules (`--disallowedTools`)
Phase: 1, Stage B wrapper
Goal: A turn request can carry deny rules, and the driver passes them to claude as `--disallowedTools`.
Why: wingman now pre-approves rtk's read-only commands on every turn (the developer, 5 December 2026, "Read-only rtk forms"; handoffs/P1-6-allowlist.md). The reviewer found that `rtk git diff|log|show … --output=<file>` writes a file at any path, and with log and show Claude chooses the text. The lead's fix is deny rules for those forms; a deny rule wins over an allow rule (code.claude.com/docs/en/permissions). The driver has no way to pass them yet.
Confirmed: `claude --help` (2.1.332) lists `--disallowedTools, --disallowed-tools <tools...>`, "Comma or space-separated list of tool names to deny", the same shape as `--allowedTools`.
You own: drivers/headless.ts, drivers/headless.test.ts, and the one field below in engine/types.ts. Change nothing else; the lead wires engine/pipeline.ts and bin/wingman.ts.

What to build
- `TurnRequest` (engine/types.ts:90 area): an optional `disallowed_tools?: string[]`, documented like `allowed_tools`. Missing means none.
- `refusal()`: when present, the same check as `allowed_tools` (an array of non-empty strings, none starting with "-"), with its own message.
- `claudeArgs()`: `--disallowedTools` followed by the rules, only when there are any. Both lists take every following argument, so keep them apart and keep the allow-list last as now; for example `… --disallowedTools a b --allowedTools c d`. One argv element per rule, as for the allow-list.
- Tests: the argv with deny rules only, with both lists (each rule one element, the order above), with an empty list (no flag); `refusal` refuses a non-array, a non-string, an empty string and a rule starting with "-". The existing tests keep passing.

Done when: the four points above, with `bun test drivers` and the full `bun run test` passing and `tsc` clean.
Run: ~/.bun/bin/bun test drivers; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: what you changed (file and line), the test results, and anything you were unsure about.
