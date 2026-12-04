Task: review the P1-2 follow-up: the brief's 4,000-character cap
Phase: 1, Stage B wrapper
Goal: Check the framework agent's change against handoffs/P1-2-brief-cap.md (the task and the lead's decisions) and give a verdict.
Read first: handoffs/P1-2-brief-cap.md; plan/05 "Time and size budgets" (line 112); checklist row 5.6.
Code: `git diff -- engine/rewriter.ts engine/rewriter.test.ts` (on top of 996dd5c and a8df14b, both reviewed).
You own: nothing. Read-only: change no files.

What changed, per the framework agent:
- `export const MAX_BRIEF_CHARS = 4000`, applied to the final `text` of a `brief` result. Building the text moved into a `render()` closure so it can be rebuilt after each drop; the guard's checks, tags and escaping are unchanged.
- Over the limit: drop the scout piece (`scout_summary` or the `scout` line), then pointers from the last one back, one at a time, rebuilding after each and stopping once it fits. Each dropped piece leaves `added` and goes into `dropped` with why `size: brief over 4,000 characters`. The `<pointers>` text is rebuilt from the kept ones; the slot goes when none are left.
- The developer's words are never cut, including an answer filed under the pointers or scout tag.
- Still over after both steps, or a brief left empty by the drops: `{ kind: "send", reason: "size: brief over 4,000 characters" }` with the prompt as typed, then one `<slot>: <answer>` line per non-empty answer. That text may exceed 4,000 (accepted). `send` has no `dropped` field, so in this fallback the dropped pieces are not reported (shared type left unchanged, as asked).
- 3 new tests; no earlier test changed (only the import line).

Lead's rerun (5 December 2026): `bun test frameworks engine/rewriter` 73 pass; full suite 355 pass, 0 fail; tsc clean.
Known, not for this review: engine/pipeline.ts maps every rewriter `send` to the reason "already clear"; the lead will map the size fallback separately once the P1-5 re-review is back.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence, most serious first. Check in particular:
1. Can any `brief` result still exceed 4,000 characters (escaping that grows the text, a long tag name, the framework scaffolding itself, many answers)?
2. Are briefs under the limit byte for byte unchanged, and does the drop order match the handoff?
3. Can a drop remove or cut the developer's own words (an answer under the pointers or scout tag, a prompt quoting a tag)?
4. Does the `send` fallback keep every answer, in a stable order, with nothing from the scout summary or pointers?
5. Do the guard's screens still run on every piece that is kept (no path where a rebuilt brief skips them)?
Run: ~/.bun/bin/bun test frameworks engine/rewriter; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run, make no worktree, do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
