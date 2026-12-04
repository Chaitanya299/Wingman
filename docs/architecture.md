# Architecture — <!-- updated: 2026-12-03 -->

Only what a new engineer can't read off the code at a glance. Not a file listing,
not a call graph, not a dependency inventory.

Status: built. Modes `nudge` (code default), `hybrid`, `enhance`, `rewrite` (ADR-0007, ADR-0008: ask-only), `off`.

## Entry points
- `prompt-enhancer/hooks/register.js` exports `register(on, options)` and registers one handler, `on('prompt.submit', …)`. Claude Code loads it through `prompt-enhancer/hooks/hooks.json` → `"modules": ["./register.js"]`.
- Development: `claude --plugin-dir ./prompt-enhancer`. Off switch: `claude plugin disable prompt-enhancer`.

## Module boundaries and ownership
- `prompt-enhancer/hooks/register.js` — the gate, the mode switch (`nudge` default, `enhance`, `hybrid`, `rewrite`, `off`; ADR-0006, ADR-0007), the Haiku call, validation, questions, emitting notes, and `/wingman-verbose` and `/wingman-try`. Touches only the current prompt; only `rewrite` mode replaces the user's text; never gives skill, agent or tool routing advice (ruflo and gstack own routing).
- `prompt-enhancer/hooks/rewrite.js` — rewrite mode's pure parts: the model input (`buildRewriteInput`), what never reaches the model (`rewriteSkip`), and what is accepted back (`parseRewrite`). `checks.js` — the checks on a question's options (`checkOptions`, used by the hook) and on a rewrite's text (`checkRewrite`, `checkAsk`, used by `tools/judge`); any failure sends the prompt as typed. Both have no `$`, so tests and `tools/judge/judge.py suite` import them.
- `prompt-enhancer/hooks/instructions.js` — the Haiku system prompts (`INSTRUCTIONS`, `ASK_INSTRUCTIONS`, `REWRITE_INSTRUCTIONS` with `REWRITE_EXAMPLES`) and the fixed `NUDGE` note. Edited by hand; bump `INSTRUCTIONS_VERSION` or `REWRITE_VERSION` on every edit.
- `prompt-enhancer/tests/` — `claude plugin test`: gate table, pure helpers, rewrite tables, checks, and hook tests with stubbed `$`.
- `~/.claude/CLAUDE.md` standing preference — 3 lines owned by the user, outside the plugin: notes may be wrong, the user's words win.
- `docs/` — plan, STATE, decisions. No code.

## Critical paths
- Skip — `prompt.submit` → gate matches (`/command`, `!`, leading `<tag>`, `*` bypass, short ack) → `next(e)`, no model call.
- Nudge (default) — `prompt.submit` → gate → `next({...e, context: [...context, NUDGE]})`, no model call.
- Enhance (opt-in) — `prompt.submit` → gate → `$.model.complete` (`'haiku'`, effort low, `timeoutMs`) → validate (`isAnswered`, `ACTION:` line, ≤1,500 chars) → `$.ui.log` → `next({...e, context})`.
- Hybrid (opt-in) — gate → questions-only Haiku call (`ASK_INSTRUCTIONS`) → Ask path → `NUDGE` plus answers; any model failure → `NUDGE` alone.
- Ask (enhance, hybrid) — … → `ACTION: ask` → `$.ui.ask` up to 3 times → answers into the notes (rejected → `[assumed]` lines) → `next({...e, context})`.
- Rewrite (ADR-0007, ask-only since ADR-0008) — gate → `$.session.messages({ last: 300 })` → `rewriteSkip` (secret, >1,800 chars, paste, `@file`, reply to Claude's question, not typed) → redact → `$.ui.status` → `$.model.complete` (`'haiku'`, low, 600 tokens, 6 s) → `parseRewrite` (r007+: `ACTION: keep`, or `ACTION: ask` and one Q line) → keep: `next(e)`; a question → `checkOptions` → `$.ui.ask` → `next({...e, text: leadOf(e.text) + typed + picked sentence})`; any skip, failure, check or no answer → `next(e)`. The reworded text is never sent.
- Fail open — any throw or timeout before `next` → Claude Code skips the hook → the prompt is sent as typed.

## Conventions that differ from the framework default
- Only `rewrite` mode changes `e.text`, and only by appending the answer to its one question (keeping the host's leading `<system-reminder>` blocks); every other mode only appends to `e.context`. Never return `{ drop }`.
- Do all fallible work (model call, `$.ui.ask`, `$.ui.log`) before `return next(...)`. A failure after `next` resolves is not skipped.
- Always pass `timeoutMs`: the hook's 10 s limit does not count time inside mods API calls.
- No `.catch` that drops: the default skip-on-error is the fail-open path.
- `$.store` is shared by every session on the machine: one key per session.
- Never call `claude -p` from the hook: it re-triggers the hooks.
