# STATE

## Current focus
Ship a Claude Code prompt-enhancer mod that turns rough prompts into short intent notes (goal, resolved references, done check, blocking questions) before the agent starts work.

## Shape
```mermaid
flowchart TD
  U[User types a prompt] --> M["prompt-enhancer mod (prompt.submit)"]
  M -->|"skipped, pass, or error"| A[Claude Code agent]
  M -->|"not skipped"| H["Haiku 5.5 via $.model.complete"]
  I[(Instructions file)] --> H
  H -->|"enhance: notes as context"| A
  H -->|ask| Q["$.ui.ask: up to 3 questions"]
  Q -->|"answers, or [assumed] lines"| A
```

## Done
- Plan researched, fact-checked and reviewed by Codex (2026-11-28): `docs/prompt-enhancer-plan.md`, mirrored in the Claude Doc "Prompt Enhancer for Claude Code – Plan".
- Folder is a git repo; `main` holds the enhancer (3 commits, not pushed).
- Phase 1 probe (Stream A): `docs/sprint/reports/probe.md`. `e.origin.kind` tells typed turns (`composer`, `sdk`, `bridge`) from machine turns; `'haiku'` → `claude-haiku-5-5`; `effort: 'low'` accepted; model call p50 1.65 s, p95 1.86 s.
- Phase 2 enhancer v1 (Stream B): `prompt-enhancer/`, instructions v002, 64 tests (42 gate decisions), `claude plugin validate` passes. Live `-p` check: notes reach Claude as context, the hook adds 0.85–1.86 s (median 1.16 s) with the other prompt hooks on. Report: `docs/sprint/reports/enhancer.md`.

## In progress
- Phase 5 eval harness (Stream C): built, suite loads 21 cases; model smoke not run yet. `docs/sprint/reports/evals.md`.

## Next up
- Phase 0: back up `~/.claude/settings.json`, set the ruflo UserPromptSubmit hook timeout 10000 → 10, add timeout 5 to the iTerm hook, take an `/insights` snapshot, add the 3-line standing preference to `~/.claude/CLAUDE.md`.
- Owner's probe checklist (~8 min): `docs/sprint/reports/probe-user-checklist.md`.
- Phase 3 behaviour check: 10 real interactive prompts (5 with a gap, 5 clear).

## Blocked / needs research
- Does `$.ui.ask` work inside `prompt.submit` in an interactive session? It rejects in `-p` (7 ms, questions become `[assumed]` lines); interactive needs the owner checklist.
- Does a Desktop Code-tab session report a surface? The adapters enhance and ask there either way; unverified.
- Does `prompt.submit` fire on `/loop` and scheduled tasks? (owner checklist)

## Known issues
- The existing ruflo UserPromptSubmit hook has `"timeout": 10000` (seconds, about 2.8 h) and the iTerm hook has none. Not fixed yet (Phase 0).
- `$.session.redact` doesn't mask `AKIA…` AWS keys.
- Haiku at `effort: 'low'` can return `empty-reply` on hard prompts; the hook fails open (prompt unchanged).
