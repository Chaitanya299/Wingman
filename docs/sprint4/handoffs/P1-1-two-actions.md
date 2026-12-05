Task: P1-1 follow-up: two clear actions are not a missing action
Phase: 1, Stage B wrapper
Goal: A prompt with exactly two action clauses (for example "fix X and add a test", "make the edit and write a commit message") no longer has `action` in `missing`, so the rewriter does not ask the goal question ("What exactly do you want done?") before the brief. A prompt with no action clause (and not a question) or three or more still does.
Why (live check, 5 December 2026, progress.md P1-6 finding L3): the goal question fired on most change prompts even when the file and the fix were named. On the 65 eval prompts, rules only, 23 get a question before the rewrite; 19 of them (29% of all prompts) get the goal question, and it is the only question each time; 5 of the 19 had a second job found.
Cause: engine/classifier/index.ts, `const one_action = starts.length === 1 || question;` and `missing` adds `"action"` whenever `!one_action`. frameworks/slots.ts `goal()` opens on `when: ["action"]`, `required: true`.
The developer's decision (5 December 2026, "Ask only if unclear"): a prompt with two clear actions goes straight to a brief, as a main job plus a second job; the question stays for prompts with no clear action, or three or more. Note the trade-off they accepted: ADR-0008 found asking a question beat rewording without one; the Phase 1 replay (P1-7) will measure this.
You own: engine/classifier/ (code and tests). Change nothing outside it; if something outside must change, say so and stop.

What to build
- Two action clauses (`starts.length === 2`) count as a clear action for `missing` (no `"action"`). Keep `clarity_score` and `ambiguity` as they are (they still count one action as the clear case), unless you find that breaks a labelled case; then report it rather than widen the change.
- Tests: a two-clause prompt has no `action` in `missing` whether or not a `second_type` is found; a three-clause prompt and a no-verb, non-question prompt still have it. The existing tests keep passing; if a labelled case expects `action` for a two-clause prompt, list it in your reply with what you did.
- Counts, before and after, with the lead's script (rules only, prints counts, never prompt text): `~/.bun/bin/bun <scratchpad>/live/goalcount.ts`. It reads the git-ignored evals/prompts.jsonl; do not print or quote any prompt.

Done when: the above, with `bun test engine/classifier`, the full `bun run test` passing and `tsc` clean, and the before and after counts in your reply.
Run: ~/.bun/bin/bun test engine/classifier; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; the count script before and after.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no Haiku call, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: what you changed (file and line), the test results, the counts before and after, and anything you were unsure about.
