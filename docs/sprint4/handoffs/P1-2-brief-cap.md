Task: P1-2 follow-up: the brief's 4,000-character cap
Phase: 1, Stage B wrapper
Goal: plan/05 "Time and size budgets" (line 112) says a brief is "usually under 1,200 characters; never over 4,000", because the brief stays in the conversation and is re-sent on every later turn (checklist 5.6, owned by P1-2). Nothing in engine/ or frameworks/ enforces the 4,000 today; the P1-5 reviewer found the gap. P1-2 is committed (996dd5c, a8df14b guard fixes); this is a small change on top.
You own: frameworks/, engine/rewriter.ts, engine/rewriter.test.ts. Touch nothing else.
Shared types: unchanged (`Rewrite`, `Added`).

Where the size comes from: the typed draft is at most 1,800 characters (the gate passes longer ones through as typed), pointers are at most five of 200 characters, so a brief goes over 4,000 mainly through a long scout summary or long answers.

Lead decisions
- Export `MAX_BRIEF_CHARS = 4000` from engine/rewriter.ts. The limit is on the final `text` of a `brief` result.
- When the brief is over the limit, drop pieces in this order, rebuilding after each, and stop as soon as it fits:
  1. the scout summary (`scout_summary`), or the `scout` line;
  2. pointers, from the last one back, one at a time.
  Each dropped piece goes into `dropped` with why `size: brief over 4,000 characters`, so the review screen shows it. A dropped piece leaves `added` too.
- The developer's own words are never cut: not the prompt, not an answer. If the brief is still over the limit after step 2, return `{ kind: "send" }` with the prompt as typed followed by each answer on its own line (`<slot>: <answer>`), no brief scaffolding, and the dropped pieces still listed where the result type allows (if `send` has no `dropped`, say so in your reply and leave it out; do not change the shared type). This alone may exceed 4,000; that is accepted.
- "Usually under 1,200" is a target to measure, not to enforce: no code for it.
- The guard's checks, tags and escaping stay exactly as they are.

Done when: tests show (1) a brief with a long scout summary comes back at or under 4,000 with the summary in `dropped` and the size reason; (2) when dropping the summary is not enough, pointers go from the last back until it fits, each in `dropped`; (3) long answers that keep it over after both steps give `send` with the prompt and every answer intact; (4) a brief under the limit is byte-for-byte unchanged (every earlier rewriter and framework test passes untouched). bun test frameworks engine/rewriter passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git (tests use made-up prompts). Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
