Task: P0-4 part 1 re-review (round 6), fixes only
Phase: 0, baseline
Goal: Check ONLY that your round-5 findings 1 to 6 are fixed as decided, and that the fixes broke nothing earlier. The developer chose a fixes-only review (5 December 2026): no new sweep. On a pass, the lead runs the approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh), which shows what a real run actually loads.
Read first: handoffs/P0-4a-round6.md (your findings word for word, the developer's two decisions and the lead's decisions).
Code: `evals/replay.ts`, `evals/replay.test.ts`, `evals/fake-claude.ts`. Git-ignored data you may read but must not quote.
You own: nothing. Read-only: change no files.

What changed, per the eval agent:
- Finding 1: `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in `runEnv`, added after `childEnv()` strips CLAUDE* variables.
- Finding 2 and the developer's "exclude ~/CLAUDE.md": exactly one `--settings '<json>'` per run, built by `rowSettings()` from the row's tracked settings at its commit: every `enabledPlugins` key set to `false`, and `claudeMdExcludes` holding the home CLAUDE.md's absolute path, computed at run time. The same read produces the additionalDirectories deny rules (was `extraDirDeny`). Precedence and the key's format confirmed from the 2.1.332 binary (verified-flags rows 16 to 18), not by a run. Assumed: a parent-folder CLAUDE.md loads as Project type.
- Finding 4: `other_models` (every modelUsage key other than the pinned model) and `off_model` (a main-session assistant message on another model; subagent and `<synthetic>` messages skipped) per row; summary.md counts off_model rows. No `--fallback-model`.
- Finding 5: `noteGroups(proc).catch(() => {})`; the timeout's two `signalTree` calls also catch; `noteGroups` returns quietly when `ps` cannot start; the `ps` spawn passes `env: process.env`.
- Finding 6: the 02:35:18 edit was comment-only (the PYTEST_ADDOPTS line's trailing comment).
- Header records the accepted items (stafflo `ls *`, portfolio's env key and statusLine, the Jarvis compound-read side effect).

Lead's rerun (5 December 2026): `bun test ./evals/*.test.ts` 25 pass; full suite 377 pass; tsc clean; check-baseline-r6.txt 65 of 65; fake-r6 65 rows ok, 0 off_model; fake-r6-calls.jsonl: all 65 calls have auto memory off, `--setting-sources project` and exactly one `--settings` with the exclusion, 12 with plugins set false; both worktree roots empty; no home path in the eval code.

Done when: a verdict (pass or needs changes); findings 1 to 6 each fixed or still open, with evidence. Report a new problem only if one of these fixes introduced it.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git status --porcelain -- evals .gitignore. Do not run evals/replay.ts in any mode and make no worktree.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/, ~/jarvis, ~/.claude and every main checkout unchanged. No git stash. Keep prompt text, settings values, plugin names and paths out of your reply. Do not commit.
Reply: Verdict, then findings 1 to 6 one by one, then any problem a fix introduced, then the commands you ran.
