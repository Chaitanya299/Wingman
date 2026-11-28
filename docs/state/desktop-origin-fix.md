# Branch: desktop-origin-fix

## Focus
Apply Stream A's live Desktop correction to the `prompt-enhancer` mod: typed Desktop prompts are `composer` and can start with host `<system-reminder>` blocks; `sdk` is never a person. Merge into `main` (fast-forward from `e1a2a95`).

## Done on this branch
- Typed prompts behind leading host `<system-reminder>` blocks are gated and sent to Haiku without those blocks (`typedText()` in `lib.js`); the prompt Claude receives keeps them. Only-reminder prompts stay `tag`; mid-text tags and `<task-notification>` unchanged. The `*` bypass works behind a reminder (`stripBypass()`).
- `sdk` with a surface (Desktop host message) is skipped as `origin:sdk`, even when forced; headless `sdk` (`-p`) is enhanced only when `EVAL_PROMPT_ENHANCER_MODE` forces it, else `headless`. `isAskable` accepts `composer` and `bridge` only.
- Tests: 91 pass (15 new, 4 updated for `composer`); `claude plugin validate` passes. Report: `docs/sprint/reports/enhancer.md` ("Fix after Stream A's live Desktop test").

## Corrections to `docs/STATE.md` (main)
- The Desktop line under Done is wrong: typed Desktop prompts arrive as `origin.kind: 'composer'` (not `sdk`) and can start with host `<system-reminder>` blocks; host-injected messages are `sdk`. `$.ui.ask` draws its dialog in the Desktop Code tab (Stream A: answered after 27.6 s).
- Blocked: the "does `$.ui.ask` draw in the Desktop Code tab?" item is answered (yes); nothing else is blocked.

## Next up
- Merge this branch into `main`; not pushed (`origin` is public, pushing is the owner's call).
- Phase 3 behaviour check in a new Desktop session also covers this fix live.
