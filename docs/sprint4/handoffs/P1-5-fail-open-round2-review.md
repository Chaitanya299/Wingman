Task: fixes-only re-review of classifier v2 step 0 (fail open), round 2
Phase: 1, Stage B wrapper
Goal: A verdict on whether your round-1 findings are fixed as the lead decided, and nothing else broke.
Read first: handoffs/P1-5-fail-open-review.md (round 1).
You own: nothing. Read-only: change no files.

Your findings, word for word (round 1, 7 December 2026; verdict: needs changes)

> **1. Medium: a risky prompt can now run below the Opus risk floor.**
> - Where: pipeline.ts:250 with `pass()` at :231-237.
> - Before this change, an unsure prompt still went through the router, which raises a risky change to Opus. The fail-open path skips the router.
> - Evidence: made-up prompts the rules mark `needs_model` with `risk=high`: "drop the users table in prod", "delete the old payment records", "migrate the billing schema", and also "fix the login" (auth).
>   - With Haiku failing and the session on haiku/low, each goes as typed on **haiku/low**.
>   - `route()` on the same classification picks Opus: "risky change stays on Opus or above".
> - This follows checklist 4.8 and ADR-0010's "as typed on the current model" to the letter. It conflicts with ADR-0010's "Risk is … the keyword floor; a model can't lower it" and the proposal's "Risk floor stays deterministic" (§3.3 step 5).
> - Smallest fix: keep the typed text, but take the model from the rules' risk floor. For example, `pass(prompt, "unsure", { model: higher(state model, floorOf(c)) })`, or route `c` for the model only. The developer decides.
>
> **2. Low-medium: a model named with `/set model` is ignored on a fail-open turn.**
> - Where: `pass()` (pipeline.ts:231-237) reads `state.model` and the config, never `opts.requested`.
> - Evidence: mid-session on sonnet, `requested: "opus"` or `"haiku"` with Haiku failing sends on sonnet. `route()` honours the request ("you asked for Opus").
> - Also, the topic-shift reset at session.ts:158 reads `p.classified?.topic_shift`, which is null here.
> - Smallest fix: in the "unsure" branch, use `opts.requested ?? state.model ?? default`, then apply the floor from finding 1.
>
> **3. Low-medium: the decision log can't tell an "unsure" turn from a control message, a secret or `--raw`.**
> - Where: `DecisionLogEvent` (types.ts:241-262) and the event at pipeline.ts:442-458 have no `reason` field. An "unsure" turn logs exactly like those.
> - The proposal says "the reason is logged" and "the timeout rate is reported" (§3.3 step 2, §3.4). The pass-through rate in plan/10 now mixes Haiku failures with gate pass-throughs.
> - The doc line at types.ts:244 is now stale.
> - Smallest fix: log `reason: p.reason` (an enum, no text), and update the doc line.
>
> **4. Low: an "unsure" turn's mentions are dropped from the session.**
> - Where: pipeline.ts:436 keeps the old `state.previous` when `classified` is null.
> - The rules' facts for the typed prompt are thrown away, so the next prompt's continuation check compares against the turn before. The proposal's step 8 says mention overlap is still used when the model call failed.
> - Smallest fix: keep the rules' mentions on the "unsure" Ready, for example in an `extra` field used only for `previous`.
>
> **5. Low: stale comment at pipeline.ts:93.**
> - It still reads "null on any failure or after the timeout: the rules then decide".
>
> **Tests:** the four bad replies and the timeout are covered; the missing binary and the crash are not. My probe shows both work.

The lead's decisions and what changed (`git diff -- engine/`)
- **Finding 1.** The lead reads ADR-0010 as both clauses together: the typed text and the current model, with the deterministic risk floor still applying. No developer question is needed; the developer can overrule.
  - A new `unsure(c)` in `prepare`: when `c.risk === "high"`, the model is below Opus, and Opus is allowed, the model is Opus. `why` is "risky change stays on Opus or above".
  - `c.risk` also counts a guessed security or migration type. That can only add Opus, never drop it; a `ponytail:` comment says so.
  - The router isn't edited: its `floorOf` and `allow` stay internal.
- **Finding 2.** The base model is the named one, if it's allowed; otherwise the session's, then the default. The floor applies on top, so a named model below the floor is still lifted. `why` is "you asked for <model>".
  - Effort keeps the session's when the model is unchanged; otherwise it is `fitEffort(…, "medium")`.
  - A new optional `Ready.why` feeds `switchLine`'s reason when there is no route.
- **Finding 4** (and the topic shift in 2). The unsure Ready now carries the rules' classification as `classified` (decided_by `needs_model`), which is not acted on. So `send` keeps its mentions as `previous`, session.ts:158 sees `topic_shift`, and the log holds the rules' result.
  - Every reader was checked: the screen and `wingman run` show a framework only for `reason === "brief"`, `autoLine` routes pass-throughs to `passLine`, `jobLines` needs a decision, and `decision` stays null.
- **Finding 3.** `DecisionLogEvent` gains `reason: string` (a short name, never text), filled from `p.reason`. The `classifier` doc line now says an "unsure" turn holds the rules' result.
- **Finding 5.** The `askHaiku` comment now says the prompt then goes as typed (ADR-0010).
- **Tests** (engine/pipeline.test.ts):
  - The failure loop now uses a low-risk unsure prompt and adds a missing binary and a crash with partial output (6 cases). Each expects the session's model and effort, `decision: null`, `classified.decided_by: "needs_model"` and the screen line.
  - The timeout test is kept.
  - A new test: "fix the login" and "drop the users table in prod" on a haiku session go to Opus with the switch line; a named sonnet is kept on a low-risk prompt, and lifted to Opus on a risky one.
  - A new send test: an unsure turn logs `reason: "unsure"` and the rules' classifier, and sets `previous` to the typed prompt's mentions.

Lead's checks (7 December 2026):
- pipeline tests: 31 pass. Full suite: 435 pass, 0 fail.
- tsc is clean. No fake-claude or `sleep 5` process is left.
- With the floor disabled, the floor test fails. The file was restored and checked with `cmp`.

Done when: a verdict with evidence, fixes only. Check in particular:
- Each finding is fixed as decided.
- **The floor and the named model:**
  - Does the floor or a named model ever pick a model the config doesn't allow?
  - Is Fable handled right when named?
- **The carried classification:** does it reach anything that acts on it (a brief, a question, a route, a split, the review screen)?
- **The log:**
  - Is `reason` written for every turn kind?
  - Does any log reader or test assume the old shape?
- Did anything outside these fixes change behaviour?

Run:
- `~/.bun/bin/bun test engine/pipeline.test.ts engine/ui`
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `git diff -- engine/`
- your round-1 probes on local stand-ins
- `pgrep -fl fake-claude` afterwards

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call; no worktree; do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.

Reply: the verdict, each finding fixed or not with evidence, any new finding with file, line and severity, then the commands you ran.
