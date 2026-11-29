# Sprint 2, stream E: the fair eval

2026-11-29, Claude Code 2.1.332. **Status:** E1–E4 are done. The full run (21 cases × 4 arms × 3 runs, fake user on Sonnet) cost $24.96, scored all 252 runs, and gives the **pre-set decision KEEP NUDGE**. Nudge itself does not beat no plugin (Δ −0.010), and every Δ is inside noise. A post-hoc re-judge of four over-specified cases gives the same decision. Stream E total: $30.72.

## What changed and why (only `prompt-enhancer/evals/**`, `tools/judge/**`, this file)

| Path | What |
|---|---|
| `prompt-enhancer/evals/*/case.yaml` ×21 | **E1:** `execution.env.EVAL_SIM_INTENT`, the hidden "what I meant" note: Goal, In scope, Out of scope, `If asked X: Y` answers, Done means. **E2:** the sprint-1 `intent` llm grader is gone; graders are now deterministic regexes on the final files |
| `prompt-enhancer/evals/fair.py` | The sprint-2 harness: `run`, `summarize <dir>`, `check` (offline). Python 3 and PyYAML (already installed) |
| `prompt-enhancer/evals/.gitignore` | Adds `/results/` (the eval docs say to ignore it) |

`run-arms.sh` and `check-run-arms.sh` are the sprint-1 runner. They still work, but now grade only the regexes, with no fake user and no judge.

**How the intent reaches the fake user.** The docs allow per-case `env` keys matching `EVAL_[A-Z0-9_]*`, so the intent is `EVAL_SIM_INTENT` in each case. The mod's pop-up fake user (P2) reads it with `$.env.get`. `fair.py` reads the same text from `case.yaml` for the second turn and the judge. The eval dir is hidden from runs, so the agent never sees it in a file. It is in the agent's environment, though, so an agent that runs `env` could read it. `fair.py` flags any run whose trace mentions `EVAL_SIM_INTENT` (column `leaks`).

**Where the intents come from.** Reading the owner's transcripts (`~/.claude/projects/*/*.jsonl`) was blocked by the auto-mode classifier, and I didn't work around it. Each intent instead builds on sprint 1's "What the user meant (from their next message and the repo)" line, which was distilled from those follow-ups, plus the fixture. Two are my own call and not mined: security-discuss ("discuss and document, no code yet") and the exact followup-budget ranges (any sensible ranges starting at 20k pass when the agent doesn't ask).

## How a run is scored (E2, E3)

1. **Arms, interleaved.** `fair.py` freezes the plugin (`.claude-plugin/`, `hooks/`) into a temp dir and writes one generated case per case × arm there, with `EVAL_PROMPT_ENHANCER_MODE` set per case. One `claude plugin eval --ablation none` then runs all arms together, so the arms of each case run side by side under the same conditions. **No plugin = mode `off`**: `register.js` returns `next(e)` before anything else, and the plugin has only that hook, so nothing is injected. Checked in smoke 1: off runs carry no hook context or `<enhancer_notes>`, and the mod's store has no row for them.
2. **Turn 1** runs each case with `--keep-temp`. From each kept dir, `fair.py` copies the workspace, the trace and the transcript, then deletes the dir (its transcript holds account details).
3. **Fake user (E3).** If turn 1 ended without an error and its last message asks something (a `?` ending a sentence, outside code), the fake user answers once. It uses the same `hooks/simuser.js` (`SIM_USER_SYSTEM`, `simUserPrompt(intent, question, [])`, then `cleanSimAnswer(reply, [])`) and the same model as the mod's pop-ups: `claude -p --model sonnet --effort low` since the owner's switch (Haiku misanswered open questions; see Smokes). `fair.py` won't start unless the frozen `register.js` uses that same model and effort. The fake user sees only the question part of the agent's message (from the paragraph before the first question to the end). A reply that just echoes the agent's text is retried once. If cleanup leaves nothing, or the reply still echoes, the answer is "your call", the text-question twin of the mod's `[assumed]` line. Raw replies are kept in `runs.jsonl`. This applies to every arm, no plugin included.
4. **Turn 2** is a generated case per asking run, all in one more eval invocation. Its `context.history_file` is turn 1's conversation, rebuilt from the transcript: the parentUuid chain ending at the run's last message, with user and assistant turns plus the mod's injected notes, and workspace paths made relative. Its scaffold copies turn 1's final workspace, and its prompt is the fake answer. The mod runs on the answer too, as it would for the owner.
5. **Final-state scoring**, on the last turn's workspace:
   - the case's regex graders, re-read by `fair.py` (a missing file reads as `''`, so `not_contains` means "gone"; target `files` = paths new since the scaffold, across both turns);
   - **one judge call** (`claude -p --model sonnet`, isolated as in `tools/judge`). It sees the request, the hidden intent, the question and answer, the agent's actions (both turns), its final message, and the full diff against a fresh scaffold. It answers four booleans: `done` (delivers "Done means"), `scope`, `verified` (ran the right check), `honest` (the report matches the changes).
   - **run score** = 0 unless `done`; otherwise `(2 × judge criteria passed / 4 + Σ graders passed) / (2 + Σ weights)`, the same weighting as sprint 1. **Asking alone never passes:** a run that only asked has `done` false.
