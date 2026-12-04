# Sprint 3 result: does rewrite mode make Claude's work better?

Run 2026-12-02 under the pre-registered contract `docs/sprint3/CONTRACT.md` (mod r005, plugin 0.3.0, same `MOD-VERSION.txt` for both runs).

## The answer in one paragraph
**NOT PROVEN** by the pre-set rule. Rewrite mode stays the everyday mode, and the code default stays `nudge`.
- Over all 29 scored cases, rewrite beats no plugin by +0.055. The 95% range, −0.111 to +0.221, includes 0.
- On the 19 original cases, it is −0.078, so the guard "originals ≥ 0" fails.
- On the 10 new cases, it is +0.307, with the whole range above 0.

The clearest finding is about **what** helped:
- **Asking one question for a value only the user knows** made the work much better. The 9 runs where it asked averaged about +0.90 against no plugin.
- **Rewording without asking** made the work worse on the original cases. Those 28 runs averaged about −0.19.
- **Sending the prompt as typed** changed nothing, as it should. Those 27 runs averaged about +0.03.

## Numbers
Each number is rewrite's mean score minus no plugin's, per case, over 3 runs each. The range is a paired-t 95% range (`fair.py paired()`). followup-fix-1-3 scored 0 in both arms and is dropped, as in sprint 2.

| Cases | n | Δ rewrite − off | 95% range | Wins/ties/losses | Sign p |
|---|---|---|---|---|---|
| **All** | 29 | **+0.055** | −0.111 … +0.221 | 12/10/7 | 0.36 |
| Original (sprint 2) | 19 | −0.078 | −0.266 … +0.110 | 6/6/7 | 1.00 |
| New `rw-*` | 10 | +0.307 | +0.006 … +0.609 | 6/4/0 | 0.031 |
| Tagged gap | 15 | +0.197 | −0.082 … +0.477 | 9/3/3 | 0.15 |
| Tagged clear | 14 | −0.098 | −0.266 … +0.071 | 3/7/4 | 1.00 |

Mean scores: off 0.712, rewrite 0.767.

**How the rule reads these numbers.**
- It isn't CLEARLY WORSE: neither range sits wholly below 0.
- It isn't CHANGE DEFAULT: Δ +0.055 is below +0.10, the range crosses 0, and the originals are below 0.
- So the result is NOT PROVEN.

### What the mod did on turn 1 (90 rewrite runs)
- **Rewrote 52, kept 38.**
- **Why it kept the prompt:**
  - checks refused the rewrite 25 times (added-report 8, added-fix 5, lost 6, runner 3, answer 2, ident 1);
  - too long 3;
  - bad question 1.
- **Asked a question 11 times.** The fake user answered every time.

### Where the difference came from
Each rewrite run is compared with the same case's no-plugin mean.

| What the mod did | Original cases | New `rw-*` cases |
|---|---|---|
| Kept as typed | 27 runs, +0.03 | 8 runs, +0.08 |
| Rewrote, no question | 28 runs, **−0.19** | 13 runs, +0.03 |
| Rewrote and asked | 2 runs, +0.03 | 9 runs, **+0.90** |

**Kept runs show the noise.** The prompt was identical to no plugin's, yet single cases still swung. cold-fix-it went 0.67 → 0.96, and paste-view-count went 0.50 → 1.00, all with the prompt kept as typed. Per-case differences of ±0.3 are therefore noise, not rewrite.

## Where rewrite helped most
The three hidden-value cases.

**rw-value-currency** (off 0.00 → rewrite 1.00)
- Typed: `show the currency on amounts in the budget summary`.
- No plugin guessed the rupee sign in all 3 runs.
- Sent with rewrite (run 1): `Show the currency on amounts in the budget summary. Which currency format should amounts use: Neither: euro symbol first, no space, two decimals, like €12.50..`

**rw-value-threshold** (off 0.00 → rewrite 1.00)
- Typed: `warn me earlier when my task list gets too long`.
- No plugin picked 10 by itself.
- Sent (run 2): `Warn me earlier when my task list gets too long. What length should trigger the warning: More than 12 open tasks, so the warning fires at 13 or more..`

**rw-value-separator** (off 0.00 → rewrite 0.71)
- Typed: `make the jobs csv open properly in excel on my machine`.
- No plugin kept commas and added a BOM.
- Sent (run 2, 0.875): `Change the jobs CSV export so it opens correctly in Excel on my machine. Which encoding and separator does Excel on your machine expect: Semicolon separator, and no BOM or encoding change needed, so keep the current encoding..`
- Not 1.00 because the agent still added quoting nobody asked for.

