Task: P1-2 follow-up: two low findings from the round-4 re-review
Phase: 1, Stage B wrapper
Goal: Close two low findings the round-4 review left after its pass. P1-2 is committed (996dd5c); this is a small change on top.
You own: frameworks/, engine/rewriter.ts, engine/rewriter.test.ts. Touch nothing else.
Shared types: unchanged.

Lead decisions
- Finding 1: take the reviewer's fix. Plan/09 line 187 says pointers come from the local repository only, and the project's CLAUDE.md says to sanitise paths against directory traversal.
- Finding 2: take the reviewer's fix: at most five pointers (plan/07), and a length cap of 200 characters per pointer. A pointer over the cap is dropped with its own reason in `dropped`; pointers past the fifth are dropped too, so `dropped` shows what was cut. Fix the stale comment at frameworks/slots.ts:12.
- Finding 3 is recorded as residual risk for the context manager (the pointer index must emit only paths that exist in git); no rewriter change.
- Finding 4: non-ASCII paths stay dropped; it fails safe.

Reviewer's findings, word for word
1. Pointers outside the repo pass.
   - Evidence: `~/.ssh/id_rsa`, `/etc/passwd` and `../../../.aws/credentials` are all kept in `<pointers>` (`rewriter.ts:124`).
   - Plan: plan/09 line 187 says "Pointers come from the local repository only". The project's CLAUDE.md says to sanitise paths against directory traversal. Now that the shape check is the only pointer screen, a bad pointer from the index would steer Claude to read a key into the conversation.
   - Smallest fix: also drop a pointer that starts with `/` or `~`, or has a `..` segment: `/^[\/~]|(^|\/)\.\.(\/|$)/`.
2. No limit on pointer count or length.
   - Evidence:
     - 50 pointers are all kept, but plan/07 and the comment at `frameworks/slots.ts:12` say at most five.
     - A 20,000-character token is kept, making a 20,743-character brief. The under-100-words check counts it as one word, so it reported 78 words.
   - Stale comment: `slots.ts:12` still says pointers may be "one-line notes", which contradicts the developer's paths-only decision.
   - Smallest fix: `.slice(0, 5)` on the screened pointers, plus a length cap (for example 200 characters) in the `PATH` test.

Done when: ~/.ssh/id_rsa, /etc/passwd, ../../../.aws/credentials and src/../../x are dropped with a reason; ./run.sh and every N1 bare path still pass; six pointers give five kept and one dropped; a 201-character path is dropped; each with a test. bun test frameworks engine/rewriter passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