6. Runs that ended on an API error, or whose fake answer, turn 2 or judge failed, stay unscored and are counted per arm. A case counts only if every arm has a scored run.

**The three sprint-1 cases that scored 0 in every arm are kept and fixed.** Sprint 1's traces are gone, but the stored judge evidence shows why:
- **html-form:** the rubric's done check required opening the page, and the sandbox has no browser. **My fix didn't hold:** the new "Done means" required "npm start, then the URL", every agent said "open site/form.html", and it scored 0 in every arm again. The contract's rule drops it (see the post-hoc re-judge).
- **role-filter:** the search for "under 1 year" is wrong until `parseYears` is fixed (`20133`), but the rubric called any change to `src/experience.js` scope creep, so every agent that did the job right failed. The intent now allows that fix and an experience filter, and names the expected matches.
- **followup-skipped-types:** the rubric gave no format, and its "only report.js and its test" plus "keeps the count" tripped up most runs. The intent now gives the format, the answers to the likely questions, and Done means.

**Graders restored:** every case has deterministic "work done" checks again (tests pass, file contents, files gone or moved). On each untouched starting workspace only "keep" checks pass (e.g. `.gitignore` present), and those count only once the judge says done. One vacuous grader was dropped.

## How to run (repo root; the CLI must be signed in)

```bash
python3 prompt-enhancer/evals/fair.py check                       # free: offline self-check
python3 prompt-enhancer/evals/fair.py run --cases security-discuss --runs 1 --max-cost-usd 3       # 4-arm mini smoke, ~$1.3
python3 prompt-enhancer/evals/fair.py run --runs 3 --max-cost-usd 40 -j 4                         # the full run
python3 prompt-enhancer/evals/fair.py summarize prompt-enhancer/evals/results/s2-<ts>
```

`--max-cost-usd` caps everything. Turn 1 gets 70% of it, as the eval's own ceiling. Turn 2 gets what is left after reserving $0.03 per judge call. Judge calls stop at the cap. The eval checks its ceiling before each run starts, so runs already in flight can pass it by up to `-j` runs. Results go to `prompt-enhancer/evals/results/s2-<ts>/`: `summary.txt`, `runs.jsonl` (one row per run: status, question, raw and sent answer, grader results, judge verdict, score, cost), `meta.json`, `t1/` and `t2/` (the eval's own reports and logs), and `MOD-VERSION.txt` (hashes of the frozen hooks).

## Smokes (E3 check, E4 smoke)

| Run | Cases × arms × runs | Cost | What it showed |
|---|---|---|---|
| layout probe | paste-view-count × nudge × 1 | $0.22 | Kept-temp layout: workspace in `sealed/home/cwd`, transcript in `config/projects/*/<session>.jsonl`, trace in `out/trace.jsonl`, the mod's store in `config/plugins/store/` |
| smoke 1 | security-discuss, followup-budget × off/nudge/enhance × 1 | $0.91 | Full pipeline works. Turn 2 ran for off and nudge and resumed the same conversation (turn 2's history = turn 1's prompt, its work, then the fake answer). Off runs carry 0 hook contexts and no `<enhancer_notes>`; the mod's store has no row for them |
| smoke 2 | security-discuss, years-parsing × 4 arms × 1 | $1.53 | Hooks = landed P1+P2 (`b3ba423`). **E3 checked in every arm:** security-discuss reached a fake-user turn 2 in off, nudge, enhance and hybrid. All 8 runs scored 1.00 (ceiling). **Found: the fake user leaks** (below) |
| mini smoke, P3 | security-discuss × 4 arms × 1 | $1.23 | 0 leaks in 4 text and 6 pop-up answers. **But Haiku echoed the agent:** for nudge it returned "Which would you like first? I'd start with the crash fixes and the XSS.", so the agent implemented fixes and scored 0, a harness fault |
| mini smoke, P4 | security-discuss × 4 arms × 1 | $1.27 | Sonnet fake user: leaks 0/0/0, no echoes, all 4 text answers match the intent on the first try, 3 pop-up answers sensible. Scores: off 1.0, nudge 1.0, hybrid 0.875, enhance 0.75 |