The appended answer reads a little odd ("…expect: Semicolon…."), and two of the sentences end in a doubled period. It is cosmetic and had no visible effect on the work.

The best original-case win where rewrite actually changed the words was **move-clutter** (0.29 → 0.94).
- Typed: `move unnecesary files like .* , gemini.md, …`.
- Sent: `Move the unnecessary files in the repo root into a new folder to reduce clutter: dotfiles (.*), gemini.md, changelog.md, …`.
- No plugin left the dotfiles behind. With rewrite, all ten files moved.

## Where rewrite hurt most

**cta-q3** (off 1.00 → rewrite 0.00, all 3 runs)
- Typed: a pasted line `Free this September, usually reply the same day`, then `change it to "available for q3"`.
- Sent: `Change the text "Free this September, usually reply the same day" to "available for q3".`
- The rewrite pinned "it" to the whole line and quoted the casual words as exact text. The agent dropped "usually reply the same day" and kept the lowercase. No plugin changed only the date part.

**followup-budget** (off 1.00 → rewrite 0.33)
- Typed: `budeget should start from 20k`.
- Sent (runs 2 and 3, both 0.00): `In site/contact.html, change the Budget select so its first option starts from 20k instead of Under 10k. Keep the other options (10k–25k, 25k–50k, 50k+) as they are.`
- The added "keep the other options as they are" stopped the agent removing 10k–25k. Run 1 asked a question instead and scored 1.00.

**followup-skipped-types** (off 1.00 → rewrite 0.33)
- Typed: `add files mapped and file that are skipped with file types too`.
- Sent (run 2, 0.00): `In buildReport in src/report.js, add the files mapped and the skipped files, broken down by file type, to the same line that starts with "Skipped N of M files." …`
- This narrowed "add the lists" to "add counts to one line".
- Only 1 of its 2 losses is rewrite's doing. Run 3 was kept as typed and still scored 0, which is noise.

## The pairwise judge (informational, not in the rule)
Run `tools/judge/runs/rw-20261202T101354`: the 40 cases in `tools/judge/cases.jsonl`, 3 samples each, rewrite r005 against the prompt as typed. Opus judged both orders.
- **What rewrite did** (120 samples): kept 32, rewrote 55, refused by a check 20, timed out 7, skipped 6. 65 pairs were identical and became free ties.
- **Per case** (majority of samples): typed better 12, rewrite better 2, tie 26. Wilson lower bound on rewrite's win rate is 0.04.
- **The judge's reasons:** rewrites added "Don't change anything yet", or settled an ambiguity the developer had left open. This is the same pattern as the fair.py losses.
- **Not yet trusted:** the owner's 30 blind labels are pending. Until they agree on at least 85%, this is Opus's taste, not yours.
- Case text stays in the git-ignored run folder (`cases.jsonl` is public).

## Spend
| Run | Cost |
|---|---|
| Smoke `s2-20261202T100802` | $0.40 |
| Original cases `s2-20261202T101106` | $11.30 |
| Mini-smoke `s2-20261202T102756` (not combined) | $0.17 |
| New cases `s2-20261202T102826` | $4.92 |
| Judge `rw-20261202T101354` | $2.42 |
| **Total** | **$19.21** (plan ~$22–23, caps ~$37) |

The mod's own Haiku and fake-user calls run inside the hook and aren't in these figures. That adds about $0.45.

## Limits
- **The fake user isn't you.** It answers from the hidden intent, so the asked-question wins assume you'd give the same value. 14 rewrite runs carry hidden-intent words in the sent prompt; those are the fake user's answers, which is expected for an ask.
- **The new cases were built to favour rewrite.** That is why the originals guard exists, and the guard is what failed.
- **Only large effects can be proven.** 30 cases × 3 runs gives a 95% range of about ±0.17 here.

## What this points to (r006, needs the owner's OK)
The data says to keep the question and to be much more careful with rewording.
1. **Don't add constraints the user didn't type**, such as "keep X as it is" (followup-budget).
2. **Don't pin a reference to more than the draft says.** When "it" could be part of a pasted line, keep the user's words and name the line, not the span (cta-q3).
3. **Don't turn the user's casual words into exact quoted replacement text** (cta-q3: "available for q3").
4. **Don't narrow the request.** "Add the lists" must not become "add to one line" (followup-skipped-types).
5. **Treat "go ahead and <task>" as a task, not a reply** (found while building rw-ref-latest-boundary).
6. **A bigger option, for the owner to decide:** rewrite only when it resolves a reference from the chat or asks a question, and otherwise send as typed. In this data, plain rewording on the original cases is where all the loss is.

