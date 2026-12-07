Task: review of classifier v2 step 0: fail open when the rules are unsure and Haiku gives no answer
Phase: 1, Stage B wrapper
Goal: A verdict on the lead's small pipeline change, the first step of ADR-0010.
Read first: docs/decisions/0010.md ("Any model failure sends the prompt as typed on the current model"), docs/sprint4/classifier-v2-proposal.md §3.3 step 2, and checklist 4.8 in docs/sprint4/plan-checklist.md.
You own: nothing. Read-only: change no files.

Why: until now, when the rules marked a prompt `needs_model` and the Haiku call failed or timed out, the rules' own guess drove the rewrite (pipeline.ts, `prepare`). On the 65 eval prompts the rules' type was right 11 times in 60. The developer approved ADR-0010 (7 December 2026) and chose to start this step after the pre-baseline fixes, which are now committed (`4cbc912`).

What changed (lead; `git diff -- engine/`)
- engine/pipeline.ts:
  - In `prepare`, when `askHaiku` returns null, the prompt is now passed through as typed with the new reason `"unsure"`. Before, the rules' classification was used.
  - `pass()` keeps the session's model and effort, or on a first turn the configured default.
  - The `Ready.reason` union gains `"unsure"`, with a doc line.
- engine/ui/screen.ts: `passLine` gains a line for `"unsure"`: "sent as typed: the rules were unsure and Haiku gave no answer on <Model>".
- engine/pipeline.test.ts:
  - The test "unsure rules and a failed Haiku call: the rules decide" now expects a pass-through for each of the four bad replies, on the session's model and effort, with the screen line.
  - A new test covers a Haiku timeout.
- Not changed: `haiku: false` (rules only, used by tests) still lets the rules decide. A prompt the rules decide alone (`decided_by: "rules"`) is unchanged. So is a reused classification from an Ask.

Lead's checks (7 December 2026):
- pipeline tests: 29 pass.
- Full suite: 433 pass, 0 fail.
- tsc is clean, and no fake-claude process is left.
- With the old line put back, both new tests fail. The file was restored and checked with `cmp`.

Done when: a verdict with evidence. Check in particular:
- Does every path where Haiku gives no usable answer now go as typed, and on the right model and effort? That covers a bad reply, an error reply, a timeout, a missing binary, and a crash in `askHaiku`.
- Is anything left that still builds a brief or a question from an unsure rules result when a model call was expected?
- Is `"unsure"` handled everywhere a `Ready.reason` is read: the screen, the session loop, `wingman run` JSON, the decision log, and the review screen?
- Does the decision log still record a turn sent this way, with no classification?
- Does an Ask's answer turn ever reach the Haiku call again?

Run:
- `~/.bun/bin/bun test engine/pipeline.test.ts engine/ui`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `git diff -- engine/`
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call; no worktree; do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, the checks with evidence, any finding with file, line and severity, then the commands you ran.
