Task: P0-4 part 1, round 6: what still reaches an eval run from the developer's setup
Phase: 0, baseline
Goal: Close the round-5 re-review's findings, as the developer decided on 5 December 2026, so the approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh) can go after a fixes-only re-review passes.
You own: evals/ (replay.ts, replay.test.ts, fake-claude.ts, extract.ts, copy-hidden.sh and the git-ignored data). Touch nothing else.
Read first: handoffs/P0-4a-round5.md (round 5's decisions; still in force).

Developer decisions (5 December 2026, fifth failed round)
- "Round 6, fixes-only review": apply the fixes below; the re-review checks only these fixes, with no new sweep; on a pass the smoke run goes, and it shows what a real run actually loads.
- "Exclude it": eval runs skip the home folder's `~/CLAUDE.md` (it sits above both worktree roots and tells the model to type `rtk`).

Lead decisions
- Finding 1, auto memory: set `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in `runEnv`. Test it.
- Finding 2, project-enabled plugins: read `enabledPlugins` from the row's tracked settings at run time (as `extraDirDeny` does) and turn each one off for the run. Pass every run-time setting in ONE `--settings '<json>'` argument (plugins off, and the CLAUDE.md exclusion below); confirm from the docs or the 2.1.332 binary that `enabledPlugins` set to `false` in `--settings` overrides the project's `true`, and say how you confirmed it.
- `~/CLAUDE.md`: exclude it with `claudeMdExcludes` in the same `--settings` JSON, using the absolute path computed at run time (no path in a tracked file). First confirm `claudeMdExcludes` exists in 2.1.332 and its value format (docs or binary strings); if it does not exist, stop and tell the lead.
- Finding 4, Jarvis's `fallbackModel`: do not fight the setting. Record, per row, every model in the result's `modelUsage` other than the pinned model as `other_models`, and have summary.md count the rows where the main session ran on another model, so a fallback can never pass unnoticed. Do not pass `--fallback-model` equal to the main model.
- Finding 5: `noteGroups(proc).catch(() => {})` in the interval; the stale-group and missed-orphan gaps are accepted (already noted in the `ponytail:` comment).
- Finding 6: say in your reply whether the 02:35:18 replay.ts edit was comment-only. The compound-command side effect of the Jarvis `Read()` deny rules is accepted.
- Accepted, recorded in replay.ts's header, no code: the stafflo row's `ls *` can list file names outside the worktree; portfolio's own env key (agent teams) and statusLine are the repo's own choices.

The reviewer's findings, word for word

**1. Auto-memory loads, and can be written, in 53 rows.**
- **Still on:** in 2.1.332, `autoMemoryEnabled` defaults to true (`OI()` returns true when unset). It is switched off only by safe mode, `--bare` or `CLAUDE_CODE_DISABLE_AUTO_MEMORY` (`$g()`), not by setting sources. verified-flags row 3 also lists auto memory among what `--bare` skips.
- **Main repo's folder:** the memory folder is keyed on the canonical working-copy or git root (`resolveEntry` and `defaultKey` near binary offset 308480027). So a worktree run uses `~/.claude/projects/<main repo>/memory`.
- **Which rows:** PR-Review-Tool-master, orient, stafflo-lab and jarvis have memory files there (6, 6, 2 and 2 files; I read sizes only). That is 16 + 24 + 1 + 12 = 53 rows.
- **Why it matters:**
  - Each run loads the developer's current notes, written after the row's commit, into an old task. That can leak the outcome.
  - A run can also write new memories into that folder, under `~/.claude`.
- **Smallest fix:** add `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` to `runEnv`, or pass `--settings '{"autoMemoryEnabled":false}'`, and test it.

**2. Jarvis's tracked settings turn on the context-mode plugin (12 rows), whose prompt hook writes prompt text under `~/.claude`.**
- At a17158a5, Jarvis's `.claude/settings.json` sets `enabledPlugins` for `context-mode@context-mode`. The plugin is installed in user scope (`installed_plugins.json`, cache 1.0.162).
- Its `UserPromptSubmit` hook "captures every user prompt": it saves the raw prompt to `~/.claude/context-mode/sessions/<hash>.db` (`hooks/userpromptsubmit.mjs:5`, `:55-65`; path in `session-helpers.mjs:385`).
- Its other hooks:
  - `PostToolUse` records tool events;
  - `SessionStart` adds instructions to use `ctx_*` MCP tools, which strict mode does not connect;
  - `PreToolUse` on Bash, Read, Grep, WebFetch and Agent may block or reroute calls.
- **Not verified:** whether a plugin enabled only in project settings loads under `--setting-sources project`. I found no code that gates it on the user source. The `--strict-mcp-config` notice says it "connects no plugin servers", which implies the plugins themselves still load.
- The eval agent's sweep did not cover `enabledPlugins`.
- **Fix:** read `enabledPlugins` from the row's tracked settings (as `extraDirDeny` does) and pass `--settings` with each one set to `false`.

**3. `~/CLAUDE.md` still loads, and tells the model to type `rtk` before every command.**
- When the project source is on, the memory loader reads `CLAUDE.md` in every parent folder up to `/` (binary offset 317840425, the loop over `MD(Mr)`). The developer's home folder is a parent of both worktree roots.
- `~/.claude/CLAUDE.md` does not load: it needs the user source (`nn("userSettings")`).
- With the hook gone, an `rtk …` command that a row's `allowed_tools` does not cover needs approval, which `-p` denies.
- This does not widen permissions. It adds denied calls and turns in both arms, and it leaves a setup the developer never runs.
- **Fix:** the lead's call. Either exclude that one file (`claudeMdExcludes` via `--settings`; not verified), or record it as accepted.

**4. Jarvis's tracked `fallbackModel` (an array of two non-Opus models) applies to its 12 rows.**
- `ozl()` takes the CLI `--fallback-model` first, then the settings array.
- When Opus is busy, a Jarvis run can finish on another model. The row's `models` field would show it, but nothing flags it.
- **Fix:** pass `--fallback-model` explicitly, or mark rows whose models are not only the pinned one.

**5. Low: the descendant walk.** Three small gaps, none likely to matter in practice:
- **Stale group numbers:** `noteGroups` drops a recorded group only when no process anywhere has that pgid (`:195-196`). If a group's number is reused within 250 ms, it stays "alive" and is signalled.
- **Missed orphans:** a background job left by a shell that exits within one sample is never seen. This is the known limit. The `ps -E` environment-marker idea in the code's comment would close it, since every process the run starts inherits `runEnv`.
- **Crash risk:** `void noteGroups(proc)` in `setInterval` (`:405`) has no `catch`. If spawning `ps` fails, the promise rejection is unhandled, and Bun exits on that, skipping `stopAll`.
- Smallest fix for the crash risk: `noteGroups(proc).catch(() => {})`.

**6. Info:**
- `replay.ts` was saved at 02:35:18, 10 s after the last r5 log (02:35:08). What the logs show still matches the current source: 158 deny rules, the args shape and the snapshot header. I cannot diff the rest, so please confirm that edit was comment-only.
- The `Read()` deny rules on Jarvis rows have a side effect: 2.1.332 makes a compound `cd x && cat y` read need approval whenever a `Read()` deny rule exists. That is denied in `-p`, which changes behaviour in those 12 rows.

Done when: tests cover `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` in the run's environment; the one `--settings` argument (Jarvis rows: its plugin set to false; every row: the CLAUDE.md exclusion; valid JSON; no path or plugin name in a tracked file); `other_models` recorded and counted in summary.md; the `.catch`. Your reply says how you confirmed `enabledPlugins` and `claudeMdExcludes` and quotes what you found. Then, with the fake only: `--check-baseline` 65 of 65 ok (evals/runs/check-baseline-r6.txt), a fake replay of all 65 (evals/runs/fake-r6/), 0 worktrees left, snapshots unchanged. ~/.bun/bin/bun test ./evals/*.test.ts passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; no real claude -p run (`claude --help` is fine). Worktrees only under ~/wingman-worktrees/ or ~/jarvis-worktrees/; never write to a main checkout, ~/jarvis or ~/.claude. Leave prompt-enhancer/, tools/judge/ and drivers/ unchanged. No git stash. Keep prompt text and any settings value out of tracked files and your reply. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
