Task: P0-4 part 1 fix: the default `claude` command resolves to the repo's claude/ folder
Phase: 0, baseline
Goal: The approved smoke run (5 December 2026, `--max-cost-usd 5 --runs 1 --ids dbe6a5ade9 -j 1`, real claude) never started claude. Fix the command parsing so the default `claude` runs the installed CLI, then the lead reruns the smoke run. P0-4 part 1 is committed (bad8ac5); this is a small change on top.
You own: evals/replay.ts, evals/replay.test.ts. Touch nothing else.

What happened (the lead's smoke log, evals/runs/smoke-p04/, git-ignored): the row ended with status `process`, cost 0, no session, error `EACCES: permission denied, posix_spawn '~/Downloads/Antigravity/PromptEnh/claude'`. Cause: `replay.ts:686` makes every word of `--claude` absolute when `existsSync(word)` is true. The default word is `claude`, and the replay runs from the repo root, where `claude/` (Wingman's runtime agents and skill) exists, so it became that folder's path. The tests never caught it because they always pass a command with a `/` in it. Nothing was spawned: repo snapshots before and after are identical, no worktree was left.

Lead decision
- Make a word absolute only when it is a path: it contains a `/` (as `evals/fake-claude.ts` does) and exists. A bare command name (`claude`, `bun`) is left for PATH lookup. Keep the comment above the line accurate.
- Add a test that runs `main()` (or the parsing helper, if you factor one out) from a folder holding a `claude/` directory with the default `--claude`, and checks the spawned command is the bare `claude`, without spawning the real CLI (stub the spawn or put a fake `claude` script on PATH).

Done when: the new test fails against bad8ac5 and passes now; ~/.bun/bin/bun test ./evals/*.test.ts passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors. Do not rerun the smoke run; the lead does.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"` (or a stub that is not the real CLI); start no real claude -p run. No git stash. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
