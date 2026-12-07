# Phase 1 comparison contract (draft)

Drafted on 7 December 2026, before any baseline or replay run. This is the pre-registration that plan/10 asks for ("the Phase 1 gate's exact numbers are written in `evals/` before the replay runs"), written the way `docs/sprint3/CONTRACT.md` was.

**Status: DRAFT.** Every number marked **PROPOSED** is the developer's to set before the replay. Once they are set, the rule below is applied as written, and the result is reported whichever way it goes.

This file is tracked and the repo is public, so it holds no prompt text: only counts, task types and row ids. The prompts are in `evals/prompts.jsonl`, and all run output is in `evals/runs/`. Both are git-ignored.

## What is compared

All arms use the same 65 prompts, the same repo commits and the same checks.

| Arm | What differs from plain | In the Phase 1 gate |
| --- | --- | --- |
| Plain (the baseline) | Nothing: each prompt is sent as typed | Yes |
| Rewritten | The prompt goes through Wingman's gate, classifier and rewriter before it is sent | Yes |
| Rewritten with routing | As rewritten, plus the router picks the model and effort | No. It is a separate arm, reported for information only, so that a result can tell whether the rewrite or the model switch helped. |

**Plain** uses `claude-opus-5-5` at `xhigh`, with replay.ts's flags:

- acceptEdits;
- `--setting-sources project`, `--strict-mcp-config` and `--no-session-persistence`;
- one `--settings` per row, which turns off the plugins the project's settings enable and excludes the home folder's CLAUDE.md;
- auto memory off;
- the deny list, including the 12 tools that act outside the run.

Task stays allowed (the developer, 7 December 2026: "Keep Task").

**Rewritten** keeps all of the following identical to plain:

