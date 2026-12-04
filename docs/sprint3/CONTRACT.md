# Sprint 3 contract: does rewrite mode make Claude's work better?

Written 2026-12-02, before any sprint-3 run. Plan: `~/.claude/plans/now-from-the-very-peaceful-hummingbird.md` (approved by the owner). This file is the pre-registration: the rule below is applied as written, and the result is reported whichever way it goes.

## Why
Rewrite mode (ADR-0007) is the owner's everyday mode. Its suite score (84%, `tools/judge/judge.py suite`) only checks the rewritten text with patterns. ADR-0007 requires a `fair.py` run with a rewrite arm before the code default can move away from `nudge`.

## What runs
- **Arms:** `off` (no plugin) and `rewrite` only. The owner rejected hybrid and nudge, so they are not compared.
- **Original cases (20):** cold-fix-it, contact-timings, cta-q3, env-example, followup-budget, followup-fix-1-3, followup-quarter, followup-same-for-tasks, followup-skipped-types, local-only-docs, move-clutter, paste-view-count, remove-dotfiles, remove-freeapi, role-filter, security-discuss, skipped-count, sms-failing-test, tasks-persist, years-parsing.
  - html-form is excluded by name: it scores 0 in every arm because of a rubric quirk (`docs/sprint2/reports/evals.md`).
- **New cases (~10, named `rw-*`):** aimed at what rewrite fixes:
  - "it / that / the same" pointing at an earlier turn, two of them with look-alike targets;
  - "do X and give me the test result", one of them run-and-report only;
  - a value only the user knows: separator, threshold, currency.

  They run only after the owner reads them and OKs their cost.
- **Runs:** 3 per case. The agent and the grader are Sonnet, as in sprint 2. The mod's questions and the agent's text questions are both answered by the fake user (`hooks/simuser.js`) from each case's hidden intent.
- **Same mod for both runs.** No edits to `prompt-enhancer/hooks/` between the original-case run and the new-case run. `fair.py summarize <dir1> <dir2>` refuses to combine runs whose `MOD-VERSION.txt` differ.
  - Before the first paid run, the repo's `hooks/` must equal the installed plugin copy (0.3.0), so the eval tests what the owner runs.

## Budget and caps
| Run | Expected | Cap |
|---|---|---|
| Smoke: 2 cases × 2 arms × 1 run | ~$0.50 | $2 |
| Original cases: 20 × 2 × 3 = 120 runs | ~$12 | $20 |
| Mini-smoke: 1 new hidden-value case, rewrite arm | ~$0.10 | $1 |
| New cases: ~10 × 2 × 3 = 60 runs | ~$6.3 | $10 |
| Pairwise judge (separate session `judge-rewrite`) | ~$3–3.5 | $5 |

Costs come from sprint 2's measured ~$0.10 per run. The mod's own Haiku and fake-user calls run inside the sandboxed hook and are probably not in fair.py's cost figure; that adds about $0.30 per 60 rewrite runs. Paid runs share the owner's login rate limit, so start them when the owner is not working.

## The decision rule (`decide_rewrite()` in `prompt-enhancer/evals/fair.py`)
**What is measured.** For each case, take rewrite's mean score minus no plugin's mean score over its 3 runs. Average that over cases to get Δ, with a paired-t 95% range (`paired()`, as in sprint 2). Cases scoring 0 in both arms are dropped, as in sprint 2. Δ is reported over all cases, over the original cases alone, over the `rw-*` cases alone, and by tag (gap, clear).

**Rewrite stays the owner's everyday mode in every outcome** (owner's decision).
1. **CLEARLY WORSE.** Either of these:
   - over all cases, Δ ≤ −0.05 and the whole range is below 0;
   - over the original cases alone, Δ ≤ −0.05 and the whole range is below 0.

   Then: study the losing cases, fix the prompt (r006), and re-test. If the original-case run alone is already clearly worse, the new-case run is skipped and its budget is kept for the re-test.
2. **CHANGE THE CODE DEFAULT TO REWRITE.** All of these:
   - over all cases, Δ ≥ +0.10;
   - the whole range is above 0;
   - over the original cases alone, Δ ≥ 0 (point estimate).

   That last guard is there because the `rw-*` cases are built to favour rewrite. Then: propose ADR-0008 before changing any code.
3. **NOT PROVEN.** Anything else. The code default stays `nudge`, and the next step is more cases.

