# engine/router

Picks the model and effort for each turn, decides between staying, switching the main session, starting a new
session or delegating to a subagent, and says why in one line. Sources: `docs/sprint4/plan/08-model-router.md`
and the split jobs part of `docs/sprint4/plan/06-classifier-and-frameworks.md`, read on the classifier v2 result
(ADR-0010). This is Phase 1: the classifier's `tier_hint` as given, no switch-cost pricing.

```ts
import { parseConfig, route } from "./engine/router/index.ts";
// The pipeline reads the policy at run time, so editing the file changes routing without a rebuild.
const cfg = parseConfig(Bun.TOML.parse(await Bun.file("config/enhancer.toml").text()).routing);
const d = route({ classified, session, requested, words_only }, cfg);
```

- `d.session_model` and `d.session_effort` are the main session's model and effort for this turn. The pipeline
  passes these to the driver (`--model`, `--effort`), never `d.route.model`. They equal the route's model and
  effort, except on a delegate turn, where the session keeps its model at its base effort.
- `d.route` is the main job's `Route` (engine/types.ts); it goes into the decision log. On a delegate turn its
  model and effort are the subagent's.
- `d.ask` is true when `wingman` must confirm with the developer before the turn; `d.route.reason` says why.
- `d.side` is the second job's `Route` when a prompt splits, with `after_main` (run after the main job finishes).
- `parseConfig` validates `[routing]` (`allowed_models`, `default_tier`, `ask_above_tokens`) and throws on a bad
  value. The router does not read `default_tier`; the pipeline uses it as `tier_hint` for an unsure prompt on the
  first turn (E16). `index.ts` does no I/O and does not import the file: a TOML import would be frozen into `dist/wingman`.

## Inputs the caller owns

| Input | Meaning | Who sets it |
| --- | --- | --- |
| `classified` | Classifier v2 output: `workflow`, `task_type` (null unless the type is measured reliable), `second_job` (`{task_type, relation}` or null), `risk_high`, `domain`, `output_kind`, `tier_hint` | Classifier. For an unsure prompt, sent as typed, the pipeline sets `tier_hint` to the session's model (`default_tier` before the first turn) |
| `session.model` | The main session's model now; `null` before the first turn | Pipeline |
| `session.new_task` | This prompt starts a new task (topic shift, `/clear`, a finished task) | Pipeline / context manager |
| `session.context_tokens` | Size of the conversation a switch would re-read. 0, NaN or missing means unknown | Pipeline, from the last main-session assistant event's usage (input + cache read + cache write); `model_usage` only as a fallback, an upper bound |
| `requested` | A model the developer named for this task. It holds for every turn of the task; the pipeline clears it at the next task, and sets it to `"fable"` after the developer says yes to a Fable `ask` | Pipeline |
| `words_only` | The developer's words go alone, with no brief: the "pass" policy or a long prompt. Turns off R10's delegation and R11's side route; the types still set the floor (R5). Missing means false | Pipeline, and `keepModel` |

## Rules (Phase 1)

