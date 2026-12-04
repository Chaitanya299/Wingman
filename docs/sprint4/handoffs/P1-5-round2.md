Task: P1-5 re-review (round 2): the pipeline
Phase: 1, Stage B wrapper
Goal: Check that your round-1 findings F1 to F6 are fixed, that nothing else changed in behaviour, and give a verdict.
Read first: handoffs/P1-5-review.md (round 1's handoff).
Code: engine/pipeline.ts, engine/pipeline.test.ts (both still untracked; read them whole).
You own: nothing. Read-only: change no files.

Your round-1 findings, word for word:

**F1 [P1-5] `send()` throws when the target folder is missing or not writable.**
- **Where:** `engine/pipeline.ts:314` calls `installClaudeFiles(opts.cwd)` outside any `try`. That function throws when the target does not exist or a write fails. The doc comment at `:309` says "Never throws".
- **Evidence:** I prepared `/compact` and sent it.
  - With `cwd: "/nonexistent/target"`, `send()` threw `ENOENT: no such file or directory, lstat '/nonexistent/target'`.
  - With a read-only temp folder as `cwd`, it threw `EACCES: permission denied, mkdir '.../.claude'`.
- **Smallest fix:** wrap the install in try/catch and return `{ kind: "install_conflict", conflicts: [String(e)] }`, or a separate error kind.

**F2 [P1-5] The delegate line hands the whole prompt to the subagent, second job included.**
- **Where:** `engine/pipeline.ts:255` appends `Hand this to the ${agent} subagent.` The comment at `:252-253` says that with no side route, "a second job stays in this brief, so the main session does it". The line's "this" covers the whole prompt, so the instruction contradicts the comment.
- **Evidence:** I passed a classification with a housekeeping main job and a bug-fix second job, mid-task on a Sonnet session. The route was helper on Haiku with `side: null`, and the appended text was `"\n\nHand this to the helper subagent."`. The bug fix therefore goes to the Haiku helper.
- **Same problem with a side route:** in the router's E29 and E36 shapes, the line "Hand this to the scout subagent" is followed by "When the main job is done, hand the X part to …". The read-only scout receives the X part as well.
- **Smallest fix:** name the part, as in `Hand the ${label(c.task_type)} part to the ${agent} subagent.` When there is a second type and no side route, add `Do the ${label(second_type)} part yourself.`

**F3 [P1-5, privacy] `--no-text` still logs pieces of the prompt.**
- **Where:** `engine/pipeline.ts:356-361`. Only `prompt_text` and `rewritten_text` are cleared. `classifier.mentions` is logged as is, and its `symbols` list keeps every backticked span of the prompt word for word.
- **Evidence:** I sent a prompt with a backticked span naming a client and a person, with `no_text: true`. The event had `prompt_text: null`, but `mentions.symbols` held that span word for word.
- **Plan:** plan/12 says a `--no-text` flag "turns it off".
- **Smallest fix:** when `keepText` is false, log mentions as counts only, or empty the `files` and `symbols` lists.

**F4 [P1-5, low, by reasoning] `context_tokens` overstates what a model switch would re-read.**
- **Where:** `engine/pipeline.ts:344` and `:352` take the turn's input, cache-read and cache-write totals on the session's model from `modelUsage`.
- **Why it is too high:** `modelUsage` adds up every request in the run (verified-flags row 2: "whole-run accounting"). A turn with N tool round-trips gives roughly N times the conversation size. A subagent running on the same model as the session adds its requests too.
- **Effect:** the error is on the safe side (more "ask" prompts), but the reason "re-reads ~Nk tokens" overstates the size, and Phase 3's pricing would inherit the error. The router README defines the input the same way.
- **Not seen live:** the smoke test's turns used no tools, so they could not show this.
- **Smallest fix:** take the last assistant event's `message.usage` (input + cache read + cache creation) through the driver's `onEvent`. Otherwise, document the number as an upper bound.

**F5 [P1-5, low] The Haiku timeout stops only the direct child.**
- **Where:** `engine/pipeline.ts:96` spawns the Haiku `claude` in wingman's own process group, and `:103` sends SIGKILL to that one process.
- **Evidence:** I used a fake Haiku whose grandchild holds stdout open, with a 2 s timeout. `askHaiku` returned null at 2002 ms, so the timeout holds. The `/bin/sleep 93` grandchild was still running afterwards, and the stdout read promise stays pending.
- **With the current 4 s default:** a hanging fake returned null at 4002 ms, and the fake was killed.
- **Unsure:** a real `claude` under `--safe-mode --tools ""` probably starts no such child.
- **Smallest fix:** spawn detached and kill the group, as the driver does.

**F6 [P1-5, low, plan] The Haiku call has no `--max-budget-usd`.**
- **Where:** `engine/pipeline.ts:92`. plan/08 says "Every run carries a budget limit" (checklist 8.10). `judge.py` has no cap either.
- The cost is bounded in practice, because the gate passes over-long prompts through unclassified. The developer decides.
- **Smallest fix:** add `--max-budget-usd 0.05`.

(F3's evidence prompt is paraphrased here, not quoted: it named a client and a person, and this file is tracked.)

What the lead changed (round 2):
- F1: the install is in try/catch; a throw returns a new Sent kind `{ kind: "install_error", error }`, kept apart from `install_conflict` so the interface can say which. Nothing runs.
- F2: with no second type the line stays `Hand this to the <agent> subagent.` With a second type it is `Hand the <main type> part to the <agent> subagent.`, plus `Do the <second type> part yourself.` when there is no side route. With a side route the side line follows as before.
- F3: when no text is kept (`--no-text` or a secret), the logged `classifier.mentions` has empty `files` and `symbols`; `has_check` stays. The in-memory `previous` (for topic_shift) is unchanged and never logged.
- F4: send() wraps `run.onEvent` (the caller's own onEvent still gets every event). It keeps the last `type: "assistant"` event with no `parent_tool_use_id` and sets context_tokens to its `message.usage` input + cache read + cache creation. With no such event it falls back to the modelUsage figure, documented as an upper bound. Unverified against a real run: the P1-3 smoke log kept no assistant events. The shape assumed is the Agent SDK's assistant message (`message.usage`, `parent_tool_use_id` null for the main session).
- F5: the Haiku call spawns with `detached: true`; the timeout sends SIGKILL to the group (`process.kill(-pid)`), falling back to the one process.
- F6: `--max-budget-usd 0.05` on the Haiku call (cost per call not measured; the timing run did not record it).

Lead's rerun (5 December 2026): `bun test engine/pipeline.test.ts` 24 pass (5 new: budget cap and group kill, delegate line, context_tokens, --no-text mentions, install_error); full suite 352 pass, 0 fail; tsc clean; `pgrep -fl "fake-claude|sleep 31|sleep 97"` empty; ~/.wingman absent.

Done when: a verdict (pass or needs changes); F1 to F6 each fixed or still open, with evidence; then any new findings with file, line and evidence, most serious first. Check in particular:
1. F2's wording for every Route shape the router can return (README E1 to E36), including a delegate main with a side route and a stay or switch main with a second type.
2. F4: is the fallback ever used when it should not be, and can a subagent's or a compaction's event set context_tokens?
3. F5: does a detached Haiku child survive wingman's own Ctrl-C (it is no longer in the terminal's group), and does that matter for a 4 s call with no tools?
4. No new throw path out of prepare() or send().
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run and make no worktree; do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not write to ~/.wingman. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, F1 to F6, new findings with evidence, then the commands you ran.
