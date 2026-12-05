Task: P1-1 follow-up, round 2: two findings on VERB_END
Phase: 1, Stage B wrapper
Goal: Fix the reviewer's findings 1a and 1b as the lead decided; nothing else changes.
Read first: handoffs/P1-1-two-actions.md and handoffs/P1-leftovers-round2-review.md.
You own: engine/classifier/ (code and tests). Do not touch engine/rewriter.test.ts or anything outside engine/classifier/.

The reviewer's findings, word for word

**Finding 1a (low-medium): `VERB_END` stops counting a verb joined to another by a slash.**
- Where: `engine/classifier/index.ts:90`, `VERB_END = (?![\w']|[./]\w)`.
- Its `/\w` branch cannot tell `build/x` from `deploy/rollback`.
- Evidence, before → after:
  - "deploy/rollback the payments service": pointers question → goal question, with `action` now missing and clarity 2→1.
  - "fix/refactor the parser in src/parse.ts" and "add/remove the dark-mode toggle in Settings.tsx": light rewrite to a brief → full rewrite with the goal question, clarity 3→2.
  - The gate's yes/no check flips too: `opensWithJob` goes true → false for "deploy/rollback it" and "add/remove the toggle". So "no, add/remove the toggle" after a reply now passes through as a reply instead of being classified.
- None of the 65 eval prompts has a verb plus slash at a clause start (count 0).
- Smallest fix: drop the `/` from `[./]\w`, keeping `.\w` for extensions, and accept that `build/x` still counts. Or exclude `/` only when the next segment is not a listed verb.

**Finding 1b (low): a verb-named file with a hyphen still counts as an action clause.**
- Where: the same line.
- Evidence:
  - `opensWithJob("test-utils.ts is stale")` stays true.
  - "test-utils.ts is broken, fix it" and "deploy-prod.sh fails on npm ci, fix it" are still read as two clauses. They now go to a brief only because two clauses no longer miss `action`.
  - The second one still gets a wrong second type, `bug_fix`.
- None of the 65 eval prompts has one (count 0).
- Fix: also exclude `-[\w-]*\.\w` in `VERB_END`.

The lead's decisions
- 1a: the second option. A verb followed by `/` stops counting only when the next segment is not itself an action verb from the same list `JOB_RE` uses: `build/x`, `test/fixtures` and `deploy/` paths stay out; `deploy/rollback`, `fix/refactor`, `add/remove` count again, at the clause start and in `OPENS_WITH_JOB`.
- 1b: as the reviewer says, also exclude a hyphenated file name (`-[\w-]*\.\w`), in both places.

Tests: each prompt in the evidence above, both directions (the slash verbs count, the hyphenated files and the slash paths don't), `opensWithJob` for "deploy/rollback it", "add/remove the toggle", "test-utils.ts is stale"; everything from round 1 still passes.

Done when: the above, with `bun test engine/classifier engine/gate`, the full `bun run test` and `tsc` clean, and the goalcount script's counts after (counts only, never a prompt).
Run: ~/.bun/bin/bun test engine/classifier engine/gate; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; ~/.bun/bin/bun <scratchpad>/live/goalcount.ts.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.
Reply: what you changed (file and line), the tests, the counts after, and anything you were unsure about.