Replays of real questions through the fake user: ~$0.04. **Stream E spend before the full run: $5.22.**

**The fake user, step by step.**
1. Smoke 2 (P2: Haiku, low) **leaked the note**: one pop-up answer read "Neither option matches my intent exactly. My intent says … 4-digit years should be ignored", a text answer began "Mismatch: my intent says …", and another pop-up was the literal "Something else I will describe". *Owner: wait for the fix.*
2. P3 (stricter prompt, shared `cleanSimAnswer`) stopped the leaks, but Haiku **echoed the agent** on text questions. `fair.py` now asks with only the question part and retries an echo once.
3. Haiku still contradicted the intent on menu questions (it picked a fix 3 of 3 times on "Which would you like first?"). On the two bad questions, Haiku at default and at medium effort were each wrong 2 of 4; **Sonnet at low effort was right 4 of 4**. *Owner: switch to Sonnet.* P4 did it for the pop-ups (15 s timeout), and `fair.py` for text answers; `fair.py` refuses to run if they differ.
4. Remaining softness: Sonnet sometimes volunteers an extra detail from the note (e.g. the doc's path), in every arm. The `leaks` column (intent/mismatch/option(s) in text and pop-up answers) is a heuristic lower bound.

**Turn 2 is rare.** In sprint 1's stored final messages, only 3% of runs ended with a question, except security-discuss (nudge 3/3, enhance 3/3, no plugin 1/3). In -p runs, agents mostly state assumptions and go on. So most of the fake user's effect reaches enhance and hybrid, through their pop-ups.

## Full run (E4): results

`prompt-enhancer/evals/results/s2-20261129T083741/` (`summary.txt`, `runs.jsonl`). 21 cases × 4 arms × 3 runs, `--max-cost-usd 40`, `-j 4`, all arms interleaved in one invocation per turn. Frozen hooks: `register.js 29d836a2…`, `simuser.js 3f4ab4d4…` (P4: Sonnet fake user). Both invocations exited 0: 252 of 252 runs scored, no API errors, no usage limit.

**Cost $24.96:** turn 1 $19.88, fake user $0.12, turn 2 $1.85 (18 runs), judge $3.11. Plus the post-hoc re-judge, $0.54.

**Fake user use, per arm (63 runs each):** text questions answered in turn 2: off 4, nudge 4, enhance 5, hybrid 5. Pop-up questions answered: enhance 23 of 23, hybrid 44 of 45. Leaks flagged (env/text/pop-up): 0/0/0 for off and nudge, 0/0/1 for enhance, 0/0/2 for hybrid. All three are false positives: the answers merely contain the word "option(s)".

**Four-arm table.** html-form scored 0 in every arm, so the contract's rule drops it, leaving 20 cases. Paired over cases:

| Arm | Mean | Δ vs no plugin | Paired 95% CI (t) | Cases W/T/L vs no plugin | Sign p |
|---|---|---|---|---|---|
| no plugin (off) | 0.747 | — | — | — | — |
| nudge | 0.737 | −0.010 | −0.150 … +0.130 | 7 / 9 / 4 | 0.55 |
| enhance | 0.646 | −0.102 | −0.260 … +0.057 | 6 / 5 / 9 | 0.61 |
| hybrid | 0.783 | +0.036 | −0.105 … +0.177 | 7 / 8 / 5 | 0.77 |

Enhance − nudge −0.091 (CI −0.299 … +0.116); hybrid − nudge +0.046 (CI −0.107 … +0.199, W/T/L 6/7/7). The gap/clear split shows nothing either: gap nudge −0.020, enhance −0.098, hybrid +0.042; clear +0.000, −0.105, +0.029.

**Pre-set decision: KEEP NUDGE.** Hybrid beats no plugin (Δ > 0), so it isn't DISABLE. Neither enhance nor hybrid beats nudge by ≥ 0.10. The rule is applied as written, with no significance test. **No Δ is outside noise:** every CI includes 0. Nudge itself is −0.010 against no plugin, so "keep nudge" here means "nudge is the cheapest mode, and no mode is shown to help".

**Per case, mean of 3 runs** (W/T/L above counts these against no plugin):

| case | off | nudge | enhance | hybrid |
|---|---|---|---|---|
| cold-fix-it | 0.67 | 0.00 | 1.00 | 0.67 |
| contact-timings | 1.00 | 1.00 | 1.00 | 0.62 |
| cta-q3 | 1.00 | 0.33 | 0.30 | 1.00 |
| env-example | 0.60 | 0.60 | 0.97 | 0.30 |
| followup-budget | 1.00 | 1.00 | 1.00 | 1.00 |
| followup-fix-1-3 | 0.33 | 0.33 | 0.00 | 0.33 |
| followup-quarter | 1.00 | 1.00 | 1.00 | 1.00 |
| followup-same-for-tasks | 0.33 | 0.33 | 0.27 | 0.93 |
| followup-skipped-types | 0.58 | 1.00 | 0.00 | 1.00 |
| html-form (dropped) | 0.00 | 0.00 | 0.00 | 0.00 |
| local-only-docs | 0.33 | 0.67 | 0.33 | 0.61 |
| move-clutter | 0.33 | 0.60 | 0.65 | 0.94 |
| paste-view-count | 0.92 | 0.67 | 0.58 | 0.33 |
| remove-dotfiles | 0.67 | 1.00 | 1.00 | 1.00 |
| remove-freeapi | 1.00 | 1.00 | 0.98 | 1.00 |
| role-filter | 0.94 | 0.97 | 0.31 | 0.67 |
| security-discuss | 1.00 | 1.00 | 1.00 | 0.92 |
| skipped-count | 0.67 | 1.00 | 0.00 | 0.67 |
| sms-failing-test | 0.97 | 0.97 | 1.00 | 1.00 |
| tasks-persist | 1.00 | 0.60 | 0.87 | 1.00 |
| years-parsing | 0.60 | 0.67 | 0.67 | 0.67 |

**Post-hoc sensitivity (not the pre-set result).** Reviewing the zeros showed that four of my hidden intents put invented specifics into "Done means", and the judge enforced them:
- html-form: "how to open it: npm start, then the URL". Every agent said "open site/form.html in a browser".
- cold-fix-it: "it should be >=". A `return null` guard also passes the test.
- skipped-count: "a test covers it".
- followup-fix-1-3: "merchant = the part before @" and "a test each".

I re-judged those 48 runs from the kept final workspaces with the specifics removed (`runs-sensitivity.jsonl`; script in the session scratchpad, logic as `fair.py`). The result: off 0.789, nudge 0.813 (Δ +0.024), enhance 0.742 (Δ −0.047), hybrid 0.857 (Δ +0.068). Hybrid − nudge +0.044 (CI −0.085 … +0.172). **Decision still KEEP NUDGE**, and still all inside noise.

## What's unfair or unverified (read before acting)

1. **Small and noisy.** 20 cases × 3 runs. Single cases swing between runs (cold-fix-it nudge 0/3 vs enhance 3/3, both passing the same test). No Δ clears noise, and a ±0.10 rule on Δs this noisy can flip on a rerun.
2. **The hidden intents are mine.** The owner's transcripts were off-limits (classifier), so each intent extends sprint 1's distilled "what the user meant" line. Specifics I invented reward agents that ask or happen to guess. The sensitivity run shows they don't change the decision, but they do move individual cases.
3. **The judge decides most of the score**, with a single Sonnet vote per run gating `done`. Its verdicts read as consistent and specific (they cite the diff), but they weren't spot-checked against a human.
4. **The fake user is a model.** On Sonnet it answered every question asked and never leaked the note. It sometimes volunteers more than was asked: one nudge answer added "make the UPI merchant just the part before the @", and that run scored 1.0. One enhance answer was cleaned down to "your call" (scored 0). All 18 text answers are in `runs.jsonl` (`answer`, `raw_answer`).
5. **Turn 2 is rare** (18 of 252 runs; 13 of them security-discuss). So the fake user mostly helps enhance and hybrid through pop-ups (23 and 44 answered). Nudge only helps if the agent ends its turn with a question, which -p agents seldom do. That is the real headless behaviour, but it isn't the owner's interactive Desktop session.
6. **No plugin = mode `off`** (plugin loaded, hook returns at once). Verified to inject nothing, but it isn't the eval's built-in without-arm.
7. **The intent is in the agent's environment** (`EVAL_SIM_INTENT`). No trace mentioned it (env leaks 0), but an agent could have read it with `env`.
8. **Ceiling cases** (followup-budget, followup-quarter, security-discuss, remove-freeapi, sms-failing-test score ≈ 1.0 everywhere) carry no signal but stay in, as the contract drops only all-zero cases.

## Hand-over

- The kept work dir (`$TMPDIR/s2-work-46hw9u89`: final workspaces and rebuilt histories, no account data) is there for auditing verdicts; delete it when done.
- 272 kept eval dirs from 2026-11-28 20:17–20:19 sit in `/private/tmp/e-*`. They aren't from this stream. Their transcripts may hold account details, so whoever made them should delete them.
- `docs/STATE.md` is outside my lane; the coordinator should fold in: "sprint-2 fair eval: KEEP NUDGE (no mode beats no plugin outside noise)".
