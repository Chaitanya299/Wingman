Task: P1-2 follow-up: update three rewriter tests for "two clear actions are not a missing action"
Phase: 1, Stage B wrapper
Goal: engine/rewriter.test.ts expects the new behaviour, and the full suite is green again.
Why: the developer decided (5 December 2026, "Ask only if unclear") that a prompt with exactly two action clauses goes straight to a brief, as a main job plus a second job; the goal question stays for prompts with no clear action, or three or more. The gate-classifier agent changed engine/classifier/ (handoffs/P1-1-two-actions.md): two action clauses no longer put `action` in `missing`, and a file name that starts with a verb (deploy.sh) is being fixed so it no longer counts as an action clause. On the 65 eval prompts the goal question now fires on 14, not 19.
You own: engine/rewriter.test.ts only. Change no code; if a code change seems needed, say so and stop.

The three tests, as the gate-classifier agent reported them
- The row near line 484, "migrate utils.py to TypeScript and write a commit message": expects `ask: goal`, now gets the brief. This is the intended effect of the decision.
- The row near line 502, "refactor the order service, split pricing logic into its own module": expects `ask: goal`, now gets `ask: pointers`, because two clauses no longer miss the action.
- The test near line 416, "N1 end to end: a pointer named like a verb…": its first prompt, "deploy.sh fails on the npm ci step, fix it", expects a goal question and now goes straight to a brief.

What to do
- Update each to the new outcome, and keep what each test was protecting: for the N1 test, whatever it checks about a pointer named like a verb must still be checked (the brief's pointer handling, say), not just the first step's question. If the test's point no longer holds, say why in your reply.
- Wait for the gate-classifier agent's verb-named-file fix if your updated expectations depend on it; check with `git diff -- engine/classifier` before you run.

Done when: `bun test engine/rewriter.test.ts` and the full `bun run test` pass and `tsc` is clean.
Run: ~/.bun/bin/bun test engine/rewriter.test.ts; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text from evals/prompts.jsonl out of your reply.
Reply: what you changed (test and line), the test results, and anything you were unsure about.
