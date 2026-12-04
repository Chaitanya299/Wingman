Task: P1-1 round 3: gate and classifier, re-review fixes
Phase: 1, Stage B wrapper
Goal: Fix the re-review's findings for P1-1 without undoing round 2.
You own: engine/gate.ts, engine/gate.test.ts, engine/classifier/. Touch nothing else.
Inputs: the re-review (handoffs/P1-1-2-rereview.md was its task). Its verdict on your round-2 fixes: findings 6, 7, 8, 13 fixed; 9 answered; 14 mostly fixed. Probe scripts the reviewer used are in the session scratchpad (yes.ts, r4.ts); you may read them.
Shared types: unchanged (Modifier, MissingFact, ClassifierResult in engine/types.ts).

Reviewer's findings for P1-1, word for word
14 (still open, low). A bare `/` is still classified; `controlMessage("/")` returns null.

N3. P1-1 (medium). The gate now classifies a yes/ok reply that answers Claude's question.
- Cause: the `ACK_HEAD` override at `gate.ts:41` and `:56-59` sends to the classifier any reply that starts with yes/ok and continues with a task, even right after Claude asked a question.
- Evidence:
  - "Yes, build Phase 6" after "Should I build Phase 6 now, or commit what is done first?" is classified. The plugin's own test expects `'reply'` for this exact case (`prompt-enhancer/tests/rewrite.test.ts:109`).
  - The sprint 3 live failure, where rewriting it added an unrequested step, is recorded at `checks.js:318-319`.
  - "yes, add the tests too" after "Should I add tests for this as well?" is classified as feature / `full_rewrite`.
  - Plan/06 says short replies to Claude are sent as written.
- Smallest fix: apply the override only when Claude's last reply did not end with a question, using `endsWithQuestion` from `rewrite.js`.

N4. P1-1 (medium). Type ranking drops any later clause that holds a done-check, even when that clause holds the main action.
- Cause: at `index.ts:173-178`, a later clause containing a done-check is removed before ranking, so its action words never vote.
- Evidence:
  - "in api/users.ts, rename getUser to fetchUser so npm test passes, only that function" becomes `api_integration` (0.6).
  - "for the cart page, fix the TypeError at src/cart.ts:42 until npm test passes" becomes `ui_change` (0.6).
  - "in session.ts, refactor the token refresh so the existing tests pass" becomes `feature` (0.5).
  - All three now go to the model fallback with the wrong rules type.
- Smallest fix: remove only the matched done-check words from the clause, not the whole clause.

Done when: each finding is fixed, with a test built from the reviewer's evidence (the two yes-replies stay replies; the three N4 prompts rank refactor or bug_fix as their rules type; `/` alone is a control message). Round 1 and 2 tests still pass. bun test engine/gate engine/classifier passes. ~/.bun/bin/bun run test passes; if a classifier change alters a row of the rewriter's end-to-end table in engine/rewriter.test.ts, do not edit that file: say which row and why under Outside my area. ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
