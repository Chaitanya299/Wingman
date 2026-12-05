Task: P1-1 follow-up, round 3: a chain of three slash-joined verbs
Phase: 1, Stage B wrapper
Goal: Fix the reviewer's one open item from the round-2 re-review; nothing else changes.
Read first: handoffs/P1-1-two-actions-round2.md (your round 2).
You own: engine/classifier/ (code and tests). Do not touch engine/rewriter.test.ts or anything outside engine/classifier/.
Why a third round: round 2 failed its fixes-only re-review on this one item; per lead.md the developer was asked and chose (5 December 2026) "Third round".

The reviewer's finding, word for word

**Finding 1a (a verb joined to another by a slash): fixed for two-verb pairs, still open for three-verb chains.**
- **Still open:** three listed verbs in a slash chain stop counting. This is a regression from HEAD and does not follow the lead's rule: "stops counting only when the next segment is not itself an action verb from the same list".
  - "add/remove/rename the columns in table.ts": HEAD gave a light rewrite at clarity 3. Now it is a full rewrite at clarity 2 with `action` missing and the goal question.
  - "deploy/rollback/restore the payments service": clarity 2 → 1, `action` missing.
  - "build/test/deploy the app": same change as above.
  - `opensWithJob("add/remove/rename it")`: true → false.
  - The gate is not affected in my probe: `controlMessage("no, add/remove/rename it")` still returns null, so it is classified.
- Cause: `engine/classifier/index.ts:93`. The inner check after the second verb is `(?![\w']|${FILE_AFTER}|\/\w)`, so any second verb followed by `/` is read as a path. It is there to keep `build/test/x.ts` out.
- Eval set: no prompt has this pattern at a clause start. Job starts are identical between round 1 and now on all 65 prompts.
- Smallest fix: let the inner check accept a chain of slash-joined verbs:
  ```
  \/(?!(?:${VERBS})(?:\/(?:${VERBS}))*(?![\w']|${FILE_AFTER}|\/\w))
  ```
  I tested this in scratch only, on 13 cases, and all were right:
  - These count: add/remove/rename, deploy/rollback/restore, deploy/rollback, add/remove, "fix it".
  - These stay out: build/test/x.ts, fix/test-utils.ts, build/x.ts, test/fixtures, "deploy/ scripts", test-utils.ts, deploy/rollback.sh, test/build/run.py.
  - Time stays linear: a 200,000-link chain took about 0.1 s.

The lead's decision
- Apply the reviewer's smallest fix (or an equivalent you can show is right): a verb followed by `/` stops counting only when what follows is not a chain of listed verbs that ends like a verb (not a longer word, a file name or a path). Keep the comment at index.ts:89-91 accurate.
- The lead reran the evidence on 5 December 2026: "add/remove/rename the columns in table.ts" clarity 2 with `action` missing; "deploy/rollback/restore the payments service" and "build/test/deploy the app" clarity 1 with `action` missing; `opensWithJob("add/remove/rename it")` false; "deploy/rollback it" true; "build/test/x.ts is stale" false.

Tests: each prompt in the evidence above counts again (no `action` in `missing`; `opensWithJob` true for "add/remove/rename it"); every "stay out" case from the reviewer's 13 stays out (including build/test/x.ts, fix/test-utils.ts, deploy/rollback.sh, test/build/run.py); one timing test or assertion that a long slash chain classifies quickly; everything from rounds 1 and 2 still passes.

Done when: the above, with `bun test engine/classifier engine/gate`, the full `bun run test` and `tsc` clean, and the goalcount script's counts after (counts only, never a prompt).
Run: ~/.bun/bin/bun test engine/classifier engine/gate; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; ~/.bun/bin/bun <scratchpad>/live/goalcount.ts.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.
Reply: what you changed (file and line), the tests, the counts after, and anything you were unsure about.
