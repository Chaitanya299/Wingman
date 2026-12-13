Task: P0-5 round 2, the review's findings
Phase: 0 (P0-5)
Goal: fix the switch-test harness so a live run can't misreport a turn. The review (handoffs/P0-5-review.md) needs changes: one medium finding and five lows.

You own only evals/switch-tests.ts and evals/switch-tests.test.ts.

**Hard rule while the baseline runs:**
- The baseline's snapshot covers this repo. Do not create, delete or rename any file in the repo, and do not commit.
- Editing your two existing files is fine.
- Run output goes to evals/runs/, which is git-ignored.
- No live run until the lead says go.

The reviewer's findings, word for word:

1. **Medium: a fallback model goes undetected and corrupts that turn's numbers.**
   - Jarvis's tracked settings (~/jarvis HEAD 7a86cd7, `.claude/settings.json`) set `fallbackModel: ["claude-sonnet-5-5","claude-haiku-5-5"]`. The run loads them through `--setting-sources project`, and its `--settings` (switch-tests.ts:352) doesn't override them.
   - The model check (switch-tests.ts:275) reads only the init event's model (:180), and the init event names the requested model. If Opus is overloaded and Claude Code falls back:
     - the check still passes;
     - `readTurn` takes `main` under the init model (:183-184), so the turn's tokens come out as zero or partial, and the real usage lands in `others`;
     - (b) can print "cold" (:308);
     - (c)'s verdict is credited to the wrong model.
   - replay.ts already has `mainModels()`, which reads each assistant message's model, and counts `off_model` from it.
   - Smallest fix: import `mainModels` and stop when any main-thread assistant message's model doesn't start with `MODELS[step.tier]`. Optionally also stop when `main` has no prompt tokens.
   - Not verified: whether Claude Code honours `fallbackModel` from project settings in `-p`. Only a live run would show it, and the check is cheap either way.
2. **Low: some guards are not tested.**
   - These changes fail no test:
     - removing the 360 s wait before A4, or measuring it from A1 instead of A2. This is the core of (b), and the tests run with `--return-after-s 0`;
     - `s.next` never growing (the cap when tokens run larger than estimated);
     - the per-turn `max_budget_usd` not being passed down;
     - a probe's cost not being counted;
     - probes continuing after one cost money;
     - the run passing no visible text to the leak check.
   - No test covers removal after a thrown error or Ctrl-C.
   - Smallest fix: in the full-run test, run with `--return-after-s 1` and assert A4's `since_same_model_s >= 1`. Add one fake mode that writes a code word into A1's visible reply, and expect "leaked". Add one cap case where the fake's tokens exceed the guess.
3. **Low: the cap can be passed by a small amount, in three places.**
   - **First turn of each session:** it is priced from guesses, `BASE_TOKENS_GUESS` 20K and 3 characters per token (:47, :98). The logbook is 300,045 characters, so it is 100K tokens at 3, 120K at 2.5 and 150K at 2 characters per token.
   - **Session B:** its first turn ignores session A's measured size (:244).
   - **Output and probes:** thinking at xhigh effort has no output bound beyond OUT_GUESS, and probes are not checked against the cap (up to $0.05 each, :228).
   - Smallest fix: start session B's `next` at the larger of the guess and A1's measured prompt tokens, and skip a probe when `spent + 0.05 > cap`.
4. **Low: ways a result could be misread.**
   - **(a) is not comparable across models.**
     - The system prompt and tools prefix is the same in both sessions. Opus will most likely already have that prefix cached from A1, A2 and A4, so B2's "share of the prompt" will be under 100%.
     - A3 on Sonnet starts fully cold. A5 on Haiku is cold too, unless a probe reached Haiku.
     - Fix: report the conversation part (prompt tokens minus cache read) per row, or say so in the write-up.
   - **(b) "cold" doesn't prove the TTL ran out.** A cold or partial A4 can also come from Claude Code rewriting the history after the Sonnet turn, for example by dropping Opus's thinking blocks. Read A4's cache read against A2's prompt size, together with A4's (c) verdict.
   - **(c) has three edge cases:**
     - `not-in-reasoning` is ambiguous when the thinking summary leaves a word out;
     - `carried` doesn't check that the word belongs to the label asked;
     - an answer that repeats an earlier visible answer counts as `leaked` (void) when it is simply wrong.
   - **/usage:** if the first probe reaches the model (cost > 0) and the model's reply has a line with a %, the summary still says "gave plan figures" (:318). Fix: treat a probe that cost money as having no figures.
5. **Low (privacy, stage 2): absolute local paths could reach a public file.**
   - summary.md's meta block (:295, :356) carries absolute paths for `repo`, `worktree` and `session_folder`, which include the username.
   - evals/switch-tests.md is not git-ignored (`git check-ignore` gives no match), and the repo's origin is public.
   - Fix: print the paths as `~`-relative in `summaryMarkdown`, or tell the builder not to copy the meta block.
6. **Low: "one request per turn" is assumed, not checked.** Neither `result.num_turns` nor the init event's tool list is recorded. Smallest fix: record both, and stop if `num_turns > 1` or any tool is listed.

Lead's decisions: fix all six.
- 1: stop on any main-thread message whose model doesn't match, and also stop when `main` has no prompt tokens.
- 2: add the three tests named.
- 3: both fixes.
- 4:
  - report the conversation part per row;
  - a probe that cost money gives no figures;
  - (c): `carried` checks that the word belongs to the label asked, and the verdict text names its limits;
  - the (b) and (c) caveats go in evals/switch-tests.md when it is written.