| # | Rule | Source |
| --- | --- | --- |
| R1 | The tier starts from the classifier's `tier_hint`: the workflow's tier, or a reliable type's, lifted to Opus for large code changes (ADR-0010). The router keeps no copy of those tables. Reasons name the type, or the workflow when there is none ("change task"); an `unknown` workflow counts as no type | ADR-0010, plan/06 |
| R2 | `tier_hint` is taken as given; there is no unsure branch. An unsure prompt is sent as typed, and the pipeline passes the session's model as its `tier_hint` (`default_tier` on the first turn), so it stays put. The router does not read `default_tier` | ADR-0010, plan/08 tiers |
| R3 | Fable only when the developer asks. An unrequested Fable becomes Opus | plan/08, checklist 8.1 |
| R4 | A model the developer requests is used if it is allowed, unless it is below the risk floor | plan/08 |
| R5 | Risk floor: a change (`code_change` or `command`) with `risk_high` (auth, payments, data deletion, migrations, production config), or of type migration or security when a type is set, or in the security domain, never goes below Opus. Any one of the three is enough. The floor is the higher of the main job's and the second job's (the second from its own type and output kind in `rules.json`, with the same `risk_high` and domain), since a second job that stays in one brief runs on the main session. DevOps and infra work without `risk_high` follows its tier hint (Sonnet), as plan/06 says | plan/08 guardrails, checklist 8.8, plan/06 DevOps row |
| R6 | Never a model outside `allowed_models`. A tier that is not allowed moves up to the nearest allowed one (not Fable unless requested), then down, never below the risk floor. Fable or a model below the floor is only proposed with `ask` | checklist 8.7 |
| R7 | Boundaries: the first turn and a new task pick the tier freely. A different tier starts a new session (nothing to re-read); the same tier stays (cache warm) | plan/08 "choose freely at boundaries" |
| R8 | Within a task the main session stays on its model. A turn that wants a higher tier gets one effort step up instead; one that wants a lower tier gets one step down (not risky work). plan/08's diagram says "Stay, adjust effort if needed", and its rules say "Reach for effort first. On current models with an API key or a Claude plan, changing effort keeps the cache." | plan/08 routing decision |
| R9 | A mid-task switch happens only for a developer request, the risk floor, or a current model that is no longer allowed. An upward switch sets `ask` when its re-read passes `ask_above_tokens` or its size is unknown | plan/08 guardrails, checklist 8.6 |
| R10 | A one-off lower-tier turn inside a task (housekeeping, codebase question) is delegated (helper, scout) only when the subagent file pins the route's model. It needs a type and `words_only` false (the pipeline sets `words_only` for the "pass" policy, a long prompt and an `unknown` workflow): with `task_type` null (or an `unknown` workflow) or `words_only`, the main job is never delegated. Otherwise the turn stays in the main session under R8. The main cache is untouched either way. `progress` (a status question) is never delegated (ADR-0012) | plan/08 "delegate one-off pieces" |
| R11 | Split jobs, from `second_job` (none, or `words_only`, means no side route; the second job's floor still counts under R5). Its `relation` says what it needs: `after_main` the main job's result (runs after it), `independent` nothing (runs alongside), `same_brief` the main job's context (one brief). A second job on a lower tier than the main session's model that can run alone goes to a subagent (helper for housekeeping, scout for answers, reviewer for a review, builder for other changes), only when that subagent's file pins the side job's model; otherwise, or on the same tier, it stays in one brief. The comparison uses the session's model even when the main job is itself delegated, and a side job splits even when the main job has no type. `progress` (a status question) is never delegated (ADR-0012) | plan/06 split jobs, ADR-0010 |
| R12 | Effort: `low` on Haiku, `medium` elsewhere (Claude Code's default on all four models), moved one step by R8. Always a level the model accepts | plan/08 guardrails, checklist 8.12 |
| R13 | `switch_cost_estimate` is 0 in Phase 1; the `ask` check uses the token count instead | handoff P1-4 |
| R14 | Every decision carries the session's model and effort, the route's model, effort, mode and delegate_to, and a one-line reason | plan/09 data contracts |

Subagent pins (`PINS` in `index.ts`, from the `model:` line in `claude/agents/*.md`; a test fails if a file
changes): builder Sonnet, helper Haiku, reviewer Opus, scout Sonnet. Delegation never relies on a per-invocation
model, which in Stage B the brief cannot guarantee.

Effort levels per model, from Claude Code's
[model configuration page, "Adjust effort level"](https://code.claude.com/docs/en/model-config#adjust-effort-level)
and the API's [effort page, "Effort levels"](https://platform.claude.com/docs/en/build-with-claude/effort), both read
2026-12-05: Fable models, Opus 5.5, Sonnet 5.5 and Haiku 5.5 accept `low`, `medium`, `high`, `xhigh` and `max`.
Claude Code falls back to the highest supported level at or below the one set; the router does the same before
passing a level, so an unsupported one is never sent.

## Edge cases, and how the rules handle them

| # | Edge case | What the router does | Rules |
| --- | --- | --- | --- |
| E1 | First turn, no session yet | `new_session` on the task's tier | R7 |
| E2 | New task on the same tier as the session | `stay`: the cache is warm | R7 |
| E3 | New task on a different tier, late in a long conversation | `new_session`: nothing to re-read, so no question | R7 |
| E4 | Mid-task turn that wants a higher tier (Opus work on a Sonnet session) | `stay`, effort `high`. Phase 3 switches up only on evidence (a failed check, a repeated correction) | R8 |
| E5 | Mid-task routine turn (a Sonnet bug fix on an Opus session) | `stay`, effort `low` ("Stay, adjust effort if needed"). Phase 3 switches down after a routine stretch | R8 |
| E6 | Mid-task commit message on an Opus session | `delegate` to helper on Haiku; `session_model` stays Opus at `medium` | R10, R14 |
| E7 | Mid-task codebase question on an Opus session | `delegate` to scout on Sonnet | R10 |
| E8 | Mid-task risky change (auth) on a Sonnet session | `switch` to Opus: the floor beats stay-put. `ask` if the re-read passes `ask_above_tokens` | R5, R9 |
| E9 | Upward switch late in a long conversation | `switch` with `ask`; the reason gives the re-read size | R9 |
| E10 | Upward switch early in a conversation | `switch` without `ask`: early switches are nearly free | R9 |
| E11 | Fable requested in the middle of a task | `switch` to Fable, `ask` if the re-read is large; the reason notes it counts against the Team plan. Later turns of the task stay on Fable while `requested` holds | R3, R4, R9 |
| E12 | Fable requested at a task boundary | `new_session` on Fable: nothing to re-read, no question | R4, R7 |
| E13 | Fable requested but not in `allowed_models` | The request is ignored; the normal tier is used and the reason says why | R4, R6 |
| E14 | Developer asks for Haiku on a migration | Opus: the floor wins over the request; the reason says so | R4, R5 |
| E15 | Classifier unsure, mid-task | Sent as typed; `tier_hint` is the session's model, so `stay` at base effort. A risky change below the floor still switches up | R2, R5, R9 |
| E16 | Classifier unsure on the first turn | The pipeline passes `default_tier` as `tier_hint`; `new_session` on it | R2, R7 |
| E17 | A `tier_hint` of Fable that nobody asked for | Opus | R3 |
| E18 | Chosen tier not allowed (Sonnet work, `allowed_models = ["haiku", "opus"]`) | Opus: up first, so quality never drops quietly | R6 |
| E19 | Risky work, Opus not allowed, Fable allowed | Fable with `ask`: the floor needs it, and Fable needs the developer's yes | R3, R5, R6 |
| E20 | Risky work and no allowed model at Opus or above | The highest allowed model with `ask`; the reason names the gap, also on a forced mid-task switch | R5, R6, R9 |
| E21 | The session's model was removed from `allowed_models` mid-task | `switch` to the task's allowed tier. If that is below the risk floor, `ask`, and the reason says both that the model is no longer allowed and the gap | R6, R9 |
| E22 | A question about a risky topic ("explain how our auth works") with no second job, typed or not | No floor: an answer changes nothing, even with `risk_high` and the security domain. A question whose second job is security or migration is E39 | R5 |
| E23 | Side job that needs only the main job's result (migration + commit message) | Main on Opus; side `delegate` to helper on Haiku, `after_main: true` | R11 |
| E24 | Side job that is independent (feature + summarise yesterday's logs) | Helper on Haiku, `after_main: false`, only when `relation` is `independent` | R11 |
| E25 | Side job that needs the main job's full context (fix + a test for it) | One brief when `relation` is `same_brief`. The router no longer assumes it for tests: a tests job marked `after_main` goes to builder after the main job | R11 |
| E26 | Both jobs on the same tier | One brief | R11 |
| E27 | Side job that is itself risky (high-risk migration + a CI change) | The floor lifts it to Opus, the main job's tier, so one brief | R5, R11 |
| E28 | Side job whose tier is not allowed (Haiku excluded) | It would need the helper on Sonnet, but the helper is pinned to Haiku, so one brief | R6, R11 |
| E29 | A side job on a lower tier | Never a main-session switch: the side route is always `delegate` | R11 |
| E30 | An effort level the model does not accept | The highest accepted level at or below it, as Claude Code does | R12 |
| E31 | A model whose effort levels are unknown | Cannot happen for the four tiers; the levels table is keyed by `Tier`, so a new tier does not compile until its levels are listed. Passing no `--effort` would need `Route.effort` to allow null (outside this module) | R12 |
| E32 | Organisation effort cap (`maxEffortLevel`) below the chosen level | Not modelled: Claude Code runs at the cap. Phase 1 never picks above `high` | R12 |
| E33 | Flip-flopping between models | Cannot come from the router in Phase 1: mid-task switches happen only on request, the floor (always up) or a disallowed model | R8, R9 |
| E34 | `context_tokens` unknown (0, NaN or missing) on an upward switch | Treated as large: `ask`, and the reason says the size is unknown | R9 |
| E35 | High-risk housekeeping command mid-task on a Fable session | The floor makes it Opus; the helper is pinned to Haiku, so no delegate: `stay` on Fable at `medium` | R5, R8, R10 |
| E36 | A delegated main job (codebase question to scout) with a writing side job, on an Opus session | Side compared with the session's Opus: builder on Sonnet after the main job; `session_model` stays Opus | R10, R11 |
| E37 | DevOps or infra change below high risk | Its tier hint (Sonnet); at high risk (production config), Opus | R5 |
| E38 | A low-tier main job (housekeeping, codebase question) with a security or migration second job, on no session, a Haiku session or a Sonnet session | The second job's floor lifts the session to Opus: `new_session` or `switch` (`ask` when the re-read passes `ask_above_tokens`, as E8), no side route, one brief. The main job is never delegated below the floor (on an Opus session it stays). With no allowed model at Opus, the highest allowed with `ask` (R6) | R5, R6, R9, R11 |
| E39 | A codebase or concept question (or a question workflow with no type) whose second job is security or migration | Opus, because of the second job, whatever its relation. The router cannot tell a real fix from a question about it, so it errs on the safe side | R5 |
| E40 | `task_type` null (no reliable type yet, which is every prompt until ADR-0010 step 5) | `tier_hint` as given; no delegation of the main job; reasons name the workflow ("diagnose task", "decide plan task"). Floors, effort steps and side jobs work as with a type | R1, R5, R8, R10 |
| E41 | Workflow `unknown` (the pipeline sends those as typed, so it should not reach the router) | Treated as no type, even if `task_type` is set: no delegation, no floor from the type; the reason says "unknown task" | R1, R5, R10 |

## What Phase 3 adds, and where

- `switchCost()` returns 0 now. Phase 3 prices the re-read from measured cache data in the decision log.
- `placeMain()` holds the stay, switch, delegate and new-session branches. Phase 3 adds evidence (failed checks,
  repeated corrections: effort first, then the model), the routine-stretch switch down, and new optional
  `session` fields for them.
- Budget caps (`TurnRequest.max_budget_usd`) and family fallback when a plan limit is hit (checklist 8.9) are Phase 3.
