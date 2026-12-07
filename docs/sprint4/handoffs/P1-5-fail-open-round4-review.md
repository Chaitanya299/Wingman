Task: fixes-only re-review of classifier v2 step 0 (fail open), round 4
Phase: 1, Stage B wrapper
Goal: A verdict on whether your round-3 finding N1 is fixed, and nothing else broke.
Read first: handoffs/P1-5-fail-open-round3-review.md (round 3, with R1–R3).
You own: nothing. Read-only: change no files.
Why a fourth round: round 3's re-review found one small item. The lead fixed it, and the developer chose (7 December 2026) "One more review" over committing.

Your round-3 finding, word for word

> **N1. Low-medium: on a first turn, the router's reason is thrown away, including the Fable note and the reason for a confirm.**
> - Where: pipeline.ts:262 keeps the router's reason only when `mode === "switch"`. A first turn is always `new_session`, so its reason becomes "As typed on <model>: the rules were unsure and Haiku gave no answer."
> - `/set model fable`, then a first unsure prompt:
>   - it is sent on Fable with no ask;
>   - the screen shows only "sent as typed: … on Fable";
>   - the router's reason, "New session on Fable: you asked for Fable, which counts against the Team plan", appears nowhere.
> - No-Opus config, first prompt risky:
>   - the y/n confirm shows only "As typed on fable: the rules were unsure and Haiku gave no answer.";
>   - `wingman run` gives exit 2 with "needs confirmation: As typed on fable: …";
>   - neither tells the developer that Opus is not allowed and that Fable needs their OK.
> - Smallest fix: replace the reason only when nothing was forced, for example when `!d.ask && d.session_model === hint && !opts.requested`. Otherwise keep `d.route.reason`.

Your note: a session already on Fable can get a downward stay, with model and effort unchanged. The handoff's "no downward stay" claim is corrected in progress.md, and there is no code change for it.

What changed (lead; `git diff -- engine/pipeline.ts engine/pipeline.test.ts`)
- **pipeline.ts, `unsure()`:**
  - `forced = d.ask || model !== hint || Boolean(opts.requested)`.
  - When forced, the router's reason is kept. Otherwise it becomes "As typed on <model>: the rules were unsure and Haiku gave no answer."
  - The comment says why: unforced, the router's reason would only name the guessed type.
- **pipeline.test.ts, the floor/confirm test:**
  - a first turn with Fable named keeps "counts against the Team plan";
  - a first risky turn on a no-Opus config asks, and its reason contains "Opus is not allowed";
  - a first unforced turn gives "As typed on opus: …".

Lead's checks (7 December 2026):
- pipeline and ui tests: 58 pass. Full suite: 436 pass, 0 fail.
- tsc is clean. No fake-claude or `sleep 5` process is left.
- With the round-3 rule put back (`forced = d.route.mode === "switch"`), the test fails. The file was restored and checked with `cmp`.

Done when: a verdict with evidence, fixes only. Check in particular:
- **N1 on a first turn:** is it fixed for a named Fable, a no-Opus risky prompt, and `wingman run`'s confirm text?
- **Text shown where it shouldn't be:** can the new rule now show a guessed-type reason (for example "bug fix task") in any case? That covers a named model equal to the session's, and mid-session stays.
- Are your round-3 checks (R1–R3) still clean?
- Did anything else change?

Run:
- `~/.bun/bin/bun test engine/pipeline.test.ts engine/ui`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `git diff -- engine/`
- your round-3 scripts (r3.ts, r3b.ts) on local stand-ins
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call; no worktree; do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, N1 fixed or not with evidence, any new finding with file, line and severity, then the commands you ran.