- 5: `~`-relative paths.
- 6: record both, and stop as suggested.

Done when:
- `bun test evals/switch-tests.test.ts` and `bun run test` pass, and `bunx tsc --noEmit -p .` is clean;
- removing each new guard makes a test fail. Say which test;
- `--estimate` still prints the plan.

Report the diff in lines per file.

---

## Round 3 (developer: "One more fix round", 13 December)

The handoff for round 3 is added here instead of in a new file: the baseline's snapshot covers `git status --porcelain`, so no new file can be created during a pass. The same hard rule applies: no file is created, deleted or renamed in the repo, nothing is committed, and nothing runs live.

The reviewer's round 2 findings, word for word:

**1. Low (new, in the 4(c) fix): `wrong-label` is reported for correct answers in two common layouts.**
- **Where:** evals/switch-tests.ts:180 and :185-195. `nearestLabel` picks whichever label is closest. In prose, the closest label is often the next or previous pair's label, not the word's own.
- **Evidence:** I called `carryVerdict` in scratch on made-up reasoning, one word per label:

  | Layout | Result |
  | --- | --- |
  | "NORTH: w1, SOUTH: w2, …" | all 4 `carried` |
  | "w1 (north), w2 (south), …" | all 4 `carried` |
  | "w1 for north, w2 for south, w3 for east and w4 for west" | NORTH `carried`; SOUTH, EAST, WEST `wrong-label` |
  | "For north the word is w1; for south it is w2; …" | NORTH, SOUTH, EAST `wrong-label`; WEST `carried` |
  | "Labels NORTH, SOUTH, EAST, WEST. Words: w1, w2, w3, w4." (no pairing in reach) | 3 of 4 `wrong-label`, not `in-reasoning` |

  Thinking summaries are prose, so the "for" and "is" layouts are likely. A4, the Sonnet-to-Opus check, would then read `wrong-label`. Both verdicts still mean the word was in the reasoning, so "was it seen" survives. But the summary's (c) column would say the model gave another label's word when it didn't.
- **Smallest fix:** return `wrong-label` only when the pairing is clear. For example, take a match against the asked label first (`LABEL\W{1,4}word`, `word\W{1,3}(for\W+)?LABEL`, `LABEL[^.;]{0,20}\bis\W+word`); otherwise fall back to `in-reasoning`. Add the "for" and "is" layouts to the `carryVerdict` test. An even smaller option: drop `wrong-label`, record the nearest label before and after the word in the row, and judge the pairing by hand in the write-up.

**2. Low (finding 5 only partly fixed): the username is still in the summary.**
- **Where:** switch-tests.ts:377 replaces only `homedir()`. `session_folder` (:381, :410) is `~/.claude/projects/` plus the worktree path with every non-alphanumeric character turned into a dash.
- **Evidence:** I computed it in scratch for the default worktree. It prints as `~/.claude/projects/-Users-<username>-jarvis-worktrees-p05-switch`, and the username is in it. The test (switch-tests.test.ts:160) checks only `not.toContain(homedir())`, and its worktree is under the temp folder, so it can't see this. evals/switch-tests.md is still not git-ignored (`git check-ignore` finds no rule).
- **Smallest fix:** also replace the dashed home in `summaryMarkdown`, e.g. `.replaceAll(homedir().replace(/[^A-Za-z0-9]/g, '-'), '-~')`. Add one unit test that calls `summaryMarkdown` with a meta holding that dashed path.

**3. Low (test gaps beyond the three tests the brief asked for):** these mutations fail no test.
- M21: a probe's cost is not added to `spent` (:267).
- M20b: `max_budget_usd` is the whole cap rather than what is left (:291). The driver does refuse a missing budget, so removing it entirely is caught by 11 tests.
- M26: the values in the "uncached" column (:346); only the header is checked.
- M30: `since_same_model_ms` set to a constant (:295). The wait itself is caught by the A2-end check (test :130-131).
- **Smallest fix:** in the leak test (FAKE_USAGE_MODEL, probe $0.001), assert `meta.spent` includes the probe. In the full test, assert each turn's `--max-budget-usd` equals the cap minus what was spent before it.

**On num_turns (reviewer):** "Optional, removes the risk: apply the num_turns stop only on a session's first turn, where both readings must give 1, and just record it on resumed turns. There the message-id count, taken from that run's own stream, already catches a second request."

Lead's decisions:
- 1: take the even smaller option.
  - Drop `wrong-label`.
  - `carried` means the answered word is in A1's reasoning.
  - Each row records the nearest label before and after the word.
  - The write-up judges the pairing by hand.
  - Keep `not-in-reasoning` and `leaked` and their stated limits.
  - Update the test and the summary legend.
- 2: the smallest fix, plus its unit test.
- 3: add asserts for all four: M21, M20b, M26 and M30. For M26, check at least one row's uncached value against prompt tokens minus cache read. For M30, check that A4's `since_same_model_ms` follows A2's end.
- num_turns: apply the stop only on a session's first turn. On resumed turns, record it and keep the message-id check. Update the test.

Done when:
- `bun test evals/switch-tests.test.ts` and `bun run test` pass, and `bunx tsc --noEmit -p .` is clean;
- removing each new guard or assert makes a test fail. Name the test;
- `--estimate` is unchanged;
- `git status --porcelain` is unchanged.

Report the diff in lines per file.