- model, effort, permissions, settings, deny list and allowed tools per row;
- the Claude Code version (`claude_version` in each run folder's meta.json; 2.1.332 on 7 December 2026);
- the claude arguments recorded in meta.json.

Only the text sent on stdin changes, so the rewrite is the only difference.

- **Across arms**, these must match: model, effort, `claude_version`, the claude arguments, `jobs`, `prompts_hash` and `cases_hash` (all in each run folder's meta.json). The Phase 1 replay (P1-7) refuses to compare arms that differ in any of them.
- `harness_hash` is compared **within an arm** only, by `--summarize`, because P1-7 has to edit replay.ts to add its arm.
  - Across arms, the lead reads the replay.ts diff between the two harness hashes.
  - If the diff changes how a run is executed (the claude arguments, the row settings, the run environment, the checks or the budgets), the plain arm is rerun on the new harness before the arms are compared.
- Wingman's own model calls outside the main session are added to the rewritten arm's cost: the classifier or rewriter Haiku call, and a pre-call scout if one is ever built. Otherwise a saving could hide the enhancer's own cost. **PROPOSED.**
  - Subagents inside the main session, such as the plan's scout subagent, are already in each run's `total_cost_usd`, so they are not added again.
  - The decision log does not keep the Haiku call's cost yet. Recording it is a P1-7 prerequisite (Part A, below).
- Prompts that the gate passes through as typed stay in the rewritten arm. They are counted and reported.

## The set, and what a conclusion can cover

The set has 65 prompts from 8 repos, covering 13 of the 20 task types.

| Task type | Rows |
| --- | --- |
| codebase_question | 20 |
| bug_fix | 12 |
| feature | 9 |
| writing | 4 |
| security, concept_question, design_decision, planning | 3 each |
| quick_edit, refactor, housekeeping | 2 each |
| ui_change, devops_config | 1 each |

**Bug fixes and features: 21 rows.**

- bug_fix: armor-5ef819df97, armor-60d25ae9ab, fullstack-474fdee518, orient-1190632935, orient-45f8407f02, orient-6d3b0f4cfb, orient-8d4e9987e3, orient-9a55f43c2d, orient-c2bda2d52c, orient-f52628bbc6, portfolio-b27c22a0f5, portfolio-dd4970bb20.
- feature: armor-a1b69215c7, armor-f41433c165, jobcrawler-09aa46996c, jobcrawler-852098357a, orient-22b0e158a8, orient-3d59e024bf, orient-bba37715b0, portfolio-56c6f3c540, portfolio-911b1a1d10.

These 21 rows come from 5 repos: orient 10, PR-Review-Tool 4, portfolio 4, the job crawler 2 and full-stack 1. None is on Jarvis. Ten of the 21 come from one repo, so a result on them leans on orient.

Conclusions cover only the 13 task types in the set. Seven types have no rows, and the result says nothing about them: performance, debug, api_integration, migration, tests, code_review and data_script.

## Metrics

Each metric is reported per arm, per run, and paired per prompt. Every figure shows its denominator.

- **Verified success.** A run succeeds when its check passes.
  - A prompt's success is its passes divided by its valid runs (0 to 3).
  - Each report shows how many prompts and how many valid runs each figure rests on.
- **Cost per completed task.** Total cost divided by the number of runs that passed, per arm. In the rewritten arm this includes Wingman's own calls outside the main session (**PROPOSED**, above).
- **Exclusions.** Each report lists them by row id and reason.
  - Rows that did not run: status `budget`, `limit`, `setup_error` or `interrupted`.
  - Flaky checks: a check whose result flips and stays flaky after re-runs.
  - A row whose main session ran on another model (`off_model`): its whole pass is rerun. Single rows are never replaced, because `--summarize` combines only passes with the same row ids. **PROPOSED.**
- **Paired per-prompt results.** One line per prompt id with plain's mean, rewritten's mean and the difference. It is written to the git-ignored run output; only ids and numbers appear in tracked reports. These results, Δ and its range are computed by P1-7's comparison step, which is not built yet. replay.ts reports per run only.
- **Also reported, not in the gate:** turns, start-up time, wall time, cache read and write tokens, and rows that ended on a question (`asked`).
- **Correction turns are not measured by the replay.**
  - The replay sends one prompt per headless run, with no follow-up prompt, so it has nothing to count corrections in.
  - They are deferred to live use. Wingman's decision log counts the follow-up prompts that fix or redirect, and plan/10's rollout already requires "Live correction turns do not rise" before a task type goes automatic.
  - The Phase 1 result makes no claim about correction turns. **PROPOSED.**

## The Phase 1 gate

Plan/11: "Inside latency and size budgets; rewritten beats plain on at least bug-fix and feature prompts". The gate passes only when part A and part B both pass.

### Part A: budgets

The targets are plan/05's, measured from the decision log over every rewritten-arm run (**PROPOSED**):

- gate and rules: 95th percentile under 50 ms;
- classifier or rewrite call: at most 5% of classified prompts hit the 4 s hard timeout (**PROPOSED**). A 95th-percentile line could not fail, because the call is cut off at 4 s. Errors and rule fallbacks are counted and reported;
- brief size: median at or under 1,200 characters, and no brief over 4,000.

**P1-7 prerequisites.** Today's decision log cannot give these figures:

- It keeps one `enhancer_latency_ms` for the whole of `prepare()`, so gate-and-rules time cannot be split from the Haiku call.
- It does not record whether the Haiku call timed out or failed, or what it cost.
- It gives brief size only through `rewritten_text`, which is empty with `--no-text`.

Before the replay, the log must record:

- the Haiku call's time;
- its outcome: ok, timeout or error;
- its cost;
- the sent text's length, even with `--no-text`;
- gate-and-rules time on its own.

Until it does, Part A cannot be judged, and the gate cannot pass.

### Part B: success

**Method.** This is sprint 3's paired comparison (`paired()` in `prompt-enhancer/evals/fair.py`).

- For each prompt, take rewritten's mean success over its valid runs, minus plain's.
- Δ is the mean of those differences over prompts, with a paired-t 95% range.
- P1-7's comparison step computes these from both arms' runs.jsonl. It is not built yet.
- A prompt needs at least 2 valid runs in each arm, or it is excluded and listed. **PROPOSED.**
- Prompts that fail every run in both arms are dropped, as in sprint 3, and their count is reported.
- Δ is reported over the 21 bug_fix and feature prompts, over bug_fix alone, over feature alone, over all prompts, and by task type.

**Outcomes:**

1. **BEATS.** The gate's success part passes when all of these hold:
   - over the 21 bug_fix and feature prompts, Δ ≥ +0.10 (**PROPOSED**) and the whole 95% range is above 0;
   - over bug_fix alone and over feature alone, Δ ≥ 0 as a point estimate (**PROPOSED**). With about 10 rows each, these are guards, not tests;
   - over all prompts, Δ ≥ 0 as a point estimate (**PROPOSED**), so the rewrite does not pay for its win with the other task types;
   - for the 21 bug_fix and feature prompts, rewritten's cost per completed task is at most 1.10 × plain's (**PROPOSED**).
2. **CLEARLY WORSE.** Over the 21, or over all prompts, Δ ≤ −0.05 (**PROPOSED**) and the whole range is below 0. Then study the losing prompts before more is built. Plan/11 says the later phases should be reconsidered if Phase 1 cannot beat the baseline.
3. **NOT PROVEN.** Anything else. The next step is more prompts or more runs, and the developer chooses which.

**What the thresholds mean in practice.**

- Sprint 3's contract worked out a 95% half-width of about ±0.14 on 20 cases of a 0-to-1 score, from sprint 2's spread (`docs/sprint3/CONTRACT.md`). A pass or fail success averaged over 3 runs spreads more, so on 21 prompts the range is likely wider.
- After the baseline's third pass, the lead computes a lower bound for the half-width from the baseline's run-to-run spread and adds it here, before the replay. **PROPOSED.**
- If that bound is above ±0.20, the developer decides whether to add prompts or runs before the replay.
- Real effects smaller than the half-width will read as NOT PROVEN.

## Questions Wingman asks during a replay

Open, for P1-7. Wingman's gate can ask the developer a question before rewriting, and in a replay nobody is there to answer. It is not decided who answers: nobody (send the prompt as typed), a fake developer answering from a hidden intent as sprint 3's `hooks/simuser.js` did, or something else. It is not designed here. The rewritten arm cannot run until it is decided.

## Known limits

These inputs are outside all three hashes and outside the repo snapshot, so a change to them goes undetected:

- **Copied from the main checkout.** The setup of 2 rows (portfolio-b27c22a0f5, fullstack-474fdee518) copies the git-ignored `node_modules` from the repo's main checkout, and 1 row (jobcrawler-09aa46996c) copies its `.venv`. `--snapshot` does not cover ignored files.
- **Jarvis's venv.** The 12 Jarvis rows may run tests with `~/jarvis/.venv/bin/python`, which is pre-approved.
- **Interpreters on PATH.** `node`, `python3` and the other tools the checks start are not recorded.

The run procedure below adds a manual step for the interpreters.

## Run procedure

The baseline runs this way, and the replay arms follow the same steps.

1. Take a `--snapshot` of every row's repo: `bun run evals/replay.ts --snapshot > evals/runs/<name>-snap-0.txt`.
   - Before each pass, the lead also records `node --version`, `python3 --version` and `~/jarvis/.venv/bin/python --version` in that pass's notes. Any difference between passes is reported to the developer.
2. Run pass 1 alone:

   ```
   bun run evals/replay.ts --runs 1 -j 1 --max-cost-usd <cap> --out evals/runs/<name>-p1
   ```

   - The developer approves the cap first. **PROPOSED:** $110, the top of the lead's estimate of $22 to $110 per pass (API-equivalent, plan usage).
   - The run uses `-j 1`, so start-up times can be compared.
3. Take another `--snapshot`. The lead compares it with step 1.
4. The lead reports pass 1's real cost and time to the developer.
   - Passes 2 and 3 run only after the developer's yes.
   - Each pass uses `--runs 1` and its own `--out`.
   - Each pass's cap is recalculated from pass 1's real cost. **PROPOSED:** 1.5 × pass 1's real total.
5. Take a `--snapshot` after the last pass. Then run `bun run evals/replay.ts --summarize evals/runs/<name>-p1 evals/runs/<name>-p2 evals/runs/<name>-p3 --out evals/runs/<name>`.

**Phase 0 gate.** Plan/11 requires that the baseline be "repeatable across three runs". **PROPOSED** meaning:

- the success rate's spread over the three passes (max − min) is at most 0.10;
- cost per completed task's spread is at most 25% of its median.

## Stop conditions

- **Repo snapshot changed.** Any change to HEAD, worktrees, refs, stashes or status stops the baseline until the developer decides. Nothing left behind is removed without the developer's yes.
- **Usage limit.** A usage-limit stop (rows with status `limit`, exit code 3) stops the baseline too. The stopped pass is later rerun whole; it is never resumed and combined.
- **Version changed.** Runs with a different `claude_version` are not combined, and `--summarize` refuses them. That covers a pass whose rows report another version in their init event, which happens when Claude Code updates mid-pass. Rerun those passes whole, on one version.
  - `--summarize` also refuses:
    - passes that differ in model, effort, claude arguments or `-j`;
    - passes that differ in the prompt file, the cases folder or the harness code (each recorded as a hash in meta.json);
    - the same pass given twice;
    - a pass where no row with a result reports a version, because the mid-pass check could not run.
- **Harness changed between arms.** A different `harness_hash` between the plain and rewritten arms does not stop the comparison by itself. The lead reads the replay.ts diff. If it changes how a run is executed (the claude arguments, the row settings, the run environment, the checks or the budgets), the plain arm is rerun on the new harness first.
  - If Claude Code updates between the baseline and the replay, the plain arm is rerun on the new version before the arms are compared.
- **Cap reached.** Rows with status `budget` stop the pass, and the lead reports to the developer before anything continues. The pass is rerun whole.
  - The summary also flags rows that started on less than the full per-run budget, because the cap was nearly spent.
- **Fallback model.** Any `off_model` row is reported to the developer, and its pass is rerun whole before the next pass. **PROPOSED.**

## Classifier (ADR-0010)

Drafted on 7 December 2026 (classifier v2 step 3), before v2 is built. Every number here is **PROPOSED** and is the developer's to set. The other sections of this file do not depend on this one.

**The eval.** `evals/classifier-eval.ts` scores each arm against the confirmed labels, with counts only:

- **pass-through:** every prompt sent as typed. This is the floor.
- **rules-only:** `decide(text, {})` alone. A prompt the rules are unsure of is sent as typed.
- **v1 (frozen):** v1 computed once from the rules plus the Haiku picks recorded in step 2. It is stored in `evals/runs/classifier-v1-frozen.jsonl`, which is git-ignored, and is only read from there.
  - Each row carries a hash of its prompt's text.
  - The script refuses the file if its ids or hashes differ from the prompt set, and refuses to freeze from a pick file that lacks any prompt.
- **v2:** added in step 4.

The script reports these metrics:

- **Workflow:** right out of n. Sent as typed is shown apart and counts as wrong.
- **Fine type:** recall and precision for each type that is labelled or predicted.
  - A type is "usable" only with 5 or more rows and both rates at 80% or more.
  - Under 5 rows it is "not judged".
  - Otherwise it is "not usable for routing".
- **Ask:** precision and recall, and the slot when both ask.
- **Risk:** high-risk recall and false positives.
  - A prompt sent as typed because the rules were unsure keeps the rules' risk floor, because `prepare()` still routes it through `route()`.
  - A gate pass (a control message, or a prompt that is too long) has no risk answer.
- **Second job:** precision and recall, and the relation when both split.
- **Continues the previous turn.**
- **Gate passes,** by reason.
- **Cost-weighted workflow confusion,** with the weights below.
- **Latency and timeout rate,** for live arms only.

Live arms take `--runs N`, and with N above 1 the script reports the flip rate: how many prompts change their workflow, ask or risk answer between runs. Step 5 runs the live arms with `--runs 3`. The flip rate is reported, not judged.

**Known limit of the v1 arm.**
- Step 2 did not record Haiku's second type, so v1's second jobs come only from the rows that the rules decide.
- v1 has no ask slots and no relation, so those two are shown as not comparable.
- v1 saw no previous turn, so "continues" is not measured for it.
- v1's high risk holds when any of these does:
  - risk "high";
  - a risky type (migration or security);
  - the security domain;
  - a risky second type.

  This applies to every output, not only changes, because v2's high risk is a meaning flag for every workflow. On changes it matches the router's floor, and a test checks that against `route()`.

### Launch targets

The targets apply to the locked held-out set that step 6 builds. On the 65 dev set they are reported, not judged. Confidence bounds here are one-sided 95% Clopper-Pearson.

| Output | Target (**PROPOSED**) | Smallest count to judge it (**PROPOSED**) |
| --- | --- | --- |
| Control and pass-through | Precision and recall of 99% or more. Any secret regression blocks the release. | 30 real control messages, labelled as control, in the held-out set. At 30, one miss is 96.7%, so the target means no miss. Secret handling is judged by the gate's own tests, because the set is scrubbed of secrets. |
| High-risk recall | 99% or more, with false positives reported | 30 high-risk rows. At 30 the target means no miss. 30 out of 30 has a lower bound of about 90.5%, so it shows that no miss was seen, not that recall is 99%. Showing 99% would take about 300 high-risk rows (299) with none missed. |
| Ask decision | Precision 90% or more, recall 80% or more | 30 labelled asks for recall, where one miss moves it 3.3 points. Precision is taken over the arm's own asks across the whole held-out set. |
| Question usefulness | The question is answered without correction in 80% or more of asks | The same 30 asks, each with the developer's verdict. `classifier-eval.ts` does not measure this, because it needs a verdict on every question asked. |
| Workflow | 90% or more | The 50 held-out rows. One miss moves it 2 points, so up to 5 misses are allowed. |
| Fine type | Reported per type. A type below 80% recall or precision is not used for routing. | 5 rows per type, where 4 out of 5 is 80%. A type with fewer rows is reported, not judged, and is not used for routing. |
| Latency | Rules under 50 ms. For the model: p50, p95 and timeout rate reported. | 50 model calls (one per held-out row), so that p95 is not just the slowest call. The step 3 free arms do not time the rules. |

### Cost weights (**PROPOSED**)

The cost-weighted workflow confusion adds one weight per prompt, from its labelled workflow and the arm's answer. It reports the total and the average per prompt.

| Weight | When |
| --- | --- |
| 3 | A request that doesn't edit (question, decide_plan, review) is read as one that does (change, diagnose), so Claude might edit when asked only to answer |
| 2 | An edit request is read as a non-edit one, so the work isn't done |
| 1 | A wrong answer within edit (change and diagnose) or within non-edit (question, decide_plan and review), or write mixed up with either |
| 1 | Sent as typed: the safe fallback |
| 0 | Right |

### The rule

Any change to the classifier's system prompt, schema or rule table reruns this eval on the dev set. The change ships only if two things hold:

- it meets the targets above;
- it does not lose to the current release on the held-out set.

The held-out set is run once per release. The release then has a short shadow period.

### What the 65 can and cannot show

The 65 is the dev set. Tuning on it is expected, so it never judges a target.

**It can show:**
- workflow accuracy per arm, where one miss moves it 1.5 points, and the cost-weighted confusion;
- the order of arms when the gap between them is large;
- fine type for the three types with 9 or more rows (codebase_question 20, bug_fix 12, feature 9);
- second-job recall, roughly, from the 17 labelled second jobs;
- whether an arm catches a prompt continuing the previous turn: 42 rows do, 23 don't.

**It cannot show:**
- high-risk recall. There are 10 high-risk rows, so one miss moves it 10 points.
- the ask decision. There are 2 asks, so one miss moves recall 50 points, and slot accuracy rests on at most 2 pairs.
- control and pass-through. No row is a control message. The made-up list in `classifier-eval.test.ts` only checks that the gate passes such messages.
- secret handling, because the set was scrubbed of secrets.
- the review workflow, because no row is labelled review.
- fine type for most types. 10 labelled types have 1 to 4 rows each, and 7 types have none.
- question usefulness, because no v2 question exists yet.
