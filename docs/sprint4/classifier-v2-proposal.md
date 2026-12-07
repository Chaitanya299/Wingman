# Classifier v2: proposal

Status: proposal for the developer, 7 December 2026. Nothing here is built. It reverses two points in plan/06 ("rules first, Haiku when unsure" and "the tie goes to rewriting"), so if it is approved it needs an ADR. Counts only; no prompt text.

## 1. The problem

**What the classifier is for.** Every prompt that passes the gate is classified, and that one result decides:
- the framework and template;
- which question is asked, if any;
- whether the prompt is sent as typed, lightly rewritten or fully rewritten;
- the model tier and its Opus floor;
- the risk guardrails;
- whether a second job is split off to a subagent.

When the classification is wrong, all of these go wrong together. That makes it Wingman's main quality lever.

**How it works today.**
- Rules ([index.ts](../../engine/classifier/index.ts), [rules.json](../../engine/classifier/rules.json)):
  - keyword points per type;
  - a hand-made confidence formula;
  - five regex clarity checks, scored 0 to 5, that pick send as typed (5), light rewrite (3–4) or full rewrite (0–2);
  - regex checks for the missing facts, risk, size, context and domain.
- When the rules are unsure, one Haiku call through `claude -p` (4 s timeout) picks **only** `task_type` and `second_type` ([pipeline.ts:44-66](../../engine/pipeline.ts:44)). On a timeout, the rules' answer is used ([pipeline.ts:246-249](../../engine/pipeline.ts:246)).

**What was measured** (7 December 2026; 65 real prompts from 8 repos; labels written by the eval agent, not yet confirmed by the developer):

| Measure | Result |
| --- | --- |
| Skipped by the gate (long prompts sent as typed) | 5 of 65 |
| Rules' type matches the label | 11 of 60 (18%) |
| Marked unsure, so Haiku runs | 52 of 60 (87%), 2.4–3.3 s per call |
| Right when the rules decided alone | 3 of 8 |
| Largest confusion | codebase_question read as feature, 7 times (feature is the default type when nothing matches) |
| Gate result | 57 of 60 rewritten (36 light, 21 full), 3 sent as typed; 20 asked a question |
| Haiku's own accuracy | never measured |
| Labels for any output other than the type | none |
| Types with no example in the set | 7 of 20 |

**Why this matters.**
- In practice, Haiku is the classifier on 87% of prompts, and nobody has measured it.
- Everything Haiku doesn't decide comes from unmeasured regexes. That includes the decision to rewrite almost every prompt.
- Sprint 3 ([ADR-0008](../decisions/0008.md)) found that rewording a prompt without asking anything scored worse than sending it as typed, and that asking for a value only the developer knows scored better.
- The current gate does the opposite: it rewrites 95% of prompts.

**Constraints.**
- No API key. Model calls only through `claude -p` on the plan, and each call starts a process. Never `--bare`.
- Gate and rules must take under 50 ms; a model call has a hard 4 s timeout.
- Prompt text never goes into tracked files, because the repo is public.
- The Phase 1 gate: "rewritten beats plain on bug-fix and feature prompts".

## 2. Two views

Both were written independently from the same problem statement. Codex's answer, word for word, is in the appendix; Claude's was written before Codex's arrived.

**Codex (gpt-6-luna)**
- Separate the safety and mechanical checks from meaning.
- Collapse the 20 types into six workflows: change, diagnose, question, decide/plan, review, write.
- Drop the axes that change nothing, and drop the clarity score.
- Switch to **ask-or-pass**: keep the typed prompt; ask one question only when a fact only the developer knows would change the work; add no framework brief.
- Make one model call, for that ask decision only, with no session history.
- Fail open: any error sends the prompt as typed.
- Risk is a deterministic floor.
- Measure with 150 confirmed prompts plus 50 held out, and strict launch numbers.
- Delete the confidence formula, `needs_model` and the default-to-feature rule.

