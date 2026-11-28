# Sprint 2, stream P (plugin): report

Status 2026-11-29: P1 hybrid mode and P2 fake user are both built and verified. `claude plugin test`: 110 pass, 0 fail. `claude plugin validate ./prompt-enhancer` passes; its only warning is the existing missing `author`. Forced live smokes: 4 of the 8 allowed `claude -p` runs, about $0.008 in all. Nothing committed by this stream.

## Files

| File | Change |
|---|---|
| `prompt-enhancer/hooks/instructions.js` | `ASK_INSTRUCTIONS` (hybrid's questions-only system prompt: `ACTION: pass` or `ACTION: ask` + 1–3 `Q:` lines, three examples). `INSTRUCTIONS_VERSION` v002 → v003. `INSTRUCTIONS` and `NUDGE` are unchanged. |
| `prompt-enhancer/hooks/register.js` | `MODES` gains `'hybrid'`. New hybrid branch. The model call and the ask loop now live in shared functions `draftReply($, e, system)` and `askAll($, e, questions, forced)`, so enhance behaves as before. P2: `askAll` uses the fake user when the mode is forced and `EVAL_SIM_INTENT` is non-blank, through `simAnswer()` and `SIM_MAX_TOKENS = 200`. |
| `prompt-enhancer/hooks/simuser.js` (new, 16 lines) | `SIM_USER_SYSTEM` and `simUserPrompt(intent, question, options = [])`. Plain module, no `$`. With no options (an agent's plain-text question, E3) the prompt has no `<options>` block. |
| `prompt-enhancer/tests/enhancer.test.ts` | +12 tests (7 hybrid, 5 fake user), plus the `inOrder()` helper for sequential model replies. |
| `prompt-enhancer/tests/lib.test.ts` | +1 test: `simUserPrompt` with no options. |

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
- Each question goes to `$.model.complete({ model: 'haiku', effort: 'low', system: SIM_USER_SYSTEM, prompt: simUserPrompt(intent, q, options), maxTokens: 200, timeoutMs: 4500 })`, never to `$.ui.ask`, and `isAskable` is ignored.
- Whitespace in the answer is collapsed to one line.
- A failed answer (unanswered, denied, empty) becomes an `[assumed]` line for that question only. Later questions are still asked.
- `asked` counts fake questions too.
- Unset or blank `EVAL_SIM_INTENT`, or no forced mode: nothing changes.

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
(pass) fake user in hybrid: NUDGE plus the fake answers
(pass) fake user failure: a denied or unanswered answer becomes [assumed]; later questions are still asked
(pass) EVAL_SIM_INTENT without a forced mode: the person is asked, no fake user
(pass) forced mode with a blank EVAL_SIM_INTENT: as if unset, [assumed] lines and no fake-user call
(pass) simUserPrompt: a plain-text question (no options) has no <options> block
 110 pass
 0 fail
Ran 110 tests across 3 files.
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

- **Commit split:** `b6e2de7` (P1) already contains the P2 lines in `register.js`, including `import … from './simuser.js'`, but `hooks/simuser.js` is still untracked. So `b6e2de7` on its own fails to load the module. The working tree and the owner's live install are fine. Commit `hooks/simuser.js` with the two test files as P2.
- **Hybrid size check (added at the owner's request):** hybrid now has the same `MAX_NOTES_CHARS` check as enhance. Too-long questions mean `NUDGE` alone, with `skip_reason: 'too-long'` in the meta row. This came after the smokes, so it is checked by test only.
- **Stray tool calls in `-p` runs:** the hybrid smoke's main turn tried a claude.ai connector tool (`mcp__claude_ai_Claude_Docs__read`). Those still load with `--tools ""` and `--setting-sources project`, so the run ended `error_max_turns` after the hook had finished. For E4 agent runs, `--strict-mcp-config` keeps those connectors out.
- **Transcripts on disk:** the smoke transcripts are normal session files under `~/.claude/projects/-private-tmp-claude-502-…-scratchpad-smoke-<mode>-work/`.
- `docs/STATE.md` is not updated by this stream (outside its paths).
