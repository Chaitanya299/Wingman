Task: fixes-only re-review of classifier v2 step 0 (fail open), round 3
Phase: 1, Stage B wrapper
Goal: A verdict on whether your round-2 findings R1–R3 are fixed, and nothing else broke.
Read first: handoffs/P1-5-fail-open-round2-review.md (round 2, with your round-1 findings).
You own: nothing. Read-only: change no files.
Why a third round: round 2 failed its re-review. Per lead.md the developer was asked and chose (7 December 2026) "Third round".

Your round-2 findings, word for word

> **R1. High: the topic-shift re-prepare acts on the carried rules' result.**
> - Where: session.ts:158-161 calls `prepare(…, { classified: p.classified })` with the unsure Ready's classification. pipeline.ts:260 then skips Haiku, and :273 runs `rewrite()` on the guess.
> - Replayed with `prepare()`:
>   - the first call gives `as typed reason=unsure`, `topic_shift: true`, `decided_by: needs_model`;
>   - the re-prepare gives `ASK(symptom)`.
> - End to end through `runSession` (auto mode, fake claude driver, failing local Haiku stand-in), with the lines `/set model sonnet`, a first prompt, then "fix the login in src/auth.ts":
>   - the screen shows "model: picked per turn again (new task)";
>   - then "a few facts only you have";
>   - then "RISEN · Opus · added symptom, … guardrails, plan, review, role";
>   - the fake claude received a 694-character rewritten brief;
>   - the log says `reason: "brief"`.
> - Smallest fix, either of:
>   - skip the re-prepare when `p.reason === "unsure"`, keeping the unsure Ready but without `requested`;
>   - or, in `prepare`, never rewrite an `opts.classified` whose `decided_by` is `needs_model`.
> - Then add a session test for this sequence.
>
> **R2. Medium-low: an upward lift is never confirmed (checklist 8.6), and Fable gets no Team-plan note.**
> - Where: pipeline.ts:247-255. `unsure()` sets no `decision`, so session.ts:178 never asks.
> - Floor lift, session on sonnet with 150k tokens of context, risky prompt:
>   - unsure: switches to Opus with no question, then resumes the session and re-reads the 150k;
>   - `route()` on the same classification: `switch`, `ask: true`, "re-reads ~150k tokens".
> - Named Fable, same session: unsure sends on Fable with "(you asked for fable)". The router asks and says "you asked for Fable, which counts against the Team plan; re-reads ~150k tokens".
> - Smallest fix: give `unsure()` the router's ask rule: confirm an upward switch when the context is above `ask_above_tokens` or unknown, and use the Fable wording.
>
> **R3. Low: with Opus not allowed, a risky unsure prompt stays below the floor without asking.**
> - With `allowed_models` set to haiku, sonnet and fable, a risky prompt stays on haiku/low.
> - The router picks Fable with `ask: true`: "Opus is not allowed, and Fable needs your OK".
> - This only matters with a non-default config.

The lead's fix (root cause: round 2 copied part of the router and carried the rules' guess)
- **No classification rides along.** The unsure Ready has `classified: null` again. Only the rules' mentions travel, in a new optional `Ready.mentions`, which `send` uses for `previous`. So session.ts:158's topic-shift re-prepare never fires on an unsure turn, and nothing can hand the guess back to `prepare` (R1). `Ready.why` is removed.
- **The router picks the model.** `unsure(c)` calls `route()` with:
  - a copy of the rules' result where `tier_hint` is the session's model (or the default), `decided_by: "rules"`, `second_type: null` and `output_kind: "code_change"`;
  - the session's model;
  - `new_task` only when there is no session yet;
  - the named model.

  This brings in the router's own behaviour:
  - the risk floor: it reads the rules' risk, domain and type, so a guess can only add Opus;
  - confirm-before-switch, from `ask_above_tokens` or an unknown context size (R2);
  - the Fable wording (R2);
  - the allowed-models and no-Opus handling (R3).

  Because `tier_hint` is the session's model, the target model differs from it only through a named model, the floor or an allowed-model gap. All three are the router's "forced" switch, so no delegation, split or downward stay happens.
- **The Ready keeps the decision for the model only:**
  - the route's effort is the session's when the model is unchanged;
  - a stay or new-session reason is replaced with "As typed on <model>: the rules were unsure and Haiku gave no answer.", because the router's would name the guessed type;
  - a switch keeps the router's reason;
  - `side: null`.

  session.ts:178 now confirms an upward switch, `wingman run` refuses one that needs confirming (exit 2), and the log records the route.
- The `Ready.decision` and `DecisionLogEvent.classifier` doc lines are updated.
- **Known limit, in a `ponytail:` comment:** with no classification on the Ready, `keepModel` returns null, so declining a confirmed switch offers "do not send" instead of "stay". For a floor lift that is what the router wants anyway. For a named model, the developer can `/set model` again.

Tests:
- **engine/pipeline.test.ts:**
  - The six failure paths now expect `classified: null`, a stay decision with no ask and the session's effort, and the new reason.
  - Timeout.
  - The floor, with no confirm on a small context and a confirm on a 150k one, for "fix the login" and "drop the users table in prod".
  - A named sonnet is kept, and lifted to Opus when risky.
  - A named Fable gets "counts against the Team plan" and a confirm on a big context.
  - A no-Opus config asks.
  - A send test: reason "unsure", `classifier: null`, the route logged, `previous` from the mentions.
- **engine/ui/ui.test.ts:** your R1 sequence through `runSession` in auto mode, with a failing local Haiku stand-in: `/set model sonnet`, a first prompt, then "fix the login in src/auth.ts".
  - Both prompts are sent exactly as typed, and the second goes on Opus.
  - Both are logged "unsure".
  - Neither the question screen nor "picked per turn again" appears.

Lead's checks (7 December 2026):
- pipeline and ui tests: 58 pass. Full suite: 436 pass, 0 fail.
- tsc is clean. No fake-claude or `sleep 5` process is left.
- With `classified: c` put back on the unsure Ready, the new session test fails. The file was restored and checked with `cmp`.

Done when: a verdict with evidence, fixes only. Check in particular:
- Is R1 gone on every path that can hand a classification back to `prepare` (topic shift, Ask answers, `mergeJobs`, `keepModel`)?
- Do R2 and R3 match `route()` on the same input?
- Can the copied classification make the router pick a delegation, a split, a downward stay or a new session mid-task?
- Is a decision on a pass-through Ready handled everywhere: the screen, the review skip, `wingman run`, `mergeJobs`, `jobLines`, the log?
- Did anything outside these fixes change behaviour?

Run:
- `~/.bun/bin/bun test engine/pipeline.test.ts engine/ui`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `git diff -- engine/`
- your round-2 probes and the R1 `runSession` replay on local stand-ins
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call; no worktree; do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, each finding fixed or not with evidence, any new finding with file, line and severity, then the commands you ran.
