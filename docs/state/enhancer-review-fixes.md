# Branch: enhancer-review-fixes

## Focus
Review fixes and a 120 s question timeout for the `prompt-enhancer` mod (commit `f075db1`). Merge into `main`: the installed plugin reads `prompt-enhancer/` in place, so whichever branch is checked out is what every session runs.

## Done on this branch
- Adversarial review (5 lenses, 2 skeptics per finding): 13 confirmed findings. The 7 in the plugin are fixed here; the 6 in the eval harness and judge were fixed by Stream C (uncommitted, under `prompt-enhancer/evals/` and `tools/judge/`).
  - `*` bypass runs after the machine and `isMeta` checks and ignores `**bold**`; MCP `channel` messages are machine turns.
  - A `claude -p` started from a tool or hook (`CLAUDE_CODE_CHILD_SESSION`) is headless even with the desktop entrypoint.
  - History reads 100 rows, always keeps the owner's last request, and drops harness rows such as `<task-notification>`.
  - A bulleted "Here is…" or a line-start code fence counts as answering the draft; `parseReply` caps questions at 3; a note value can't close the notes block.
- Question timeout: `ASK_TIMEOUT_MS = 120000`, one budget for all of a prompt's questions; unanswered questions become `[assumed]` lines. Verified live (2026-11-28) that racing an open `$.ui.ask` against `$.clock.sleep` is not cut off by the 10 s hook limit.
- Tests: 78 pass (13 new); `claude plugin validate` passes.

## Corrections to `docs/STATE.md` (main)
- Phase 0 is done: `~/.claude/settings.json` backed up; every ruflo hook timeout converted from milliseconds to seconds (max now 30 s); the 3-line preference is in `~/.claude/CLAUDE.md`. Only the `/insights` snapshot is left for the owner.
- Installed for all projects as `prompt-enhancer@promptenh-local` (local marketplace in `.claude-plugin/marketplace.json`, read in place).
- `$.ui.ask` works inside `prompt.submit` in an interactive terminal session: the owner picked an answer after 14.7 s, and Esc rejects (Stream A checklist).

## In progress
- Eval comparison (Stream C): no plugin / nudge / enhance (ours, v002) / enhance (ALT build, frozen copy), 21 cases × 3 runs. Results go to `docs/sprint/reports/evals.md`.

## Next up
- Merge this branch into `main`.
- Owner: `/insights` snapshot, then the Phase 3 behaviour check (10 real prompts in a new Desktop session).
- Unverified: whether `$.ui.ask` draws its dialog in the Desktop Code tab.
