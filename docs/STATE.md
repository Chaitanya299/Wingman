# STATE

## Current focus
Ship a Claude Code prompt-enhancer mod that turns rough prompts into short intent notes (goal, resolved references, done check, blocking questions) before the agent starts work.

## Shape
```mermaid
flowchart TD
  U[User types a prompt] --> M["prompt-enhancer mod (prompt.submit)"]
  M -->|"nudge (default): fixed note; skip or error: unchanged"| A[Claude Code agent]
  M -->|"enhance or hybrid"| H["Haiku 5.5 via $.model.complete"]
  I[(Instructions file)] --> H
  H -->|"enhance: notes as context"| A
  H -->|ask| Q["$.ui.ask: up to 3 questions"]
  Q -->|"answers, or [assumed] lines"| A
```

## Done
- Plan researched, fact-checked and reviewed by Codex (2026-11-28): `docs/prompt-enhancer-plan.md`, mirrored in the Claude Doc "Prompt Enhancer for Claude Code – Plan".
- Folder is a git repo. `main` holds the enhancer; `origin` (public `Chaitanya299/Wingman`) has `main` through `7f9ab81` (pushed 2026-11-29 after a personal-data scan; the one home path found was rewritten out of the unpushed commits first).
- Phase 0: `~/.claude/settings.json` backed up (`settings.json.bak-2026-11-28-prompt-enhancer`); every ruflo hook timeout converted from milliseconds to seconds (longest now 30 s); the iTerm hook has a 5 s timeout; the 3-line preference is in `~/.claude/CLAUDE.md`.
- Phase 1 probe (Stream A): `docs/sprint/reports/probe.md`. `e.origin.kind` tells typed turns (`composer` in the terminal and Desktop, `bridge` for Remote Control) from everything else; `sdk` is never a person (`-p`, or a Desktop host message); `'haiku'` → `claude-haiku-5-5`; `effort: 'low'` accepted; model call p50 1.65 s, p95 1.86 s. Owner checklist done: `$.ui.ask` works inside `prompt.submit` in an interactive terminal (answer after 14.7 s, Esc rejects); cron firings are `scheduled-trigger` with `isMeta`; `!` and `/cost` never fire it.
- Phase 2 enhancer v1 (Stream B): `prompt-enhancer/`, instructions v002, `claude plugin validate` passes. Live `-p` check: notes reach Claude as context, the hook adds 0.85–1.86 s (median 1.16 s) with the other prompt hooks on. Report: `docs/sprint/reports/enhancer.md`.
- Review fixes and question timeout (merged 2026-11-29, `f075db1`): 13 confirmed review findings fixed (7 in the plugin, 6 in the eval harness and judge); a scripted `claude -p` inside a session (`CLAUDE_CODE_CHILD_SESSION`) is headless; `ASK_TIMEOUT_MS = 120000` caps the wait for all of a prompt's questions, verified live not to trip the 10 s hook limit. 78 tests pass.
- Desktop app (2026-11-29, Stream A's live Desktop check with the owner): typed prompts arrive as `origin.kind: 'composer'` with `surfaces: ['desktop']`, and can start with host `<system-reminder>` blocks such as "Linked sessions now…"; host-injected messages are `sdk`. `$.ui.ask` draws its dialog in the Desktop Code tab. At `session.start` Desktop reports `isInteractive: false` with no surface yet, so neither is used.
- Desktop origin fix (merged 2026-11-29, `7f0e8af` + `e480cc2`): the gate and the Haiku draft use the typed text with leading host `<system-reminder>` blocks stripped (including ones whose opening tag has attributes); a prompt that is only host blocks is `tag`; `sdk` with a surface is skipped as `origin:sdk`, headless `sdk` is enhanced only when forced for evals; `isAskable` accepts `composer` and `bridge` only. 94 tests pass. Checked against every prompt the probe recorded on this machine (the probe clips text at 400 characters, so full-length notes were checked by constructed cases).
- Eval comparison (Stream C, assumption mode, 21 cases × 3 runs, ≈ $70): Δ vs no plugin: nudge +0.082, enhance (ours, v002) +0.008, enhance (ALT) −0.013; every 95% CI includes 0. Pre-set rule: SWITCH TO NUDGE. Ours vs ALT +0.021, within noise. Nudge's lead is only in the 11 gap cases, where asking in text scores as a pass and the enhancers cannot ask (`$.ui.ask` rejects in eval), so the enhancers' question dialog was not measured. Details and caveats: `docs/sprint/reports/evals.md`. Superseded by the sprint 2 fair eval.
- Sprint 2 plugin (merged 2026-11-29, `82400d0`): nudge is the everyday default (`PROMPT_ENHANCER_MODE` overrides), and the plugin is reinstalled user-wide with it. New `hybrid` mode: the nudge note plus Haiku questions only (`ASK_INSTRUCTIONS`). Eval-only fake user (`hooks/simuser.js`, Sonnet low, `EVAL_SIM_INTENT`). 120 tests pass.
- Sprint 2 fair eval (`prompt-enhancer/evals/fair.py`, $24.96): a fake user answers every question in every arm, pop-up or text, and only the final work is graded. 20 cases × 3 runs: off 0.747, nudge 0.737, enhance 0.646, hybrid 0.783; every Δ inside noise; pre-set rule keeps nudge. Sprint 2 spend $30.72 of the $60 cap. Report: `docs/sprint2/reports/evals.md`.
- Verbose mode (2026-11-29): `/wingman-verbose [on|off]` shows, as a dim line the model never reads, exactly what each prompt got (or `added nothing (reason)`). One flag in the shared store, so it applies to every session in every project; on by default (owner, 2026-11-29), `/wingman-verbose off` turns it off. Checked live under `claude -p` with a test copy; how the Desktop app draws the line is not yet seen. 127 tests pass.

## In progress
- None.

## Next up
- Owner: `/insights` snapshot (the before-baseline).
- Phase 3 behaviour check: 10 real interactive prompts in a new Desktop session (5 with a gap, 5 clear); it also exercises the Desktop origin fix live.
- Phase 4: two weeks of normal use, then compare `/insights`.

## Blocked / needs research
- Nothing blocked. Untested: how VS Code extension prompts arrive; if they are `sdk`, the enhancer would skip them there.

## Known issues
- A question dialog that hits the 120 s timeout stays open (`$.ui.ask` can't be cancelled); a late answer is ignored.
- No API flag tells a background Desktop session apart; questions there wait up to 120 s.
- `$.session.redact` doesn't mask `AKIA…` AWS keys.
- Haiku at `effort: 'low'` can return `empty-reply` on hard prompts; the hook fails open (prompt unchanged).
- Nudge alone doesn't beat no plugin in the fair eval (Δ −0.010): the default rests on the pre-set rule, not a measured gain.
- The eval fake user sometimes volunteers extra intent detail in its answers.
- 272 sprint-1 eval sandbox dirs (`/private/tmp/e-*`) and the sprint-2 kept work dir remain and may hold account config; delete on the owner's OK.
