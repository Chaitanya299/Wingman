# Stream B report: prompt-enhancer mod

2026-11-28, Claude Code 2.1.332. Status: **done.** Validate passes, 64/64 tests pass, and the live check ran after the owner's login: notes reach Claude, Haiku answers in 0.7–1.6 s, and instructions are now **v002** (v001 had one faithfulness bug, fixed and re-checked live).

## Files

| File | What it does |
|---|---|
| `prompt-enhancer/.claude-plugin/plugin.json` | Manifest: `prompt-enhancer` 0.1.0 |
| `prompt-enhancer/hooks/hooks.json` | `"modules": ["./register.js"]` |
| `prompt-enhancer/hooks/register.js` | The `prompt.submit` hook. Contract constants at the top. Order: mode → gate (+ headless skip) → nudge or model input (last 3 text turns + wrapped draft, ≤ 3,000 chars, `$.session.redact`) → `$.model.complete` (haiku, effort low, `timeoutMs` 4500, `maxTokens` 400, `system: [{ text: INSTRUCTIONS, cache: true }]`) → checks → ask flow → notes → `$.ui.log` → metadata → `return next({...e, context: [...]})`. Holds the session adapters and the metadata writer. |
| `prompt-enhancer/hooks/lib.js` | Pure helpers, no `$`: `gate(e)`, `parseReply(text)`, `buildNotes(p, answers, unanswered)`, `buildModelInput(messages, draft, maxChars)`, `summaryLine(notes, asks)` |
| `prompt-enhancer/hooks/instructions.js` | `INSTRUCTIONS` (v002: reply protocol, rules, 5 examples: feature, bug, follow-up reference, clear→pass, cold-start "fix it"→ask), `INSTRUCTIONS_VERSION = 'v002'`, `NUDGE` (~110 tokens, wrapped in `<enhancer_notes>`) |
| `prompt-enhancer/tests/gate.test.ts` | 42 table-driven gate decisions |
| `prompt-enhancer/tests/enhancer.test.ts` | 22 hook tests: required cases 2–13, plus bypass, ack, headless, prune, and the coordinator's 2 desktop-adapter cases |

The coordinator later patched `register.js` (adapters, from the probe), `lib.js` (summary line without the doubled `enhancer: ` prefix) and the tests to match. I kept those changes. At the owner's request I deleted `.claude/rules/prompt-enhancer.md` (it came from the stood-down team's ADRs and conflicted with CONTRACT.md).

## Behaviour notes

- **Gate** returns a skip reason or null: `empty`, `bypass` (`*`, stripped via `next({...e, text})`), `command` (`e.command` from the engine, or `/name`; `/Users/me/app is broken` is not one), `bash` (`!`), `tag` (leading lowercase hyphenated tag such as `<task-notification>`; `<UserCard> shows…` still goes to the model), `meta` (`e.isMeta`), `origin:<kind>` (task-notification, scheduled-trigger, peer, peer-send-message, projects-relay, coordinator, observer, observer-activity, auto-continuation, and `plugin` without `asUser`), `image`, `ack` (≤ 4 words from an ack list, or a lone option letter/number). Fake keys, long logs, specs and non-English prompts go to the model.
- **Skip reasons go to the debug log** (`$.ui.log(…, { to: 'debug' })`); only an enhanced prompt (or nudge) gets a transcript line.
- **Checks → unchanged**: `!r.isAnswered` (`model:<reason>`), no `ACTION:` first line or an unknown non-bullet line (`malformed`), `ACTION: pass`, no fields (`empty`), notes > 1,500 chars counting every question as `[assumed]` (`too-long`), "Here is / Here's / I'd be happy / Sure, / Certainly, / Of course" at a line start or a code fence (`answered-draft`).
- **Ask flow**: `$.ui.ask(q, { options, header: 'Enhancer' })`; after the first rejection the rest are assumed without asking. Answers → `Answers: q → a; …`; unanswered → appended to `Assumptions:` as `[assumed] q: <first option>`.
- **Metadata**: `enhancer:meta:<sessionId>`, ≤ 50 rows, contract fields only, no prompt text; skips write rows too; `off` writes nothing. Earlier `<enhancer_notes>`/`<system-reminder>` blocks are stripped from the history sent to Haiku.

