Task: review the goal-question change, its test updates, and the lead's fixes for your two leftovers notes
Phase: 1, Stage B wrapper
Goal: One review of three pieces, with a verdict for each.
Read first: handoffs/P1-1-two-actions.md, handoffs/P1-2-two-actions-tests.md, handoffs/P1-6-leftovers.md (your round, which passed).
You own: nothing. Read-only: change no files.

1. Classifier (gate-classifier agent; `git diff -- engine/classifier`). The developer's decision (5 December 2026, "Ask only if unclear"): a prompt with exactly two action clauses no longer has `action` in `missing`, so it goes to a brief without the goal question; a prompt with no action clause (not a question) or three or more still has it. `clarity_score` and `ambiguity` are unchanged (one clause is still the clear case). The agent also fixed, with the lead's yes, a verb-named file counting as an action clause (`deploy.sh`, `test.ts`, `run.py`, `build/x`): a new `VERB_END` in `JOB_RE` and in `OPENS_WITH_JOB` (the gate's "no, fix X instead" check); a sentence-ending verb ("Then deploy.") still counts. Counts on the 65 eval prompts, rules only: goal question 19 before, 14 after; 23 prompts still get some question.
2. Rewriter tests (framework agent; `git diff -- engine/rewriter.test.ts`): the N1 end-to-end test's deploy case now expects a brief first time, with the pointer not dropped (two other verb-named pointers still carry the end-to-end check); the migrate row expects a brief with no goal slot; the refactor row asks for pointers instead of the goal.
3. Lead (`git diff -- engine/ui/screen.ts engine/ui/session.ts engine/ui/ui.test.ts`): your finding B, the review screen and the automatic line name no framework unless `reason === "brief"` (test added); your finding A, the `covers()` comment now names wrappers, a leading `VAR=value` and compound commands as forms still offered r (no code change).
Lead's rerun (5 December 2026): full suite 418 pass, 0 fail; tsc clean; no fake-claude left; goalcount 14 of 65.

Done when: a verdict for each piece with evidence. Check in particular:
- Can a two-clause prompt now skip a question it needs (a vague two-clause prompt such as "fix it and clean up")? Is `missing` still asked only about facts the prompt lacks?
- Does `VERB_END` miss a real verb (for example "deploy/rollback", "fix.", "run it.") or still catch a file? Does the `OPENS_WITH_JOB` change alter the gate's reading of a yes/no reply in any case other than a verb-named file?
- Do the updated rewriter tests still protect what they were written for, or did any lose its point?
- Does the screen change hide a framework that was in fact used?
Run: ~/.bun/bin/bun test engine; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; the lead's count script (counts only): ~/.bun/bin/bun <scratchpad>/live/goalcount.ts; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.
Reply: a verdict per piece, the checks with evidence, new findings with file and line, then the commands you ran.
