# Phase 1 comparison contract

Drafted on 7 December 2026, before any baseline or replay run. This is the pre-registration that plan/10 asks for ("the Phase 1 gate's exact numbers are written in `evals/` before the replay runs"), written the way `docs/sprint3/CONTRACT.md` was.

**Status: approved for the Phase 1 gate.** On 15 December 2026 the developer approved every number marked **PROPOSED** in the sections above "Classifier (ADR-0010)", as written. The rule below is applied as written, and the result is reported whichever way it goes. The numbers in the Classifier section stay PROPOSED.

This file is tracked and the repo is public, so it holds no prompt text: only counts, task types and row ids. The prompts are in `evals/prompts.jsonl`, and all run output is in `evals/runs/`. Both are git-ignored.

## What is compared

All arms use the same 65 prompts, the same repo commits and the same checks.

| Arm | What differs from plain | In the Phase 1 gate |
| --- | --- | --- |
| Plain (the baseline) | Nothing: each prompt is sent as typed | Yes |
| Rewritten | The prompt goes through Wingman's gate, classifier and rewriter before it is sent | Yes |
| Rewritten with routing | As rewritten, plus the router picks the model and effort | No. It is a separate arm, reported for information only, so that a result can tell whether the rewrite or the model switch helped. It runs after the gate's two arms are compared (the developer, 15 December 2026). |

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

Only the text of the first message changes, so the rewrite is the only difference. The fake developer's reply turn (below) is the same in both arms. `replay.ts --arm rewritten` runs this arm; `--arm plain` is the default.

**Rewritten policies.** The rewritten arm uses the `brief` policy on the change and diagnose workflows and `pass` on the rest (the developer, 16 December 2026). It is set with `--policy change=brief,diagnose=brief`, which overrides config/enhancer.toml's per-workflow policy for that run only. The shipped config stays all `pass`: ADR-0010 keeps the shipped default at `pass` until the replay earns the briefs back.

- `--policy` takes `<workflow>=<policy>[,...]`. It refuses an unknown workflow, a policy other than pass, facts or brief, a workflow given twice, and the plain arm.
- meta.json records the override as `policy` (`{}` when there is none). `config_hash` covers the effective config, the toml plus the override.

