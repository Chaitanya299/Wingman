Task: P1-1 and P1-2 re-review (round 3): gate, classifier, frameworks and rewriter
Phase: 1, Stage B wrapper
Goal: Check that the round-2 re-review's findings (N1 to N4 and finding 14's bare `/`) are fixed, that the fixes broke nothing, and give a final verdict for each part.
Read first: handoffs/P1-1-round3.md and handoffs/P1-2-round3.md (your round-2 findings, word for word, with the lead decisions); handoffs/P1-1-2-rereview.md for context.
Code: engine/gate.ts, engine/gate.test.ts, engine/classifier/ (index.ts, rules.json, classifier.test.ts), frameworks/*.ts, engine/rewriter.ts, engine/rewriter.test.ts.
You own: nothing. Read-only: change no files.

What changed, per the builders:
- P1-1 (137 tests): a bare `/` is a control message; the yes/no-plus-task override applies only when Claude's last reply did not end with a question (endsWithQuestion from rewrite.js); type scoring drops only the done-check words from a later clause, and the done-check pattern now also matches "test suite must pass" and "the existing tests pass". The rename prompt ranks quick_edit, matching plan/06 example 2. One round-2 test flipped: "no, fix the login instead" right after Claude's question now stays a reply.
- P1-2 (67 tests): pointers and the scout summary are screened once, up front; a piece that fails is dropped on its own and listed in a new `dropped` field on the brief, and the brief and answers still go out. The ORDERS pattern no longer treats `:` as a boundary, needs whitespace after `.`, `!`, `?` and `;`, and ends the verb with `(?![\w./-])`. checkRewrite() now checks only what the rewriter wrote (prompt, slot and modifier text, answers); screened pointer and summary text is left out. N2: only the ponytail comment changed.

Lead decisions (do not report these as findings):
- N2 (developer, 5 December 2026): the verb list stays; mid-sentence listed verbs and orders outside the list pass in Phase 1.
- Pointers skip the one-way and link-host checks but keep the order, shell and injection checks; the scout summary keeps every check. Reason: plan/07 says pointers are paths and notes from Wingman's own index, and descriptive text like "billing/pay.ts computes what users pay" must pass. Report it only if you can show harm from a pointer that the order, shell and injection checks let through.
- Known, accepted: a listed verb used as a noun right after a sentence boundary drops that one piece ("Run order: auth, ..."); only that piece goes.

Done when: a final verdict for each part (P1-1: pass or needs changes; P1-2: pass or needs changes). For N1, N2, N3, N4 and finding 14: fixed or still open, with evidence from your probe scripts (rerun ptr.ts, ptr2.ts, ptr3.ts, yes.ts, r4.ts against the current code). Then any new findings from the round-3 fixes, each with file, line and evidence and marked P1-1 or P1-2. Check in particular that moving the scout summary and pointers out of checkRewrite() did not reopen round-1 finding 2: no injected order, shell command or early closing tag from your round-1 evidence reaches the brief.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: two verdicts, a status for each round-2 finding, new findings with evidence, then the commands you ran.
