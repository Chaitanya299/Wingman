Task: P1-6 re-review (round 3), fixes only: the wingman command and its screen
Phase: 1, Stage B wrapper
Goal: Check ONLY that your round-2 findings A and B are fixed as the developer decided, and that the fixes broke nothing. The developer chose a fixes-only review (5 December 2026): no new sweep. On a pass, the lead commits P1-6 and asks the developer about the paid live check.
Read first: handoffs/P1-6-round2.md (round 2's handoff).
Code: `git diff -- engine/pipeline.ts` (keepModel) and the untracked engine/ui/session.ts and engine/ui/ui.test.ts. The rest is unchanged since round 2.
You own: nothing. Read-only: change no files.

Your round-2 findings, word for word

**A. Low-medium: a floor-forced switch can still be declined into a lower model when the reason names the R6 gap.**
- The text check misses the two R6 wordings, so `n` sends risky work on the current model.
- Evidence (`p16/r2model.ts`, using the router directly):
  - Allowed haiku and sonnet only, Haiku session, risky prompt. The router proposes a switch to Sonnet with `ask`, reason "Switch to Sonnet: no allowed model at Opus or above…". `n` keeps Haiku, below both the floor and the model offered.
  - Allowed haiku, sonnet and fable, Sonnet session, risky prompt. The router proposes a switch to Fable with `ask`, reason "Opus is not allowed, and Fable needs your OK…". `n` keeps Sonnet.
- Both need a config that leaves out Opus, which the default config does not.
- Smallest fix: also match `/at Opus or above|Opus is not allowed/`. The router uses both phrases only when the floor is Opus; I checked this in the earlier floor reviews.
- R6 itself offers a model below the floor when you agree, so you may decide declines here are acceptable.

**B. Low-medium (cost): a requested model, including a Fable "yes", lasts beyond the task.**
- README line 33 says `requested` "holds for every turn of the task; the pipeline clears it at the next task". The loop only clears it on `/set model auto` or `/new` (`session.ts:120`, `:127`, `:157`).
- Evidence (`p16/r2model.ts`): allowed haiku, sonnet and fable. Turns went Sonnet, then Fable after `y`, then Fable again for the next two prompts. One of those was confirmed as a new task (classifier `topic_shift: true`, a quick edit whose tier hint is Sonnet).
- The screen also says "model: haiku for this task" while the request outlives the task.
- Smallest fix, your choice:
  - clear `requested` when a prepared prompt has `classified.topic_shift`, then prepare again; or
  - keep it until `/set model auto` and `/new`, and say so on the screen and in the README.

The developer's decisions (5 December 2026)
- A: "Send nothing". `n` sends nothing on any switch the risk floor forces, Opus allowed or not.
- B: "End at the next task". A new task drops the named model and the prompt is routed normally.
- Round 3: a fixes-only review.

What the lead changed
- A: `keepModel(p, state, config)` no longer reads the reason text. It asks the router what naming the session's current model would do: `route({classified, session: {model: current, new_task: false, context_tokens}, requested: current})`. If that route is not the current model, or it asks, nothing is sent (n reads "[n] do not send"). This applies R4 itself: a request below the floor or outside allowed_models is refused. It also covers a case the text check missed: a requested Fable (or Opus) on a risky prompt from a Sonnet session, declined for its re-read, used to keep Sonnet. A non-risky decline still keeps the current model.
- B: the loop counts turns sent since the model was named (`sentSince`, reset by `/set model <tier>` and a yes to Fable). When a prepared prompt has `classified.topic_shift` and at least one turn was sent since, `requested` is dropped, the loop prints "model: picked per turn again (new task)", and the prompt is prepared again with the same classification (no second Haiku call). A model named right before a new task's first prompt still holds for that task (router E12).
- Tests: the floor test now runs four cases (Opus allowed; only haiku and sonnet; haiku, sonnet and fable; a requested Fable), each asked and each with keepModel null. A new test: `/set model fable`, two turns of one task on Fable, a new task routed normally, then `/set model fable` before another new task keeps Fable. The decline test passes the config.

Lead's rerun (5 December 2026): `bun test engine/ui` 23 pass; full suite 405 pass, 0 fail; tsc clean; no fake-claude left; ~/.wingman absent; no wingman-edit-* folder left; `git diff --stat -- prompt-enhancer tools/judge drivers engine/router` empty.

Done when: a verdict (pass or needs changes); A and B each fixed or still open, with evidence; anything the two fixes broke. Check in particular: can a decline still keep a model below the floor or outside allowed_models; does a non-risky decline still keep the current model; can the dropped request leave the prompt on the old model, or prepare it twice with a second Haiku call; does the ask path (questions, then answers) still use the right request.
Run: ~/.bun/bin/bun test engine/ui bin; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards; git diff --stat -- prompt-enhancer tools/judge drivers engine/router. Scratch scripts and the fake claude are fine; keep HOME pointed at scratch for any bin/wingman.ts run.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, A and B one by one, anything broken, then the commands you ran.