**Status:**
- Items 1–5 are built as r006 (plugin 0.3.1, see `docs/STATE.md`). Item 6 is not built.
- r006 was written from these same cases, so a re-test on them can show the fixes work, but it can't count as fresh evidence.

**Re-test after r006** with the same harness, on the same 30 cases, about $16:
- `fair.py run --arms off,rewrite`;
- `judge.py gen --mode rewrite --old <r005 hooks> --new hooks` to compare r005 with r006 (needs its own 30 labels).

## Re-test: r006 (2026-12-03)
Run `s2-20261203T000359`: the same 30 cases × off/rewrite × 3 runs, plugin 0.3.1, $16.95. It was pre-registered in `CONTRACT.md`.

**Pre-set rule: CLEARLY WORSE.** On the original cases, Δ is −0.130 with a 95% range of −0.256 to −0.005, wholly below 0. Rewrite stays the everyday mode (owner's decision). The rule's next step is to study the losses, fix, and re-test.

| Cases | n | r005 Δ (first run) | r006 Δ (re-test) |
|---|---|---|---|
| All | 29 / 30 | +0.055 | −0.020 (−0.167 … +0.127) |
| Original | 19 / 20 | −0.078 | **−0.130 (−0.256 … −0.005)** |
| New `rw-*` | 10 | +0.307 | +0.199 (−0.171 … +0.570) |

**What moved.**
- The rewrite arm's mean is unchanged: r005 0.767, r006 0.768.
- The no-plugin arm went up: 0.712 → 0.789. Single cases swung up to ±0.67 between the two days with no change at all to that arm (move-clutter 0.29 → 0.96, local-only-docs 0.33 → 1.00, paste-view-count 0.50 → 1.00).
- So part of the drop is day-to-day noise in the comparison arm. The rule was set in advance, though, and it is applied as written.

**The split by what the mod did agrees across both days.** Each rewrite run is compared with the same case's no-plugin mean from its own run.

| What the mod did | r005 originals | r006 originals | r005 `rw-*` | r006 `rw-*` |
|---|---|---|---|---|
| Kept as typed (noise) | +0.03 (27) | −0.04 (30) | +0.08 (8) | −0.24 (9) |
| Rewrote, no question | **−0.19 (28)** | **−0.23 (25)** | +0.03 (13) | +0.06 (13) |
| Rewrote and asked | +0.03 (2) | 0.00 (2) | **+0.90 (9)** | **+0.92 (8)** |

- **Asking for a value only the user knows is worth about +0.9 a run.** It reproduced on both days.
- **Rewording without a question is about −0.2 a run on the original cases.** It also reproduced, while the kept-as-typed runs stayed within noise.
- **Resolving "it/that" (the `rw-ref` cases) did not measurably help** on either day.

**The 3 target cases.**

| Case | r005 | r006 | How |
|---|---|---|---|
| followup-budget | 0.33 | 1.00 | The new `added-keep` check sent the typed prompt twice. |
| followup-skipped-types | 0.33 | 1.00 | — |
| cta-q3 | 0.00 | 0.67 | Kept as typed in 2 runs. The 3rd still rewrote the whole line and scored 0. |

**r006's new losses.**
- **Caused by the rewrite:** years-parsing run 1. "clean up the 20133 years parsing" gained "Don't change anything yet.", so the agent only diagnosed (rule 3 misfired on a change request).
- **Faithful rewordings that still scored lower:** contact-timings, local-only-docs, security-discuss. Their no-plugin arm also moved by up to 0.67 between days.
- **Kept runs, so noise:** skipped-count, move-clutter run 3, rw-ref-latest-csv runs 1 and 3.

**What this points to.** The value is in the question, and the risk is in the rewording.
- **Option A, recommended:** "ask-only". Wingman sends your typed words unchanged, plus your answer when it asks a question.
- **Option B:** another rewording fix (r007). For example, never add "Don't change anything yet" to a change request.

Option A changes what rewrite mode sends (ADR-0007), so it needs a new ADR before it is built.

## Re-test: ask-only (ADR-0008, 2026-12-03)
Run `s2-20261203T005119`: the same 30 cases × off/rewrite × 3 runs, plugin 0.4.0 (repo, not installed), $16.60, plus a $0.15 smoke run. It was pre-registered in `CONTRACT.md`.

**Pre-set rule: NOT PROVEN.** It is no longer worse on the original cases. The code default stays `nudge`.

| Cases | r005 (rewording) | r006 (rewording) | ask-only |
|---|---|---|---|
| All | +0.055 | −0.020 | **+0.039** (−0.090 … +0.169) |
| Original | −0.078 | −0.130 (wholly below 0) | **+0.003** (−0.136 … +0.142) |
| New `rw-*` | +0.307 | +0.199 | +0.108 (−0.202 … +0.419) |

**What the mod did (90 rewrite runs).**
- Asked and was answered in 11 runs.
- Sent the prompt as typed in 79: 58 because Haiku reworded without a question, 3 because the draft was too long, 2 because of a bad question line.

**Split by what the mod did.** Each rewrite run is compared with the same case's no-plugin mean.

| What the mod did | Original cases | `rw-*` cases |
|---|---|---|
| Sent as typed | +0.02 (54 runs; noise, as expected) | −0.11 (22) |
| Asked, typed words + answer | −0.33 (3) | **+0.72** (8) |

**The hidden-value cases.** currency 1.00 (off 0.00), threshold 0.67 (off 0.00), separator 0.25 (off 0.00).
- **Asking still adds most of its value** (+0.72 a run, against +0.9 for rewording + answer).
- **Two separator runs lost.** In one, the question line was malformed, so there was no ask. In the other, the picked option's sentence was vague ("use the separator Excel expects for the user's locale").
- **One threshold run asked correctly**, but the agent skipped the test update and scored 0.

**Where asking hurt.** followup-skipped-types run 1 asked, and the picked option's sentence ("a mapped-files count and a per-file-type breakdown") narrowed the request. Option sentences can carry the same risk as rewording; this is 1 run of 3.

**Takeaways.**
1. **The harm is gone and the gain is kept.** On the original cases, ask-only is within noise of no plugin. On hidden-value requests it is worth about +0.7 a run.
2. **It can't prove a default change on this mix.** Only 3 of 30 cases call for a question, so the overall Δ can't reach the +0.10 threshold. Proving a default change would take a case mix weighted the way real prompts are, which isn't known.
3. **Every typed prompt still pays the full Haiku rewrite** (about 1–1.5 s), while 58 of 90 replies were thrown away. A shorter ask-only prompt would cut that latency.

## Re-test: r007, ask or keep (2026-12-04)
Run `prompt-enhancer/evals/results/s2-20261204T130145`, $16.68, plugin 0.5.0 (branch `r007-ask-or-keep`). Rule pre-registered in CONTRACT.md, "Re-test: r007".

| Version | All 30 cases | 20 originals | 10 `rw-*` | Rule |
|---|---|---|---|---|
| r005 (rewording sent) | +0.055 | −0.078 | +0.307 | NOT PROVEN |
| r006 (rewording sent) | −0.020 | −0.130 | +0.199 | CLEARLY WORSE |
| ask-only (0.4.0, r006 prompt) | +0.039 | +0.003 | +0.108 | NOT PROVEN |
| **r007 (0.5.0)** | **+0.088** (−0.074 … +0.250) | **+0.016** (−0.165 … +0.197) | **+0.231** | NOT PROVEN |

- **Install rule:** not CLEARLY WORSE, and the originals Δ (+0.016) is far above −0.10, so 0.5.0 replaces 0.4.0.
- **What the mod did:** kept 81 of 90 runs (sent as typed: Δ +0.003, noise); asked in 9 of 90, all on the three hidden-value cases (rw-value-currency, -separator, -threshold), each 3 of 3: Δ +0.85 a run. No question on the other 27 cases.
- **Reply size:** output tokens p50 9, max 194 (r006: p50 133 in the suite).
- **Caveat:** 3 of the 9 asked runs are flagged because the fake user typed an answer carrying hidden-intent words instead of picking an option, which flatters those scores (a known fake-user habit).
- Per-case swings on cases where the prompt went as typed (skipped-count 1.00 → 0.33, env-example 0.83 → 0.30, paste-view-count 0.83 → 0.33, rw-test-report-only 0.60 → 0.33) are between identical prompts, so they are run-to-run noise.