## Contract deviations (and why)

1. **Adapters**: three, not two. `forcedMode($)`, `isHeadless($)` (the contract's headless skip needs its own check), `isAskable($, e)` (takes `e` for `e.origin.kind`). The coordinator has since filled them from the probe: desktop (`CLAUDE_CODE_ENTRYPOINT=claude-desktop`) is never headless; `composer`/`sdk`/`bridge` are askable outside headless.
2. **`META_SESSIONS = 100` pruning** (extra constant): `$.store` is one 4 MiB file shared by every session; at ~7.5 KB per session it would fill after ~550 sessions, and a rejected `store.set` before `next` would silently disable the enhancer. The write is also try/caught (debug-logged).
3. **Extra constants** `MODES`, `HISTORY_MESSAGES = 8`, `META_ROWS = 50`. No contract name changed.
4. **Prompt caching probably hits** (corrected after Stream A's probe): a 4,297-char cached system read 1,519 cached tokens on every call after the first. v002 is 3,839 chars, so it likely clears Haiku 5.5's minimum too, but I haven't checked `usage` for v002.
5. **`asks K` counts attempted asks**: under `-p` the dialog rejects at once, so the line says `asks 1` with the question turned into an `[assumed]` line.

## Verification

```
$ claude plugin validate ./prompt-enhancer
  ❯ ./register.js hooks: prompt.submit
  ❯ ./register.js gating hook without .catch: prompt.submit      ← intended: fail open
  ❯ ./register.js calls: $.env.get (via forcedMode), $.model.complete, $.session.id (via writeMeta),
    $.session.messages, $.session.redact, $.session.surfaces (via isAskable, isHeadless), $.store.delete,
    $.store.get, $.store.keys, $.store.set (via writeMeta), $.ui.ask, $.ui.log
  ❯ ./register.js env reads: CLAUDE_CODE_ENTRYPOINT, EVAL_PROMPT_ENHANCER_MODE
✔ Validation passed with warnings   (author missing; directory-only README/LICENSE/icon checks)

$ cd prompt-enhancer && claude plugin test          (after v002)
 64 pass
 0 fail
Ran 64 tests across 2 files. [0.30s]
```

### Live check (12 of 12 allowed `claude -p` runs)

Each run: `EVAL_PROMPT_ENHANCER_MODE=enhance claude -p --plugin-dir ./prompt-enhancer --model haiku --max-turns 1`, tools disallowed, an empty scratch project (not this repo), `--debug-file`, and `--append-system-prompt` telling Claude to quote verbatim any `<enhancer_notes>` it received. That keeps the draft unchanged and proves receipt.

- **Runs 1–3, before login**: auth failed. They still showed: the module loads (`events: prompt.submit`); nudge mode puts the NUDGE block on the user message as `hook_additional_context` from `prompt.submit` with the text untouched; `'haiku'` resolves to `claude-haiku-5-5`; a failed model call fails open (`enhancer: model:api-error`).
- **Runs 4–9, v001, after login**. Each line gives the draft, what Claude quoted back, and the time inside Haiku / the whole hook:

| Draft | Notes Claude quoted back | Haiku / hook |
|---|---|---|
| add a dark mode toggle to settings, maybe remember the choice | Goal ✓, but **"[assumed] the choice is persisted across reloads, since 'maybe…' is optional"**: a "maybe" turned into a requirement ✗ | 1,251 / 1,424 |
| fix it | `Assumptions: [assumed] What should be fixed?: Whatever is failing right now (tests or build)` (ask → rejected under -p) ✓ | 834 ms / 1,005 ms |
| bump axios to 1.7.9 in package.json and run npm test | `NONE` (pass) ✓ | 693 / 854 |
| agrega paginación a la lista de usuarios, 20 por página | Spanish values ✓, but **"[assumed] el conteo de páginas respeta los filtros activos"**: invented scope, traced to "with active filters" in example 1 ✗ | 1,288 / 1,442 |
| the login page is slow sometimes | Goal + `[assumed] Which part… is slow: the initial page load, or the sign-in request…?: Initial page load` ✓ | 987 / 1,158 |
| ready-made rate-limit spec (paths, limits, test, done check) | `NONE` (pass) ✓ | 767 / 924 |

- **v002** (one revision): rule "never turn maybe/could/later into a requirement: write `[assumed] <part> is optional; leave it out unless the user confirms`"; rule "assumptions only narrow scope or pick between readings; they never add work"; dropped "with active filters" from example 1. **Runs 10–12**:

| Draft | Notes Claude quoted back | Haiku / hook |
|---|---|---|
| add a dark mode toggle to settings, maybe remember the choice | `Goal: Add a dark mode toggle to the settings page.` · `Done when: [assumed] toggling dark mode switches the app's theme immediately` · `Assumptions: [assumed] remembering the choice across reloads is optional; leave it out unless the user confirms; [assumed] the toggle lives in the existing settings page` ✓ | 1,009 / 1,156 |
| agrega paginación a la lista de usuarios, 20 por página | Goal/Done when in Spanish; `[assumed] … sin cambiar sus filtros ni su orden` (narrows, adds nothing) ✓ | 1,171 / 1,371 |
| add search to the products page, could also do filters later | `[assumed] filters are optional; leave them out unless the user confirms` ✓ | 1,638 / 1,859 |

Verdict: v002 notes are 40–75 words, keep identifiers exact, stay in the prompt's language, and add no requirements across all three re-checks; clear prompts and specs pass. Hook latency over the 9 model runs: median 1.16 s, max 1.86 s, so under the plan's 2.5 s p95 bar on this small sample. Per-run cost of the whole `-p` turn (main turn included): $0.006–0.008.

## Open items for the coordinator

- Stream A's probe agrees with the merged adapters. The one open point is the owner's checklist item "does a Desktop session report a surface?". Stream A's `isAskable` needs `surfaces().length > 0`; the merged one also treats `CLAUDE_CODE_ENTRYPOINT=claude-desktop` as not headless, so it still enhances (and asks) if Desktop reports none.
- `$.session.redact` does not mask `AKIA…` AWS keys (Stream A). They reach Haiku the same way they already reach the main turn; no change made.
- Stream A saw `effort: 'low'` still think: 15 of 20 hard prompts came back `empty-reply`. The hook treats that like any `!r.isAnswered` (prompt unchanged, `model:empty-reply` in the debug log and metadata), and the 4.5 s timeout caps the wait.

- The follow-up-reference case ("same for reports") was checked by tests and a proxy only, not live: a `-p` history would only hold the quote-only harness turns.
- No live test of `$.ui.ask` with a person answering. That's the owner's Phase 3 check, and per the adapters it now asks in desktop and terminal sessions.

## Fix after Stream A's live Desktop test (2026-11-29)

Stream A found that typed Desktop prompts are origin `composer` (not `sdk`) and can start with host `<system-reminder>` blocks, while `sdk` there is a host-injected message. Two bugs followed, both fixed:

1. **Typed Desktop prompts behind a host reminder were skipped as `tag`.** New pure `typedText()` in `lib.js` drops only *leading* `<system-reminder>` blocks; `gate()` and the model's draft use it, so mid-text tags and `<task-notification>` behave as before. A message that is only reminders is still `tag` (harness text). `stripBypass()` removes the `*` after those blocks and keeps them in `e.text`.
2. **`sdk` was treated as a person.** New adapter `sessionSkip($, e, forced)` in `register.js`: `sdk` with a surface (the desktop app) is a host-injected message, skipped as `origin:sdk` even in forced mode; `sdk` headless is a `-p` prompt, enhanced only when `EVAL_PROMPT_ENHANCER_MODE` forces a mode (eval arms), otherwise `headless`, including a `-p` child that inherits the desktop entrypoint. Other origins keep the `isHeadless` check. `isAskable` accepts only `composer` and `bridge`.

Tests: 8 new gate rows and 7 new hook tests (host message skipped with no question, also when forced; typed prompt behind a reminder enhanced, reminder kept, model sees only the typed text; bypass behind a reminder; headless `-p` with the inherited entrypoint; headless via `bridge`). 4 hook tests that used `sdk` for Desktop typing now use `composer`. `claude plugin validate` passes; `claude plugin test`: **91 pass, 0 fail** (3 files). Not live-tested in Desktop yet.