- **Across arms**, these must match: model, effort, `claude_version`, the claude arguments, `jobs`, `prompts_hash` and `cases_hash` (all in each run folder's meta.json). `evals/compare.ts` refuses to compare arms that differ in any of them.
- `harness_hash` is compared **within an arm** only, by `--summarize`, because P1-7 has to edit replay.ts to add its arm. compare.ts prints both arms' hashes.
- Within an arm, `--summarize` also refuses passes of different arms (a run folder with no `arm` in meta.json predates the rewritten arm and counts as plain), and rewritten passes whose `config_hash` (config/enhancer.toml plus `--policy`) differs, so passes run with different policies never combine.
  - Across arms, the lead reads the replay.ts diff between the two harness hashes.
  - If the diff changes how a run is executed (the claude arguments, the row settings, the run environment, the checks or the budgets), the plain arm is rerun on the new harness before the arms are compared.
- Wingman's own model calls outside the main session are added to the rewritten arm's cost: the classifier or rewriter Haiku call, and a pre-call scout if one is ever built. Otherwise a saving could hide the enhancer's own cost. **PROPOSED.**
  - Subagents inside the main session, such as the plan's scout subagent, are already in each run's `total_cost_usd`, so they are not added again.
  - Each rewritten row records the classifier call's cost as `wingman_cost_usd`, apart from `total_cost_usd`. replay.ts's summary and compare.ts add it to the rewritten arm's cost.
- Prompts that the gate passes through as typed stay in the rewritten arm. They are counted and reported.

## The set, and what a conclusion can cover

The set has 65 prompts from 8 repos, covering 13 of the 21 task types.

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

Conclusions cover only the 13 task types in the set. Eight types have no rows, and the result says nothing about them: performance, debug, api_integration, migration, tests, code_review, data_script and progress.

## Metrics

Each metric is reported per arm, per run, and paired per prompt. Every figure shows its denominator.

- **Verified success.** A run succeeds when its check passes.
  - A prompt's success is its passes divided by its valid runs (0 to 2: each arm runs twice, like the baseline).
  - Each report shows how many prompts and how many valid runs each figure rests on.
- **Cost per completed task.** Total cost divided by the number of runs that passed, per arm. In the rewritten arm this includes Wingman's own calls outside the main session (**PROPOSED**, above).
- **Exclusions.** Each report lists them by row id and reason.
  - Rows that did not run: status `budget`, `limit`, `setup_error` or `interrupted`.
  - Flaky checks: a check whose result flips and stays flaky after re-runs.
  - A row whose main session ran on another model (`off_model`): its whole pass is rerun. Single rows are never replaced, because `--summarize` combines only passes with the same row ids. **PROPOSED.**
- **Paired per-prompt results.** One line per prompt id with plain's mean, rewritten's mean and the difference. compare.ts writes them to `paired.tsv` in its git-ignored output folder; only ids and numbers appear in tracked reports. compare.ts also computes Δ and its range. replay.ts reports per run only.
- **Also reported, not in the gate:** turns, start-up time, wall time, cache read and write tokens, rows whose first turn ended on a question (`asked`), and the fake developer's replies (`replied_gate`, `replied_main`, `asked_again`).
- **Correction turns are not measured by the replay.**
  - The replay sends the prompt and at most one written reply per run, never a correction, so it has nothing to count corrections in.
  - They are deferred to live use. Wingman's decision log counts the follow-up prompts that fix or redirect, and plan/10's rollout already requires "Live correction turns do not rise" before a task type goes automatic.
  - The Phase 1 result makes no claim about correction turns. **PROPOSED.**

## The Phase 1 gate

Plan/11: "Inside latency and size budgets; rewritten beats plain on at least bug-fix and feature prompts". The gate passes only when part A and part B both pass.

### Part A: budgets

The targets are plan/05's, measured from the decision log over every rewritten-arm run (**PROPOSED**):

- gate and rules: 95th percentile under 50 ms;
- classifier or rewrite call: at most 5% of classified prompts hit the hard timeout, `HAIKU_TIMEOUT_MS` (6 s since step 5b) (**PROPOSED**). A 95th-percentile line could not fail, because the call is cut off at that limit. Errors and rule fallbacks are counted and reported;
- brief size: median at or under 1,200 characters, and no brief over 4,000.

**P1-7 prerequisites.** Before P1-7 the decision log kept one `enhancer_latency_ms` for the whole of `prepare()`, did not record the Haiku call's outcome or cost, and gave brief size only through `rewritten_text`, which is empty with `--no-text`. The log must record:

- the Haiku call's time;
- its outcome: ok, timeout or error;
- its cost;
- the sent text's length, even with `--no-text`;
- gate-and-rules time on its own.

The rewritten arm now writes one record per run to `decisions.jsonl` in its run folder, with the decision log's `rules_ms`, `classifier_call` (time, outcome, cost), `sent_chars`, `reason`, `pass_through` and `asked_question`. Its text fields are always null. compare.ts reads Part A from these records.

### Part B: success

**Method.** This is sprint 3's paired comparison (`paired()` in `prompt-enhancer/evals/fair.py`).

- For each prompt, take rewritten's mean success over its valid runs, minus plain's.
- Δ is the mean of those differences over prompts, with a paired-t 95% range.
- `evals/compare.ts` computes these from both arms' runs.jsonl.
  - Types come from the current evals/prompts.jsonl, joined by id; runs.jsonl's `task_type` is not used for grouping. Labels are left out of `prompts_hash`, so a relabel between arms leaves the hashes equal.
  - A run input never lives inside a row's `v2` object, which `prompts_hash` leaves out. If a run ever reads a `v2` field, such as `previous_excerpt` as the classifier's context, that field moves out of `v2` first.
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

- Sprint 3's contract worked out a 95% half-width of about ±0.14 on 20 cases of a 0-to-1 score, from sprint 2's spread (`docs/sprint3/CONTRACT.md`). A pass or fail success averaged over 2 runs spreads more, so on 21 prompts the range is likely wider.
- From the baseline's two passes, the lead computes a lower bound for the half-width from the baseline's run-to-run spread and adds it here, before the replay. **PROPOSED.**
  - **Result, 16 December 2026** (`bun run evals/compare.ts --noise evals/runs/baseline-v2-p1 evals/runs/baseline-v2-p2`).
    - The formula is t(0.975, n−1) × sd(pass 2 − pass 1) / √2 / √n. The √2 is there because each arm averages 2 runs.
    - Over the 21 bug_fix and feature prompts: n 21, sd 0.539, 6 of 21 flipped between passes, so at least **±0.173**.
    - Over all 65 prompts: n 65, sd 0.433, 12 of 65 flipped, so at least **±0.076**.
    - It is a lower bound: a rewrite whose effect varies by prompt widens the range further.
  - Both are under ±0.20, so no prompts or runs are added first.
  - With the whole range required above 0, BEATS on the 21 needs a Δ of about +0.17 or more in practice, not just +0.10.
- If that bound is above ±0.20, the developer decides whether to add prompts or runs before the replay.
- Real effects smaller than the half-width will read as NOT PROVEN.

## Questions Wingman asks during a replay

Decided by the developer on 15 December 2026: a fake developer replies with pre-written answers, the same in both arms.

- The developer writes one short answer per prompt, once, mostly for the 21 bug_fix and feature rows. A prompt with no written answer gets no reply, in either arm.
- The answers are stored with the prompts in the git-ignored evals/prompts.jsonl, inside the fields `prompts_hash` covers, so both arms must use the same ones. They never appear in tracked files.
- The written answer is the reply to Wingman's gate when it asks before rewriting (rewritten arm), and to a main session that ends on a question (both arms), at most once at each of those two points.
- The row's full check runs after the last turn, as for any row.
- How the reply is sent: as a second user message on the same `claude -p` process (`--input-format stream-json`), so `--no-session-persistence` stays and nothing is saved outside the worktree and the run folder. The row's `--max-budget-usd` covers both turns. The 20-minute timeout is per turn: its clock restarts when the reply is sent. The row's cost is the last result's `total_cost_usd`, which in streaming input mode is the running total for the whole call, so the conversation is counted once.
- "Ends on a question" is `asks()` on the first turn's answer, the test behind the baseline's `asked`. A reply turn that ends on a question gets no reply; it is counted as `asked_again`.
- Wingman's own question (rewritten arm) gets the answer under the question's slot. A row with no answer takes the wingman command's skip path: an empty answer per question. The router's model, effort and confirmation are not used, so the rewrite stays the only difference.
- Answering a main session's question adds a turn, which changes how a run is executed. By the rule above, the plain arm is therefore rerun with the answerer, twice, before the arms are compared. The baseline had nobody answering: 26 and 23 of its 65 rows ended on a question.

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
   - Pass 2 runs only after the developer's yes.
   - Each pass uses `--runs 1` and its own `--out`.
   - Each pass's cap is recalculated from pass 1's real cost. **PROPOSED:** 1.5 × pass 1's real total.
5. Take a `--snapshot` after the last pass. Then run `bun run evals/replay.ts --summarize evals/runs/<name>-p1 evals/runs/<name>-p2 --out evals/runs/<name>`.

The Phase 1 replay runs the plain arm twice and the rewritten arm twice (`--arm rewritten --policy change=brief,diagnose=brief`) the same way. `bun run evals/replay.ts --estimate` gives each arm's expected cost per pass from the baseline's passes before the cap is set. Then `bun run evals/compare.ts --plain <p1> <p2> --rewritten <r1> <r2>` prints Part A, Part B's outcome and the gate. `bun run evals/compare.ts --noise <passA> <passB>` gives the half-width that run-to-run noise alone gives, from two passes of one arm.

**Phase 0 gate.** Plan/11 requires that the baseline be repeatable. Two agreeing passes are enough (changed from three on 14 December 2026; approved 15 December 2026). **PROPOSED** meaning:

- the success rate's spread over the two passes (max − min) is at most 0.10;
- cost per completed task's spread is at most 25% of its median.

Result, 15 December 2026 (`--summarize` over baseline-v2-p1 and -p2): success 0.769 in both passes (spread 0.000); cost per completed task $0.980 and $1.018 (spread 3.8% of the median). The Phase 0 gate passes.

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

**Task types (ADR-0011).** ADR-0011 added `progress`, a 21st task type, for questions about where the work stands or what comes next. ADR-0011 put it under decide_plan; ADR-0012 moved it under question, so it routes like `codebase_question`. The frozen rules-only and v1 arms never predict it. The dev-set type counts above stay as they are until the developer's re-check changes labels; the re-run then updates them.

**The eval.** `evals/classifier-eval.ts` scores each arm against the confirmed labels, with counts only:

- **pass-through:** every prompt sent as typed. This is the floor.
- **rules-only (frozen):** v1's rules alone, `decide(text, {})`. A prompt the rules were unsure of is sent as typed. It is stored in `evals/runs/classifier-rules-frozen.jsonl`, which is git-ignored, and is only read from there.
- **v1 (frozen):** v1 computed once from the rules plus the Haiku picks recorded in step 2. It is stored in `evals/runs/classifier-v1-frozen.jsonl`, which is git-ignored, and is only read from there.
  - Each row of both frozen files carries a hash of its prompt's text.
  - The script refuses a file if its ids or hashes differ from the prompt set.
  - v1's code left engine/ in step 4, so both files can be remade only from the git tag `classifier-v1`.
- **v2 (live):** `prepare()` itself on one turn, with config/enhancer.toml: the gate, the facts, one Haiku call through `askClassifier()`, then `combine()`. The call goes through the eval's wrapper, which logs only its cost and a coded failure reason.
  - Every prompt runs as a first turn with Haiku asked for, so only the router's floor keeps Opus.
  - **Context.** `prepare()` gets the previous typed prompt and the end of Claude's last reply.
    - `--build-context` reads both once, locally, from each prompt's source session transcript, by the rules that decided the `continues_previous` labels (handoffs/C2-1-label-columns.md).
    - Both are scrubbed, then cut to the classifier's own caps, `PREVIOUS_CHARS` and `REPLY_TAIL_CHARS`.
    - They are kept only in `evals/runs/classifier-context.jsonl`, which is git-ignored.
    - Each row carries a hash of its prompt's text and one of its context. A run refuses the file if its ids or hashes differ, and `--build-context` refuses to overwrite it.
    - A row whose session or prompt is not found goes with empty context. The summary counts those rows and prints one hash of the whole file.
    - Known limit: the arm's gate sees the stored, scrubbed tail of Claude's last reply, not the full reply a live session has; on the 65 dev rows the gate decides the same with either (review of 8 December 2026).
  - **Mapping.**
    - A gate pass is sent as typed with its reason, and no call is made.
    - A failed call or a timeout is sent as typed, "unsure", and counts as a failure for the stop rules.
    - An "unknown" workflow is sent as typed, "unknown".
    - A long prompt is still classified, for the model choice and the floor, as `prepare()` does.
  - **What is scored.** Workflow, ask and high risk are `combine()`'s. The fine type, the second job and "continues" are the model's own reading: config trusts no type yet, so `combine()` keeps none.

Step 5 runs these arms on the 65 dev set only. **The held-out set (step 6)** is `evals/set/heldout.jsonl`, git-ignored like its context file `evals/set/heldout-context.jsonl`: classifier-only rows from a random draw and the targeted ask, high-risk and control sets, each with its `set`, the `found_by` signal and the developer's labels, including `control` (not a task, so sent as typed). `--heldout` refuses while any row has `confirmed: false`, appends every run to `evals/runs/heldout-runs.jsonl` and prints how many it holds, scores control precision and recall (a gate pass for a control reason counts; a secret, paste, long-prompt or image pass and a failed call do not) with one line per set, and is run once per release, never tuned on.

The script reports these metrics:

- **Workflow:** right out of n. Sent as typed is shown apart and counts as wrong.
- **Fine type:** recall and precision for each type that is labelled or predicted.
  - A type is "usable" only with 5 or more rows and both rates at 80% or more.
  - Under 5 rows it is "not judged".
  - Otherwise it is "not usable for routing".
- **Ask:** precision and recall, and the slot when both ask.
- **Risk:** high-risk recall and false positives.
  - v2's high risk is the model's flag or the keyword list.
  - After a failed call, v2 sends the prompt as typed, and `prepare()` still routes it through `route()`, so the keyword floor still applies. Its risk answer is whether that floor held.
  - rules-only's unsure prompts keep the rules' risk floor, as frozen.
  - A gate pass has no risk answer. That is a control message, or, for rules-only and v1, a prompt that is too long.
- **Floor applied** (v2 only): recall on the labelled high-risk rows and false positives, shown next to the risk line.
  - Each answer is routed as `prepare()` routes a first turn with Haiku asked for. The floor counts as applied when Opus or above still comes out.
  - The router puts the floor only on changes (R5): from the high-risk flag, a risky type or the security domain. So a high-risk question gets no floor.
  - A gate pass is never classified or routed, so it counts as no floor. On a first turn it still goes on Opus, but that comes from `default_tier`, not from the floor.
  - An ask is routed as it will be once answered.
  - The other arms show "not comparable". Pass-through is not routed, and the frozen predictions lack the output kind and the domain that the floor reads.
- **Second job:** precision and recall, and the relation when both split.
- **Continues the previous turn.**
- **Gate passes,** by reason.
- **Cost-weighted workflow confusion,** with the weights below.
- **Latency and timeout rate,** for live arms only. Both are taken over the rows that made a classifier call, and the summary prints that n. A gate pass makes no call, and its ~0 ms would make the model look faster than it is.

The live arm (v2) takes `--runs N`, and with N above 1 the script reports the flip rate: how many prompts change their workflow, ask or risk answer between runs. Step 5 runs v2 with `--runs 3`. The flip rate is reported, not judged. `--v2` writes v2's own summary and a four-arm summary next to it.

**Known limit of the v1 arm.**
- Step 2 did not record Haiku's second type, so v1's second jobs come only from the rows that the rules decide.
- v1 has no ask slots and no relation, so those two are shown as not comparable.
- v1 saw no previous turn, so "continues" is not measured for it.
- v1's high risk holds when any of these does:
  - risk "high";
  - a risky type (migration or security);
  - the security domain;
  - a risky second type.

  This applies to every output, not only changes, because v2's high risk is a meaning flag for every workflow. On changes it matches the router's floor; the test that checks this against `route()` is at the git tag `classifier-v1`.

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
