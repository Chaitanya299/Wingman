Task: P1-1 and P1-2 re-review (round 2): gate, classifier, frameworks and rewriter
Phase: 1, Stage B wrapper
Goal: Check that each of your round-1 findings is fixed or answered, that the lead decisions are applied, and that the fixes broke nothing.
Read first: your round-1 findings (handoffs/P1-1-2-review.md was the task); docs/sprint4/handoffs/P1-2-round2.md (the lead decisions and the findings sent to P1-2, word for word); engine/types.ts (Modifier and MissingFact unions, added after round 1).
Code: engine/gate.ts, engine/gate.test.ts, engine/classifier/ (index.ts, rules.json, classifier.test.ts), frameworks/*.ts, engine/rewriter.ts, engine/rewriter.test.ts.
You own: nothing. Read-only: change no files.

What changed, per the builders:
- P1-1: emits only Modifier names; ask_one_question or interview only when missing is non-empty; adds "action" to missing when the one-action check fails; labels questions output_kind "answer"; adds done_check to debug, security and data_script; a single trigger word no longer decides (confidence capped at 0.65, so it goes to the Haiku fallback). 129 tests.
- P1-2: answers count as typed text in the guard (finding 1); interview is read (3); shared names, no fallback goal question (4, 5); answers kept word for word (10); the message's own tag names in inserted text and the prompt are written as &lt; (11); a 25-row end-to-end table runs decide() then classify() then rewrite() over the five examples and one prompt per task type (15). 64 tests.
- P1-2 fixed finding 2 differently from your suggested fix: each pointer and the scout summary is screened on its own, against only the developer's text plus the project's checks and example file, with checkOptions() from checks.js plus a short list of order verbs ("run", "remove", "push", "ignore"...). A hit sends the prompt as typed. Its reason: leaving pointers out of "known" would reject every real file reference. Check this closely: does it stop the injected orders from your round-1 evidence, and does it reject ordinary file pointers?

Lead answers to P1-2's new questions (do not report these as findings):
- Clear question-style prompts (concept, design, codebase, review) score 3 or 4 and get a light rewrite or go as typed, so the Teach, CRISPE and RTF answer formats rarely show. Intended: ADR-0008 found rewording a clear prompt scored worse; the Phase 1 gate (P1-7) decides.
- A planning prompt whose only missing fact is scope gets "What should this change leave alone?". Accepted.
- Known gaps, accepted for Phase 1: a plain-English order outside the verb list ("tidy the tests folder") passes the scout and pointer screen (marked ponytail); a prompt that quotes one of the message's own tag names shows &lt; in <original>. Report them only if you find a way they cause harm beyond that.

Done when: a verdict for each part (P1-1: pass or needs changes; P1-2: pass or needs changes). For each round-1 finding: fixed, answered, or still open, with evidence. Then any new findings from the fixes, each with file, line and evidence and marked P1-1 or P1-2.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad to probe classify() and rewrite() with your round-1 evidence.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: two verdicts, the round-1 finding list with a status each, new findings with evidence, then the commands you ran.
