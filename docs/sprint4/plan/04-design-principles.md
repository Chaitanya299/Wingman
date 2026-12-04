> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 4. Design principles

An expert prompt in Claude Code is the developer's own words plus a short brief that says where to look, what done means and what to leave alone. It is not a long template. Claude Code already has the repository, the tools and CLAUDE.md, so most of a classic framework's context slot is filled before the developer types.

### The nine rules

1. **Rewrite in the open.** `wingman` shows the rewritten prompt and the chosen model for every turn. Review mode waits for approval; automatic mode sends at once and prints one summary line.
2. **Keep the original inside the rewrite.** The developer's exact words travel in the message, in their own tag. Where the brief and the original disagree, the original wins.
3. **Do nothing when the prompt is already good.** A prompt that names a file and a check is sent as typed. So are slash commands, short replies such as "yes" or "continue", and anything with the bypass prefix.
4. **Ask, do not invent.** A missing fact becomes one to three questions that `wingman` asks before the turn starts, or a clearly labelled assumption. The enhancer never makes up file names, requirements or acceptance criteria.
5. **Pointers over payloads.** The brief names files, commands and patterns. It does not paste their contents. Claude reads what it needs.
6. **Every build or fix brief ends with a check.** A test command, a build, or a comparison Claude can run and show.
7. **Price every model switch.** The router may change the model between turns, but only when the expected gain is worth re-reading the conversation uncached. It prefers task boundaries.
8. **Fail open and fast.** If the enhancer errors or runs past its time budget, `wingman` sends the original prompt on the current model.
9. **Measure before defaulting on.** Each framework and route ships in shadow mode first and becomes default only after it beats the baseline on the evaluation set.

### What a brief looks like

This example is illustrative. The developer types `fix the login bug`. No symptom was given, so `wingman` asks one question first. It then sends this message in place of the typed text, on the model the router chose:

```xml
<request>
  <original>fix the login bug</original>
  <brief framework="RISEN">
    <goal>Find and fix the login failure the developer reports.</goal>
    <symptom>Users cannot log in again after a session timeout. (The developer's answer to one question.)</symptom>
    <pointers>Auth code lives in src/auth/. session.ts and tokenRefresh.ts changed in the last three commits.</pointers>
    <workflow>Reproduce with a failing test first, then fix the root cause.</workflow>
    <done_when>The new test and `npm test -- auth` pass. Show the output.</done_when>
    <out_of_scope>Refactors and dependency changes.</out_of_scope>
  </brief>
</request>
```

The brief is under 100 words. It applies four pieces of Anthropic's guidance at once: describe the symptom, point to sources, give a runnable check, and state what is out of scope.

### Why not a full framework template

A complete CO-STAR or CRISPE block on every prompt would cost tokens on every later turn, because everything added to a conversation is re-sent with each request. It would also add instructions the developer never gave, which current models follow literally. The brief therefore fills only the slots that are missing and relevant.