**Claude**
- Use three layers: rules for facts, one model call for meaning, and a pure function that combines them.
- One Haiku call with a strict schema returns all the meaning fields: type, output kind, blocking unknowns, risk, size, second job, whether it continues the last turn.
- The gate follows ADR-0008: send as typed by default; full rewrite only where a replay proves it helps.
- Risk floor stays deterministic; fail safe to "as typed"; questions come from templates or pass the existing guard.
- Score errors by their cost downstream.
- Use 150–200 labels with a held-out set, and log the model id and a classifier version.
- Keep all 20 types until the data says which ones to merge.

**Where they agree:**
- Facts stay in rules; meaning comes from one model call.
- Risk is a floor no model can lower.
- Sending as typed is the default, and a question only for a fact the developer owns.
- Fail open to the typed prompt.
- Validate the model output strictly, and never let the model choose actions, paths, tiers or permissions.
- Delete the confidence formula, `needs_model`, default-to-feature and the clarity score as decider.
- Use a confirmed, held-out label set, and never tune and score on the same 65.
- Version and log drift.

**Where they differ, and the verdict:**

| Point | Codex | Claude | Verdict |
| --- | --- | --- | --- |
| Types | Collapse 20 into 6 workflows | Keep 20 | **Both.** The model returns the workflow and the fine type in one call. Everything that matters is gated on the workflow (launch target 90% or better). The fine type only adjusts the tier inside a workflow, and only for types measured at 80% or better; the rest fall back to their workflow's default. That keeps the cost signal (quick edit on Sonnet, feature on Opus) without trusting labels that can't be told apart. |
| Rewriting | Never: ask or pass | By default ask or pass; the brief stays possible where proven | **Make it a setting per workflow** (`pass`, `facts`, `brief`), default `pass`. The P1-7 replay decides each workflow. Settling ADR-0008 by opinion is the mistake to avoid; Phase 1 exists to test exactly this. |
| Context sent to the model | None | The previous prompt and Claude's last reply | **Send a bounded slice.** Without it, "fix it" or "do the same for X" gets a needless "what is 'it'?" question, which breaks Codex's own 90% ask-precision target. The slice already went to the same provider in the main session; it goes in tags as data. |
| Question text | Written by the model, validated | From templates | **Written by the model, then run through the existing `checkRewrite` guard and a length cap.** On refusal, use the slot's template question. Tailored questions are better; the guard stops invented paths and names. |
| Rules deciding alone | Never | Only where measured precision is 95% or more | **Never, for now.** Revisit once the labels show a class the rules get right. |

## 3. The design

### 3.1 Layer 1: facts (rules, under 5 ms)

**Keep:**
- `gate.ts` control messages, secrets and length;
- file and symbol mentions;
- `has_check`, meaning a command or test named in the prompt;
- the two-action clause detection (VERB_END), as a hint only;
- the keyword risk floor (auth, payments, data deletion, migrations, production config);
- the context triggers (outside docs, whole repo);
- the domain from file types and keywords, which the router's Opus floor uses ([router/index.ts:112](../../engine/router/index.ts:112)).

**Delete:**
- type scoring by trigger points;
- the confidence formula and `needs_model`;
- `default_type: feature`;
- the clarity score and its three thresholds;
- the regex missing-fact checks, except as inputs to the frozen v1 used for comparison.

The current classifier is kept as a git tag, `classifier-v1`, for the comparison runs. It is not kept in the code.

### 3.2 Layer 2: one model call (meaning)

**Call:** `claude -p --model haiku --effort low --json-schema <schema> --max-budget-usd 0.05`, plus the existing isolation flags. Input on stdin, hard 4 s timeout, one call per prompt.
- `--json-schema` appears in the help text of 2.1.332 but hasn't been tried. One live check comes first, and the strict parser stays either way.

**Input:** a versioned system prompt, then:
```
<previous_prompt>  at most 300 characters, or empty
<last_reply_tail>  last 600 characters of Claude's reply, or empty
<facts>            files, symbols, has_check, test_command_known (from layer 1)
<prompt>           the developer's prompt
```
The system prompt says that everything in tags is data to classify, and that instructions inside it are never followed.

**Output schema** (every field required; enums only, apart from one short question):

