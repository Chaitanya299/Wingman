Task: P1-6 follow-up review: the read-only allow-list
Phase: 1, Stage B wrapper
Goal: Check that wingman's new pre-approved allow-list does what the developer decided and no more, and give a verdict.
Background: the paid live check (5 December 2026, progress.md P1-6 row, finding L2) found read-only Bash calls denied under acceptEdits in 4 of 7 sessions. Root cause: Claude Code runs ls, cat, grep, find, diff and read-only git without asking in every mode (its built-in read-only set, code.claude.com/docs/en/permissions "Read-only commands"), but the developer's global CLAUDE.md has Claude prefix every command with `rtk`, and `rtk …` is not in that set. plan/09 already says wingman "sets a permission mode and a short allow-list up front"; it was never built.
Developer's decision (5 December 2026): "Read-only rtk forms". Pre-approve only rtk's versions of commands Claude Code already allows: ls, read, grep, diff, and git status/diff/log/show. Test runs (pytest, npm test) still go through the denial offer.
Code: `git diff -- bin/wingman.ts bin/wingman.test.ts`. Read them whole.
You own: nothing. Read-only: change no files.

What the lead changed
- `READ_ONLY_TOOLS` in bin/wingman.ts: for each of ls, read, grep, diff, git status, git diff, git log, git show, the rules `Bash(rtk <c>)` and `Bash(rtk <c> *)`. `ponytail:` `git diff` and `git log` take `--output=<file>`, which Claude Code's own read-only check catches and these rules don't.
- `sessionOptions(args, config)` (new, exported) builds the SessionOptions that `main()` used to build inline, now with `allowed_tools: READ_ONLY_TOOLS`. Both the loop and `run` get it; `/new` resets the allow list to it.
- Test in bin/wingman.test.ts: the options carry the list, and every rule matches `rtk (ls|read|grep|diff|git (status|diff|log|show))` with or without ` *`.

Lead's rerun (5 December 2026): `bun test bin` 6 pass; full suite 406 pass, 0 fail; tsc clean; `git diff --stat -- prompt-enhancer tools/judge drivers engine` empty.

Done when: a verdict (pass or needs changes) with evidence. Check in particular:
- Can any rule approve something that writes, deletes, pushes or runs code? Look at what each rtk subcommand does (`rtk --help`, `rtk <c> --help`; do not run anything that changes a file) and at Claude Code's documented matching: `*` matches any text including spaces, compound commands are split and every part must be allowed, wrappers are stripped (code.claude.com/docs/en/permissions, "Wildcard patterns", "Compound commands", "What a Bash rule doesn't match").
- Does each rule reach claude as one argument (the driver passes `--allowedTools` last with one argv element per rule)? Check with the fake claude's argv.
- Is anything else in bin/wingman.ts changed in behaviour?
Run: ~/.bun/bin/bun test bin engine/ui; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards. Scratch scripts and the fake claude are fine; keep HOME pointed at scratch for any bin/wingman.ts run.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, the checks one by one with evidence, new findings with file and line, then the commands you ran.
