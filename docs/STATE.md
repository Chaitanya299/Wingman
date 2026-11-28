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
- Folder is a git repo. `main` holds the enhancer; `origin` (public `Chaitanya299/Wingman`) is 2 commits behind and holds no personal data (checked 2026-11-29).
- Phase 0: `~/.claude/settings.json` backed up (`settings.json.bak-2026-11-28-prompt-enhancer`); every ruflo hook timeout converted from milliseconds to seconds (longest now 30 s); the iTerm hook has a 5 s timeout; the 3-line preference is in `~/.claude/CLAUDE.md`.
- Phase 1 probe (Stream A): `docs/sprint/reports/probe.md`. `e.origin.kind` tells typed turns (`composer`, `sdk`, `bridge`) from machine turns; `'haiku'` → `claude-haiku-5-5`; `effort: 'low'` accepted; model call p50 1.65 s, p95 1.86 s. Owner checklist done: `$.ui.ask` works inside `prompt.submit` in an interactive terminal (answer after 14.7 s, Esc rejects); cron firings are `scheduled-trigger` with `isMeta`; `!` and `/cost` never fire it.
- Phase 2 enhancer v1 (Stream B): `prompt-enhancer/`, instructions v002, `claude plugin validate` passes. Live `-p` check: notes reach Claude as context, the hook adds 0.85–1.86 s (median 1.16 s) with the other prompt hooks on. Report: `docs/sprint/reports/enhancer.md`.
- Review fixes and question timeout (merged 2026-11-29, `f075db1`): 13 confirmed review findings fixed (7 in the plugin, 6 in the eval harness and judge); a scripted `claude -p` inside a session (`CLAUDE_CODE_CHILD_SESSION`) is headless; `ASK_TIMEOUT_MS = 120000` caps the wait for all of a prompt's questions, verified live not to trip the 10 s hook limit. 78 tests pass.
- Desktop app (2026-11-29, Stream A's Desktop probe): at prompt time a Desktop session reports `surfaces: ['desktop']` and typed prompts arrive as `origin.kind: 'sdk'`, so the adapters treat it as interactive (enhance and ask). At `session.start` it reports `isInteractive: false` with no surface yet, so neither is used. Harness notices delivered into a Desktop session are also `sdk` and start with `<system-reminder>`; the gate's tag check skips them.
- Eval comparison (Stream C, assumption mode, 21 cases × 3 runs, ≈ $70): Δ vs no plugin: nudge +0.082, enhance (ours, v002) +0.008, enhance (ALT) −0.013; every 95% CI includes 0. Pre-set rule: SWITCH TO NUDGE. Ours vs ALT +0.021, within noise. Nudge's lead is only in the 11 gap cases, where asking in text scores as a pass and the enhancers cannot ask (`$.ui.ask` rejects in eval), so the enhancers' question dialog was not measured. Details and caveats: `docs/sprint/reports/evals.md`.

## In progress
- `prompt-enhancer@promptenh-local` was installed for all projects (2026-11-28 14:30 UTC, local marketplace `.claude-plugin/marketplace.json`, read in place) but uninstalled at 14:44 UTC by an unknown session or the plugin UI. Reinstall, and which default mode (nudge per the eval rule, or enhance pending Phase 3), waits on the owner.

## Next up
- Owner: `/insights` snapshot (the before-baseline).
- Phase 3 behaviour check: 10 real interactive prompts in a new Desktop session (5 with a gap, 5 clear).
- Phase 4: two weeks of normal use, then compare `/insights`.

## Blocked / needs research
- Does `$.ui.ask` draw its dialog in the Desktop Code tab? The adapters enhance and ask there; unverified (Phase 3 covers it).

## Known issues
- A question dialog that hits the 120 s timeout stays open (`$.ui.ask` can't be cancelled); a late answer is ignored.
- No API flag tells a background Desktop session apart; questions there wait up to 120 s.
- `$.session.redact` doesn't mask `AKIA…` AWS keys.
- Haiku at `effort: 'low'` can return `empty-reply` on hard prompts; the hook fails open (prompt unchanged).
