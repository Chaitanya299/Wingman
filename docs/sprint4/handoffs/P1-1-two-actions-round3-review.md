Task: fixes-only re-review of P1-1 round 3 (three-verb slash chains)
Phase: 1, Stage B wrapper
Goal: A verdict on whether your one open item from the round-2 re-review is fixed, and nothing else broke.
Read first: handoffs/P1-1-two-actions-round3.md (the fix asked for, with your finding word for word).
You own: nothing. Read-only: change no files.

What changed (gate-classifier agent; `git diff -- engine/classifier`)
- `engine/classifier/index.ts:94`, `VERB_END`: your suggested inner check, `\/(?!(?:${VERBS})(?:\/(?:${VERBS}))*(?![\w']|${FILE_AFTER}|\/\w))`, used by `JOB_RE` and `OPENS_WITH_JOB`.
- `index.ts:88-91`: the comment names build/test/x.ts among paths kept out and add/remove/rename among chains that count, and says why backtracking cannot let a path in.
- `classifier.test.ts`: the three chain prompts count again; `opensWithJob` true for "add/remove/rename it"; your eight stay-out cases give false; a speed test (100,000-link chain both ways, `classify` on a 5,000-link chain, each under 1 s).

Lead's rerun (5 December 2026): full suite 424 pass, 0 fail; tsc clean; no fake-claude; goalcount unchanged (65 prompts, 23 ask, goal 14, with a second job 3, goal only question 14); "add/remove/rename the columns in table.ts" clarity 3 with no `action` missing; "deploy/rollback/restore …" and "build/test/deploy the app" clarity 2 with no `action`; "build/test/x.ts is stale" `opensWithJob` false.

Done when: a verdict with evidence. Check in particular:
- Do the evidence prompts from your finding now match HEAD before round 1?
- Does any path or file still count, or any verb chain still miss (four or more links, a chain ending in a file such as add/remove/x.ts, a trailing slash)?
- Is it still linear on crafted input?
- The agent notes the speed test adds about 0.7 s to `bun test engine/classifier engine/gate`; is that test worth keeping as written?
Run: ~/.bun/bin/bun test engine/classifier engine/gate; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; ~/.bun/bin/bun <scratchpad>/live/goalcount.ts (counts only); pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.
Reply: the verdict, the checks with evidence, any new finding with file and line, then the commands you ran.
