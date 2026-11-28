# Sprint 2, stream P (plugin): report

Status 2026-11-29: P1 hybrid mode and P2 fake user are built, verified and committed (`b3ba423`). P3, the fix for the fake user leaking its intent, is built and tested but not live-checked (the eval stream re-checks leaks). P4 moves the fake user to Sonnet low (owner's decision); also not live-checked. `claude plugin test`: 120 pass, 0 fail. `claude plugin validate ./prompt-enhancer` passes; its only warning is the existing missing `author`. Forced live smokes (before P3): 4 of the 8 allowed `claude -p` runs, about $0.008 in all. This stream commits nothing itself.

## Files

| File | Change |
|---|---|
| `prompt-enhancer/hooks/instructions.js` | `ASK_INSTRUCTIONS` (hybrid's questions-only system prompt: `ACTION: pass` or `ACTION: ask` + 1–3 `Q:` lines, three examples). `INSTRUCTIONS_VERSION` v002 → v003. `INSTRUCTIONS` and `NUDGE` are unchanged. |
| `prompt-enhancer/hooks/register.js` | `MODES` gains `'hybrid'`. New hybrid branch. The model call and the ask loop now live in shared functions `draftReply($, e, system)` and `askAll($, e, questions, forced)`, so enhance behaves as before. P2: `askAll` uses the fake user when the mode is forced and `EVAL_SIM_INTENT` is non-blank, through `simAnswer()`. P4: the fake user has its own constants, `SIM_MODEL = 'sonnet'`, `SIM_EFFORT = 'low'`, `SIM_TIMEOUT_MS = 15000` and `SIM_MAX_TOKENS = 200`. |
| `prompt-enhancer/hooks/simuser.js` (new) | `SIM_USER_SYSTEM`, `simUserPrompt(intent, question, options = [])` and, from P3, `cleanSimAnswer(text, options = [])`. Plain module, no `$`; E3 imports the same exports. With no options (an agent's plain-text question, E3) the prompt has no `<options>` block. |
| `prompt-enhancer/tests/enhancer.test.ts` | +12 tests (7 hybrid, 5 fake user), plus the `inOrder()` helper for sequential model replies. P3 changed the hybrid fake-user test to cover a leaked answer. |
| `prompt-enhancer/tests/lib.test.ts` | +1 test for `simUserPrompt` with no options; P3: +10 `cleanSimAnswer` tests. |

## Behaviour

**Hybrid.** These steps apply after the gate and `sessionSkip` (both shared).
- Inject `NUDGE` every time.
- Call Haiku once with `ASK_INSTRUCTIONS`. Same model, effort, timeout, token cap and redacted input as enhance.
- If the reply is `ACTION: ask` with valid questions, run `askAll`: the same `isAskable`, `$.ui.ask`, 120 s budget and `[assumed]` fallback as enhance. Then add a second `<enhancer_notes>` block: `buildNotes({}, answers, unanswered)`, which is the standard header plus `Answers:` and/or `Assumptions:` only. Any Goal or Done lines in the reply are dropped.
- The same `MAX_NOTES_CHARS` (1,500) check as enhance, on the notes with every question assumed. Over it: `too-long`, which counts as a failure.
- If anything fails (unanswered, malformed, a draft-answering reply, too long, a denied or throwing call), inject `NUDGE` alone. The meta row records `skip_reason`.
- Summary line: `nudge · asks K`, or `nudge` when nothing was asked. The `[assumed]`-only case under `-p` also shows `nudge`.
- Meta rows: `action` is `nudge` or `ask`; `notes_chars` counts `NUDGE` plus the notes.

**Fake user.** This applies only when `EVAL_PROMPT_ENHANCER_MODE` forces a mode and `EVAL_SIM_INTENT` is non-blank.
- Each question goes to `$.model.complete({ model: 'sonnet', effort: 'low', system: SIM_USER_SYSTEM, prompt: simUserPrompt(intent, q, options), maxTokens: 200, timeoutMs: 15000 })`, never to `$.ui.ask`, and `isAskable` is ignored.
- P4: this was Haiku with a 4.5 s timeout until the owner switched it. In the eval stream's replays, Haiku got 2 of 4 tricky text questions wrong and Sonnet low got 4 of 4 right, at about 3–6 s per answer. Sonnet low also matches `fair.py`'s `SIM_MODEL`, which the harness checks before a run. Time inside `$.model.complete` doesn't count toward the 10 s hook limit. The everyday enhance/hybrid call stays on Haiku.
- The reply goes through `cleanSimAnswer` (P3, below).
- A failed answer (unanswered, denied, or `''` after cleaning) becomes an `[assumed]` line for that question only. Later questions are still asked.
- `asked` counts fake questions too.
- Unset or blank `EVAL_SIM_INTENT`, or no forced mode: nothing changes.

**P3, leak guard.** The eval stream's smoke 2 showed the fake user quoting its intent, saying "mismatch", or picking "Something else I will describe".
- **Prompt:** `SIM_USER_SYSTEM` now treats the intent as private background it never mentions. It asks for only the words the developer would type: no labels, quotes, reasoning or option comparison, and never a catch-all option ("say the thing itself"). Two examples: a non-catch-all own-words answer, and a terse "No".
- **Guard:** `cleanSimAnswer(text, options)` makes these changes:
  - keeps only the text before the first blank line;
  - keeps only what follows the last `Answer:`/`Reply:` label, and drops lines that echo `Question:`;
  - strips a leading list marker and surrounding quotes;
  - drops any line mentioning intent, mismatch, option(s) or "the agent", unless the line is exactly one of the options;
  - returns `''` for a catch-all ("Something else…", "Other", "I'll describe") or an empty result;
  - joins what's left into one line and caps it at 200 characters, cut at a word, plus "…".
- `simAnswer()` in register.js uses it.
- Leaks are dropped a whole line at a time, so a one-line leak with a real answer at its end becomes `''` (`[assumed]`) rather than a salvaged answer. Cutting by sentence would keep leak fragments like "… Answer the question … with the required answer."

## Test output (Definition of done branches)

```
(pass) hybrid ask: NUDGE plus a notes block with only the answers
(pass) hybrid ask, forced headless run: nobody to ask, questions become [assumed] lines
(pass) hybrid pass: NUDGE alone, one model call, no question
(pass) hybrid: a reply with notes but no questions adds nothing beyond NUDGE
(pass) hybrid model failure (unanswered): NUDGE alone, reason recorded
(pass) hybrid model failure (call denied): NUDGE alone, not skipped
(pass) hybrid notes over 1,500 chars: NUDGE alone, no question asked
(pass) fake user (forced enhance + EVAL_SIM_INTENT): each question answered by the model, no dialog, even headless
(pass) fake user in hybrid: NUDGE plus the cleaned answers; a leaked answer becomes [assumed]
(pass) fake user failure: a denied or unanswered answer becomes [assumed]; later questions are still asked
(pass) EVAL_SIM_INTENT without a forced mode: the person is asked, no fake user
(pass) forced mode with a blank EVAL_SIM_INTENT: as if unset, [assumed] lines and no fake-user call
(pass) simUserPrompt: a plain-text question (no options) has no <options> block
(pass) cleanSimAnswer "Neither option matches my intent exactly" -> ""
(pass) cleanSimAnswer "Mismatch: my intent says write to docs/s" -> ""
(pass) cleanSimAnswer "Question: … Answer: No, don't implement " -> "No, don't implement yet…"
(pass) cleanSimAnswer "Something else I will describe" -> ""
(pass) cleanSimAnswer "The API server" -> "The API server"
(pass) cleanSimAnswer "Only the export, keep the import at 10 s" -> "Only the export, keep the import at 10 s"
(pass) cleanSimAnswer "\"The API server\"\n\nI chose it because my " -> "The API server"
(pass) cleanSimAnswer "- Show all options" -> "Show all options"
(pass) cleanSimAnswer "Other" -> ""
(pass) cleanSimAnswer: capped at about 200 characters, cut at a word
 120 pass
 0 fail
Ran 120 tests across 3 files.
```

"Unchanged when `EVAL_SIM_INTENT` is unset" is covered by the existing forced headless enhance test (`[assumed]`, no dialog) and the existing ask tests, plus the two new negative tests.

## Live smokes (one forced run per mode)

Each run started from an empty scratch folder: `EVAL_PROMPT_ENHANCER_MODE=<mode> EVAL_SIM_INTENT='npm test fails in src/sum.js because sum() concatenates strings; fix sum() so the existing test passes, change nothing else' claude -p --plugin-dir <abs>/prompt-enhancer --model haiku --max-turns 1 --tools "" --setting-sources project --session-id <uuid> --debug-file … --output-format json 'fix it'`.
- The environment was cleared as in `child_env()`: every `CLAUDE*` variable except `CLAUDE_CODE_OAUTH_TOKEN`, and `ANTHROPIC_API_KEY`.
- `--setting-sources project` keeps the owner's installed copy of the plugin, which reads this same folder, and their user hooks out of the run. The debug log shows exactly one `prompt-enhancer@inline` module loaded.
- Script: the session scratchpad's `smoke.sh` (not in the repo).

| Mode | `$.ui.log` | Hook time | Haiku calls | Cost |
|---|---|---|---|---|
| enhance | `0 assumed · asks 1` | 1,590 ms | 2 (ask 779 ms, fake user 756 ms) | $0.0042 |
| hybrid | `nudge · asks 1` | 1,476 ms | 2 (746 ms, 681 ms) | $0.0013 |
| nudge | `nudge` | 23 ms | 0 | $0.0018 |
| off | none | 19 ms | 0 | $0.0007 |

`hook_additional_context` (from `prompt.submit`) in each transcript:

```
enhance: <enhancer_notes>
         Reading of the user's message above, drafted by their prompt-enhancer. It may be wrong; …
         Answers: What should be fixed? → Whatever is failing now (tests or build)
         </enhancer_notes>
hybrid:  NUDGE block (verbatim), then
         <enhancer_notes>
         Reading of the user's message above, …
         Answers: What should be fixed? → Whatever is failing now (tests or build)
         </enhancer_notes>
nudge:   NUDGE block only
off:     no hook_additional_context entry
```

The fake user picked the option that matches the intent and didn't reveal more (no `src/sum.js`, no `sum()`).

## Open / notes for the coordinator and stream E

- **P4 not live-checked:** the fake user's Sonnet call was checked by test only. The live smokes above ran with Haiku as the fake user. I checked `fair.py`'s `sim_setting()` against the new `register.js`: it reads `('sonnet', 'low')`.
- **P3 not live-checked:** no `claude -p` runs for P3, per the coordinator; the eval stream re-checks leaks in a mini smoke. The first four `cleanSimAnswer` cases are the smoke-2 leaks, verbatim.
- **Commit split (resolved):** the P1 commit `b6e2de7` imported `./simuser.js` before the file was committed. `b3ba423` committed it.
- **Hybrid size check (added at the owner's request):** hybrid now has the same `MAX_NOTES_CHARS` check as enhance. Too-long questions mean `NUDGE` alone, with `skip_reason: 'too-long'` in the meta row. This came after the smokes, so it is checked by test only.
- **Stray tool calls in `-p` runs:** the hybrid smoke's main turn tried a claude.ai connector tool (`mcp__claude_ai_Claude_Docs__read`). Those still load with `--tools ""` and `--setting-sources project`, so the run ended `error_max_turns` after the hook had finished. For E4 agent runs, `--strict-mcp-config` keeps those connectors out.
- **Transcripts on disk:** the smoke transcripts are normal session files under `~/.claude/projects/-private-tmp-claude-502-…-scratchpad-smoke-<mode>-work/`.
- `docs/STATE.md` is not updated by this stream (outside its paths).
