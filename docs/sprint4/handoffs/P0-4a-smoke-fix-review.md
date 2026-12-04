Task: review the P0-4 smoke fix: the default `claude` command
Phase: 0, baseline
Goal: Check the eval agent's fix against handoffs/P0-4a-smoke-fix.md (what happened in the first smoke attempt, and the lead's decision), and give a verdict. On a pass, the lead reruns the approved smoke run.
Code: `git diff -- evals/replay.ts evals/replay.test.ts` on top of bad8ac5 (reviewed and committed).
You own: nothing. Read-only: change no files.

What changed, per the eval agent: new `claudeCommand(s)` in replay.ts, called by `main()`: a `--claude` word becomes absolute only when it contains a `/` and exists; a bare name such as `claude` or `bun` stays for PATH lookup. New test: `main()` with the default `--claude`, run from a temp folder holding a `claude/` folder, with PATH limited to a temp bin (git, sh, bash, ps and a stub `claude` that runs the fake): exit 0, meta.json records `['claude']`, the row ends ok, the stub ran once, no worktree left; cwd and PATH restored in a `finally`. The test fails against bad8ac5 (the command came out as the folder's path).

Lead's rerun (5 December 2026): `bun test ./evals/*.test.ts` 26 pass; tsc clean; no fake left running. The diff is +7 −2 in replay.ts.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence. Check in particular: can the new rule run a different program than intended (a relative command like `./claude`, a word with a `/` that does not exist, `--claude "bun evals/fake-claude.ts"` from another folder)? Can the test touch the real CLI, the real PATH or the process's cwd after it ends?
Run: ~/.bun/bin/bun test ./evals/*.test.ts; ~/.bun/bin/bunx tsc --noEmit -p .. Do not run evals/replay.ts in any mode and make no worktree.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