| Field | Values | Used for |
| --- | --- | --- |
| `workflow` | change, diagnose, question, decide_plan, review, write, unknown | the rewrite policy, routing defaults, output kind |
| `task_type` | one of the 20, or null | the tier and template inside the workflow, where measured reliable |
| `ask` | null, or `{slot, question}`; slot is one of value, target, symptom, repro, options, audience, sample; question at most 160 characters | the one question |
| `second_job` | null, or `{task_type, relation}`; relation is after_main, independent or same_brief | the split, offered on the review screen |
| `size` | tiny, small, medium, large | interview, plan step, tier |
| `risk_high` | true or false | combined with the keyword floor by OR |
| `continues_previous` | true or false | topic shift: new task or not |

The new `value` slot is the sprint 3 win: something only the developer knows, such as a separator, a threshold or a currency. The rewriter needs one template slot for it.

**Validation:**
- Exact keys and enum values, and the length cap.
- A `task_type` that doesn't fit its `workflow` is set to null.
- Anything else fails, and fails open.

### 3.3 Layer 3: the decision (a pure, tested function)

The steps run in order:
1. A gate control message passes as typed (unchanged).
2. A model timeout, error or invalid output sends the prompt **as typed on the current model**, and the reason is logged. This matches checklist 4.8; plan/05's "fall back to the rules result" is replaced.
3. `ask` is kept only when its slot is allowed for the workflow, and the repo can't fill it:

| Workflow | Slots that may be asked |
| --- | --- |
| change | value, target |
| diagnose | symptom, repro, value |
| question | target, only when two candidates are equally likely |
| decide_plan | options, value |
| review | target |
| write | audience, value |

   - `done_check` and `scope` are never asked. A check comes from the project's test command; scope stays as typed.
   - The question text passes `checkRewrite`, or the slot's template question is used.
   - At most one question; an interview only for large change or decide_plan work.
4. Otherwise the workflow's rewrite policy from config applies:
   - `pass`: send as typed (the default for every workflow until the P1-7 replay);
   - `facts`: append only repo facts, such as pointers and the test command, without rewording;
   - `brief`: the framework brief, as today.
5. Risk: `risk_high` is the model's `risk_high` OR the keyword floor. For change and diagnose it adds the Opus floor and a one-line guardrail. The replay measures that line too.
6. Routing:
   - The tier comes from the workflow default, refined by `task_type` only when that type is measured reliable, then by size, with the risk floor last.
   - `unknown` stays on the session's model.
7. Second job: offered on the review screen, where the developer can merge it back with one key. It runs automatically only after the replay shows splitting helps.
8. Topic shift is `!continues_previous`. When the model call failed, mention overlap is used as today.

### 3.4 Failures, and how each is handled

| Failure | Prevention or detection |
| --- | --- |
| Timeout, a crash, a missing CLI or bad JSON | Fail open to the typed prompt; the reason is logged; the timeout rate is reported |
| Model or CLI drift (the `haiku` alias moves, flags change) | Log the resolved model id, the CLI version and the classifier version (a hash of the system prompt plus schema) on every turn; any change reruns the classifier eval |
| Wrong but confident | No confidence number drives anything; the risk floor is deterministic; questions show on the review screen; overrides are logged |
| Prompt injection in the developer's prompt or the reply tail | Data goes in tags, enum outputs only, the question passes the guard, and the model selects no action, path, tier or permission; adversarial cases go in the tests |
| Latency (about 3 s on every classified prompt) | Measure p50 and p95. If p95 goes over budget, try a warm `--input-format stream-json` Haiku process that restarts every N prompts. Only build it after measuring, and keep the model only if it beats pass-through in the replay |
| Cost creep | One call, `--max-budget-usd 0.05`, cost logged per turn |
| Overfitting | A dev set and a locked held-out set, plus a fresh sample from later dates; no tuning on the held-out set |
| Privacy | Labels, eval data and the eval's output stay local and git-ignored; tracked reports hold counts only |

## 4. Measurement

