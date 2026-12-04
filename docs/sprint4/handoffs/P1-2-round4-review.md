Task: P1-2 re-review (round 4): rewriter, pointers and scout summary
Phase: 1, Stage B wrapper
Goal: Check that R3-1 is closed as the developer decided, that N1 and round-1 finding 2 stay fixed, and give P1-2 a final verdict. P1-1 passed in round 3 and is committed.
Read first: handoffs/P1-2-round4.md (R3-1 word for word and the developer's decision).
Code: engine/rewriter.ts, engine/rewriter.test.ts, frameworks/frameworks.test.ts (three snapshot pointers changed to bare paths).
You own: nothing. Read-only: change no files.

What changed, per the builder:
- A pointer is accepted only as one token of path characters (letters, digits, _ . / @ + ~ ( ) [ ] -), optionally ending in :line or :line-line; anything else is dropped on its own with "guard: not a path". The order, one-way, link and extra shell checks for pointers are gone.
- The scout summary treats a colon followed by whitespace as a sentence break again and keeps every check; the verb match still ends with (?![\w./-]).
- checkRewrite() still runs only on what the rewriter wrote plus the answers.

Lead decisions (do not report these as findings):
- The developer's decision (5 December 2026): pointers are bare paths only. Notes, commit messages and URLs in pointers are dropped.
- N2 stays accepted for the scout summary; a listed verb used as a noun after a sentence break drops that one summary.

Done when: a final verdict for P1-2 (pass or needs changes). R3-1: fixed or still open, with evidence from rerunning f2r3.ts, tag3.ts, r3ptr.ts, ptr.ts, ptr2.ts and ptr3.ts. Check in particular: can anything that is not a path get through the pointer shape (path characters that still carry an order, a very long token, unicode look-alikes, a token that closes one of the brief's tags)? Does the summary's colon break reject ordinary summaries that mention a path with a line number? Then any new findings with file, line and evidence.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: the verdict, R3-1's status, new findings with evidence, then the commands you ran.
