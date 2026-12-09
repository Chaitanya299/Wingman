Task: review "never hand a `progress` job to a subagent" (ADR-0012)
Phase: 1, classifier v2
Goal: confirm the router change for your finding 1 in handoffs/C2-6q-review.md. You are read-only.

Read docs/decisions/0012.md (now written; the developer chose "ok keep it to main") and handoffs/C2-6r-progress-main-session.md.

What changed: engine/router/ only.
- `ONE_OFF` is back to HEAD's set.
- `splitSide` gives `progress` no agent, so its second job stays in one brief.
- The test "progress routes like codebase_question" now compares `progress` with `codebase_question` under `words_only: true`. A counter makes sure delegation really happens for the codebase question. A check asserts `progress` is never delegated.
- README R10 and R11 each gain a sentence.

Lead's rerun: 466 tests pass, tsc has 0 errors.

Also new and tracked since your last review:
- docs/decisions/0012.md;
- ADR-0011's "Superseded by" line;
- the plan/06 sentence;
- progress.md lines.
Check these for privacy and for accuracy against the code.

Please check:
1. **Never delegated:** under R10 and R11, on every path, `progress` is never delegated, and nothing else about its route differs from `codebase_question`'s. A rerun of your equivalence script, with this one exception, is ideal.
2. **Guards and tests:** the two guards are each caught by a test when removed.
3. **ADR-0012 and the docs** match the code.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix). Counts and ids only. No paid or live call.