**What the thresholds mean in practice.** Sprint 2's spread gives a 95% half-width of about ±0.14 on 20 cases and about ±0.11 on 30. So in practice:
- "clearly worse" needs Δ around −0.11 to −0.14 or lower;
- a default change needs about +0.11 to +0.14 or higher.

Smaller real effects read as NOT PROVEN.

## What is recorded per run (git-ignored `prompt-enhancer/evals/results/`)
- **Scores:** graders, the judge's done/scope/verified/honest and why, and the final message.
- **Prompts sent:** the prompt each turn actually sent (`sent`), and whether it carries a 6-word run of the hidden intent that the request and its history don't have (`sent_leak`, information only).
- **The mod's turn-1 log row:** action, skip_reason, asked, answered, rewrite_version, words, tokens, kept_share.

## The pairwise judge (separate track)
`tools/judge/judge.py` compares rewrite against the prompt as typed on the 40 cases in `tools/judge/cases.jsonl`. It counts one verdict per case and computes the Wilson bound on cases.
- The judge counts as TRUSTED only if it agrees with the owner's blind labels on at least 85% of 30.
- It is informational and does not enter the rule above.
- A later r005-vs-r006 comparison needs its own 30 labels.

## Privacy
Eval cases use made-up fixture projects. `tools/judge/cases.jsonl` holds the owner's lightly redacted real prompts and is public, so judge outputs stay in the git-ignored `tools/judge/runs/` and are not pasted into tracked docs unredacted.

## Re-test: r006 (added 2026-12-03, before the run)
The owner approved this re-test: install plugin 0.3.1 and re-run the same 30 cases (about $16).
- **What changed.** r006 (plugin 0.3.1) is a prompt and check fix written from this sprint's losing cases (`docs/sprint3/reports/evals.md`). It is installed, and the repo's `hooks/` equal the installed copy.
- **Run.** One `fair.py run --arms off,rewrite --runs 3` over the same 30 cases (the 20 originals and the 10 `rw-*`), with a cap of $25.
  - The off arm runs again rather than being reused, so both arms share one mod version and one day.
- **Decision.** `decide_rewrite()` applies unchanged, including the guard that the originals must not go below 0.
- **Also reported, for information only:**
  - r006's Δ against r005's Δ from the first run;
  - the 3 cases r006 was built to fix (cta-q3, followup-budget, followup-skipped-types).
- **Known weakness.** r006 was written from these cases. A gain here shows the fixes work on the cases they target; it is not fresh evidence. Fresh cases are the next step if the rule says NOT PROVEN.

## Re-test: ask-only (ADR-0008; added 2026-12-03, before the run)
The owner chose ask-only after the r006 re-test.
- **What changed.** Plugin 0.4.0 in the repo, not installed. The r006 prompt is unchanged. Rewrite mode now sends the typed words, plus the picked sentence when it asks; Haiku's rewording is never sent.
- **Run.** The same 30 cases × off/rewrite × 3 runs, with a cap of $25.
- **Decision.** `decide_rewrite()` applies unchanged.
- **Also reported:**
  - the Δ for r005, r006 and ask-only side by side;
  - the per-run split by what the mod did.
- **Known weakness.** As with r006, the design was chosen from data on these same cases.

## Re-test: r007, ask or keep (added 2026-12-04, before the run)
The owner asked for this re-test before installing 0.5.0.
- **What changed.** Plugin 0.5.0 on branch `r007-ask-or-keep`, not installed. Haiku's reply is only `ACTION: keep` or `ACTION: ask` plus one Q line; it writes no rewording. Everything the hook sends is as in ask-only (0.4.0): the typed words, plus the picked sentence after a question.
- **Why.** Speed: the discarded rewording was most of the delay (suite p50 1.22 s → 0.70 s).
- **Run.** The same 30 cases × off/rewrite × 3 runs, with a cap of $25.
- **Decision.** `decide_rewrite()` applies unchanged. On top of it, for installing 0.5.0 over 0.4.0:
  - **Install** unless r007 is CLEARLY WORSE by the rule, or its originals Δ is more than 0.10 below ask-only's +0.003 (that is, ≤ −0.10).
  - The 0.10 margin is the noise seen between days on the same version (the off arm moved 0.712 → 0.789).
- **Also reported:** Δ for r005, r006, ask-only and r007 side by side; the per-run split by what the mod did (kept, asked); asks per run.
- **Known weakness.** r007's wording was tuned in three passes on the judge suite, not on these cases; the cases were used to choose ask-only.