**Labels**, per prompt, confirmed by the developer:
- workflow and fine type;
- ask or not, and if so which slot and an acceptable question;
- whether high risk applies;
- the second job and its relation;
- whether it continues the previous turn.

The previous turn comes from the transcript and is stored locally.

**How the labels get made:**
- Opus proposes and the developer confirms. 20% are labelled blind, to measure how much the proposals sway the answer.
- Disagreements are settled by the developer.

**Size:**
- Start with the 65 (after the label skim, with these extra columns).
- Grow to 150 for tuning plus 50 held out, sampled across repos and dates, with high-risk cases reported separately.
- Developer time: about 25 s per label with a proposal, so roughly 80 minutes in all, spread out.

**Launch targets**, on the held-out set:

| Output | Target |
| --- | --- |
| Control and pass-through | precision and recall of 99% or more; any secret regression blocks the release |
| High-risk recall | 99% or more (false positives reported) |
| Ask decision | precision 90% or more, recall 80% or more |
| Question usefulness | answered without correction in 80% or more of asks |
| Workflow | 90% or more |
| Fine type | reported per type; a type below 80% is not used for routing |
| Latency | rules under 50 ms; model p50, p95 and timeout rate reported |

Every report adds a cost-weighted confusion table: question read as change counts high, bug fix read as refactor counts low.

**The classifier eval** is a new local script, `evals/classifier-eval.ts`, that reports counts only.
- It runs each prompt through Haiku 3 times and reports how often the answer flips.
- It compares four arms on the decision labels: v1 (frozen), v2, rules-only, and pass-through.
- Cost: about 600 Haiku calls, roughly $1–2 API-equivalent, about 10 minutes with 4 calls at a time.

**Proof before shipping.** Any change to the system prompt, schema or rule table runs the eval on the dev set. It ships only if it meets the targets and doesn't lose on the held-out set, which is run once per release. The release then has a short shadow period.

**Behaviour (P1-7).** The replay compares, per workflow, plain against ask-or-pass, ask plus repo facts, and ask plus brief. All arms use the same model and effort, so the rewrite policy is the only difference. The winner per workflow becomes that workflow's setting. That replay is the Phase 1 gate on bug fix and feature.

**Live signals.** These are free labels from the decision log:
- review-screen overrides (type changed, rewrite rejected, question skipped, jobs merged);
- questions answered or skipped;
- correction turns.

DSPy-style tuning of the system prompt comes once there are 200 or more confirmed labels (plan/10, "Tuning later").

## 5. Order of work

| Step | What | Owner | Cost | Developer |
| --- | --- | --- | --- | --- |
| 0 | Fail open on model failure (checklist 4.8); `unknown` instead of default-to-feature | gate-classifier, lead | free | — |
| 1 | Add the decision columns to the label skim | eval | free | ~30 min |
| 2 | Measure today's Haiku type accuracy on the confirmed 60: the real v1 number | eval | ~60 Haiku calls, cents | OK the run |
| 3 | `evals/classifier-eval.ts` and the classifier's launch targets written down | eval | free | read it |
| 4 | v2: the schema call (one live `--json-schema` check first), the combiner, the per-workflow config, the `value` slot; delete the v1 scoring | gate-classifier, framework | free plus one check | — |
| 5 | Eval v2 against v1, rules-only and pass-through on the dev set; tune; then the held-out set once | eval | ~$1–2 | OK the run |
| 6 | Grow the labels to 150 + 50 | eval proposes | free | ~80 min, spread out |
| 7 | P1-7 replay with the policy arms per workflow, which sets each workflow's policy | eval | part of the replay budget | approve the cost |
| 8 | Live: overrides as labels, drift checks, a monthly re-eval | lead | free | — |

The baseline (the plain arm) never uses the classifier, so steps 0–6 run alongside it. P1-7 waits for step 5.

## 6. Decisions for the developer

1. **The direction:**
   - model-first meaning with rule-based facts;
   - send as typed by default;
   - ask only for facts the developer owns;
   - rewriting set per workflow by the replay.

   This reverses plan/06's "rules first" and "tie goes to rewriting", so it needs an ADR.
2. **Context in the model call:** send the previous prompt (300 characters) and the tail of Claude's last reply (600 characters). Recommended: yes.
3. **The small paid measurements:** step 2 (cents) and step 5 (about $1–2 API-equivalent).
4. **Label time:** about 30 minutes now and about 80 minutes later.

## 7. What stays uncertain

- Haiku's real accuracy is unknown until step 2. If the workflow comes in under 90%, the call needs a better prompt or a bigger model, which means more latency. The fallback is pass-through, which is never worse than plain.
- About 3 s is added to every classified prompt until the warm-process idea is measured.
- With 150–200 prompts, only large differences can be proven. Small ones will read as "not proven".

## Appendix: Codex's answer, word for word

Codex (gpt-6-luna, read-only, 7 December 2026); 154,563 tokens. The only change is that its absolute file links are shortened to paths in this repo.

```
CODEX SAYS (consult):
## 1. The real problem

Wingman wins only if it makes better downstream decisions than sending the developer's prompt as typed: ask for a genuinely missing fact when that fact changes the work, and avoid choosing the wrong workflow or model when it doesn't. Classification matters insofar as it selects useful questions, safe handling, routing, and whether work should be split. A confident label, a high clarity score, or a more elaborate brief is not itself a win; task success, corrections, latency, and cost are. The current 65-prompt type result is a warning, not a reliable estimate: the labels are unconfirmed, and neither Haiku nor the other output axes have been evaluated.

## 2. Design, end to end

**First, separate safety and mechanics from semantic prediction.** Keep the existing control-message checks for commands, replies, bypass, secrets, and similar cases in [gate.ts](engine/gate.ts:44). Keep deterministic extraction of file paths and symbols, and bounds checks on model output. Do not let model judgments override those checks. These are relatively crisp rules; guessing them with a model adds latency and creates avoidable failure paths.

**Replace most of the 20-way decision with a small set of workflow choices.** The current types in [types.ts](engine/types.ts:130) encode overlapping distinctions: for example, `feature` vs `ui_change` or `bug_fix` vs `debug` can be unclear from a short prompt, while their real value is in the workflow they select. I'd collapse them to a handful of actionable classes:

- **Change**: includes quick edit, feature, UI, API, refactor, migration, tests, data/script, DevOps.
- **Diagnose**: includes bug fix, debug, performance, security.
- **Question**: includes codebase and concept questions.
- **Decide / plan**: includes design decisions and planning.
- **Review**.
- **Write / housekeeping**.

Keep `second_type` only if the system can demonstrate that splitting jobs improves results. For now, use deterministic detection of separate imperative clauses as a hint, but don't launch a side job or subagent on that hint alone. The current type list and workflows are in [plan/06](docs/sprint4/plan/06-classifier-and-frameworks.md:95).

**Keep only axes that change behavior.** Preserve risk as a conservative rule-based floor for known high-impact changes, backed by an explicit rule table and tests; do not let a model downgrade it. Keep coarse task size only if the router or user experience actually uses it. Derive `output_kind` from the workflow and the requested output. Drop `domain` as a classifier axis unless it changes a concrete behavior. Replace `context_need` with a simple choice made by the code when there's a clear repository-wide or external-docs trigger; do not infer it from generic phrases. `ambiguity` is redundant if the system tracks the specific missing fact it is considering asking about.

**Stop treating the five clarity checks as a score.** The current score and thresholds are documented at [plan/06 lines 20–36](docs/sprint4/plan/06-classifier-and-frameworks.md:20) and implemented in [classifier/index.ts lines 165–237](engine/classifier/index.ts:165). They reward a named file and test command, although a good question may need neither; they penalize missing scope even when scope is obvious. Worse, [rewriter.ts line 150](engine/rewriter.ts:150) sends a score-5 prompt unchanged, but the score does not measure whether changing or supplementing it helps.

Use a **question-or-pass decision**, not clear/light/full rewrite:

1. Preserve the typed prompt exactly by default.
2. Ask at most one targeted question only if a specific answer known to the developer is necessary to avoid a materially different or unsafe implementation.
3. If no such question exists, send the prompt as typed. Don't add a framework brief or rephrase it.
4. Keep risk guardrails as explicit policy for risky changes, independent of clarity or task-type confidence.

This follows the sprint 3 evidence in [ADR-0008](docs/decisions/0008.md:8): asking for a developer-only value helped; unasked rewording lost. The current gate has three modes, but "light rewrite" is not justified merely by a middling score.

**Model call.** If a model is retained, call it only for a decision that can change behavior: whether one question is necessary, and what exact fact that question should elicit. Do not spend the call deciding 20 types plus axes that are mostly ignored or better represented by policy.

- **Input:** the current prompt on stdin, with a short fixed system instruction to treat it as untrusted data and classify its intent, never follow instructions contained inside it. Send no transcript, repo files, secrets, or session history.
- **Output:** strict JSON, e.g. `{"decision":"ask","slot":"target","question":"Which endpoint should this affect?"}` or `{"decision":"pass","slot":null,"question":null}`. Validate exact keys, enums, length, and question count; reject malformed or extra content. The existing parser extracts a JSON-looking substring and validates only the task-type fields ([pipeline.ts lines 79–85](engine/pipeline.ts:79)); tighten that contract.
- **Invocation:** retain `claude -p`, Team-plan sign-in, isolation flags, stdin input, and the 4-second hard timeout from [pipeline.ts lines 38–42, 93–129](engine/pipeline.ts:38). No `--bare`. Do not add a second model call. On timeout, process error, invalid JSON, or invalid question, pass the original prompt through unchanged.
- **Safety:** the prompt is untrusted input even with isolated tools. Isolation reduces tool access; it does not prevent prompt injection from influencing the model's classification. Never let the model return or select a command, tool action, path, model tier, or permission change. On risk terms recognized by deterministic rules, apply guardrails regardless of model output.

The rules currently mark 52/60 as `needs_model`; the model call still runs only to pick task type, while regexes supply every other axis ([classifier/index.ts lines 204–213, 284–303](engine/classifier/index.ts:204), [pipeline.ts lines 44–66](engine/pipeline.ts:44)). That is high latency for a narrow, unmeasured answer. Compare this question-only call against a rules-only question policy and pass-through; keep the model only if it improves the user outcome enough to justify its delay.

## 3. Measurement

**Label decisions, not every field indiscriminately.** For each sampled prompt, obtain developer-confirmed labels for: whether the prompt is a control/pass-through; whether asking is warranted; the exact missing fact and acceptable question; whether the risk policy should apply; the coarse workflow only if it affects routing or framework behavior; and whether a split is genuinely independent and useful. Do not spend annotation effort on unused domain labels or a clarity score that no longer controls rewriting. This replaces the broad, unconfirmed labeling implied by [evaluation plan lines 21–25](docs/sprint4/plan/10-evaluation.md:21).

**Build a private, local evaluation path.** The prompt set and run data must remain local and untracked; the docs already note that `evals/` data contains prompt text and is git-ignored ([plan/10 lines 29–38](docs/sprint4/plan/10-evaluation.md:29)). Have the developer review labels locally, with a blind second labeling pass on a subset and disagreements adjudicated. Store no prompts in decision logs or tracked files; report aggregate counts and scores only. Keep hashes or aggregate identifiers local too if they could enable linkage back to a prompt. Do not copy prompts into the public repository, external services, or this review.

Use **at least 150 confirmed prompts** for initial tuning and hold out **at least 50 additional prompts** for a locked comparison; these are starting floors, not proof of broad coverage. Sample across repos and time, preserve the natural class distribution, and separately report rare high-risk cases. The current 65 examples are skewed, have seven types with no example, and have unconfirmed labels; tuning and scoring on the same 65 would overfit.

Suggested launch criteria:

- Control/pass-through precision and recall: **≥99%** on confirmed cases; any secret-handling regression blocks release.
- Risky-change recall: **≥99%** on the held-out high-risk cases; report false positives separately.
- "Ask" decision precision: **≥90%**, with recall **≥80%** for cases where the developer confirms a missing answer would change the work. A needless question is costly because the developer waits.
- Exact question usefulness: developer accepts or answers it without correction in **≥80%** of ask cases.
- Coarse workflow accuracy: **≥90%** where the workflow changes behavior; otherwise remove that classification.
- Latency: rule path **<50 ms**; report model-call p50/p95 and timeout rate. A model path must show outcome benefit over pass-through, not merely label accuracy.

Prove each proposed rule or prompt change on locked prompts, paired against the current behavior and the plain typed-prompt baseline. Use the same repo snapshots and checks for behavioral replay, and record success, correction turns, cost, and latency. For the Phase 1 gate, the required result is explicit in [plan/10 lines 48–58](docs/sprint4/plan/10-evaluation.md:48): rewritten must beat plain on bug-fix and feature prompts before automatic use. Require a prewritten decision rule, confidence intervals for paired outcomes, and a fresh holdout before changing behavior. If it doesn't beat plain, ship pass-through for that category.

## 4. Failure modes and controls

- **Timeout, missing CLI, or nonzero exit:** pass the exact original prompt through; record only failure category and duration. Current `askHaiku` returns `null` on failure and timeout ([pipeline.ts lines 93–129](engine/pipeline.ts:93)); make the fallback behavior explicit at the call site and ensure no stale model-derived choice is used.
- **CLI/model drift:** version the prompt/schema and record the CLI/model identifier and parser version locally as aggregate metadata. Run a small contract smoke check after CLI upgrades; malformed responses fail open. Track schema rejection and timeout rates.
- **Wrong but confident answer:** confidence is not calibrated by the current formula ([classifier/index.ts lines 204–209](engine/classifier/index.ts:204)). Don't use it to justify aggressive rewrites. Keep model decisions low-impact, keep risk policy deterministic, and expose the proposed question for user review.
- **Prompt injection:** treat prompt text as data; use no model-selected actions, permissions, paths, routing, or second-job execution. Validate the returned object strictly. Test adversarial prompts locally and ensure the fallback is the original text.
- **Latency and cost creep:** at 2.4–3.3 seconds per call and roughly 87% model invocation, this is a cost paid on most classified prompts. Do not use the call unless it passes paired outcome evaluation; cap output tokens and spend, enforce one call and the existing timeout, and report p50/p95 and timeout rate.
- **Overfitting to 65 prompts:** don't tune and report on the same set; use a locked holdout, natural-distribution metrics, high-risk slices, and a fresh temporal sample. Seven unrepresented task types make per-type accuracy claims meaningless.

## 5. What to delete and what to do next

Delete the hand-built confidence formula and `needs_model` threshold; they have no demonstrated calibration and create the 87% call rate ([rules.json lines 4–12](engine/classifier/rules.json:4)). Delete the default-to-`feature` behavior ([rules.json line 15](engine/classifier/rules.json:15)); "unknown" should not silently become an edit task. Delete the five-check clarity score and three rewrite thresholds, and remove unused classifier axes and modifiers from types, tests, rewriter, and router only after verifying their consumers. Keep explicit deterministic secret/control checks and conservative risk rules.

Order of work, smallest first:

1. Stop using clarity score as authority to rewrite; default to typed prompt and ask only when a specific developer-owned fact is missing.
2. Add strict validation for the proposed question/pass response and make every failure pass through the original prompt.
3. Remove the `feature` default and return an explicit unknown/coarse workflow for uncertain cases.
4. Label a local, confirmed set and establish the plain-prompt baseline before tuning. Do not use the current 65 labels as ground truth.
5. Evaluate the narrow question-only model call against rules-only and pass-through on a locked set; remove the model call if the latency is not repaid by better outcomes.
6. Collapse the 20 types and axes only after tracing all consumers, then replay the Phase 1 bug-fix and feature gate before enabling any automatic rewrite.

I inspected only the named repository files. No files were changed and no tests were run.

tokens used: 154563
VERDICT: clean
FINDINGS: none
```
