Task: P0-4 part 1, round 5: load only each repo's tracked project settings in eval runs, plus the round-4 re-review's other findings
Phase: 0, baseline
Goal: Fix what the round-4 re-review (handoffs/P0-4a-round4-review.md was its task) left, as the developer decided on 5 December 2026, so the approved smoke run (1 prompt × 1 run, claude-opus-5-5 at xhigh) can go after a round-5 re-review passes.
You own: evals/ (replay.ts, replay.test.ts, fake-claude.ts, extract.ts, copy-hidden.sh and the git-ignored data). Touch nothing else.
Read first: handoffs/P0-4a-round4.md (round 4's decisions; still in force).

Developer decision (5 December 2026, fourth failed round)
- "Project settings only": every eval claude run loads only the repo's tracked project settings. This drops the developer's user settings (the rtk PreToolUse hook, user allow rules such as `grep *`, enabled plugins) and every local settings file, the main checkout's included. Both the baseline and the later Wingman arm use the same setup, so the comparison stays fair; it is not the developer's exact daily setup, and that is accepted.

Lead decisions
- Use `--setting-sources project` on every claude run. Confirm the flag and its accepted values with `claude --help` (no model call) and quote the help line in your reply; the lead adds it to verified-flags.md. If `project` alone is not accepted, stop and tell the lead.
- Keep everything from rounds 3 and 4: the deny list (it still guards against the project settings' own allow rules), `--strict-mcp-config`, `--no-session-persistence`, the environment variables, the process groups.
- Finding 2: deny `Bash(./scripts/proactive.py*)` and `Bash(./scripts/look.sh*)`, each also with `rtk `.
- Then sweep every row's tracked project settings at its commit (`git show <commit>:.claude/settings.json`, read-only) for allow rules that fetch, install, speak or notify, write outside the worktree, run another repo's git, or read outside the worktree (cat, grep, find, rtk read and the like with any path). Deny each one you find, or list it in your reply with why it is safe. Report counts and rule shapes only, never values.
- Finding 3: no path-naming deny rules. With the user's `grep *` rule and the rtk hook gone, a read outside the worktree needs approval, which `-p` denies; your sweep must confirm no project allow rule reopens it.
- Finding 4: before the SIGKILL, walk `ps -A -o pid=,ppid=,pgid=` down from claude's pid and signal each descendant's process group, so detached tool shells and hooks are stopped too. Add a fake knob that starts a child with `detached: true`, and a test that it is gone after a stop, a timeout and a normal end.
- Finding 5: keep the timeout's SIGKILL timer handle and clear it in the `finally`.
- Finding 6: the normal-end group kill gets a test (covered by finding 4's test).
- Finding 7: add `git for-each-ref` and `git stash list` to the repo snapshot, and write the snapshot method into the log's header. package.json's test-script change is the lead's (5 December, developer-directed); leave it.

The reviewer's findings, word for word

**1. orient's main-checkout local settings apply to all 24 orient rows, and their allow rules are wider than any deny rule.**
- **Why they apply:** Claude Code 2.1.332 reads a worktree's local settings from the main checkout.
  - The binary contains the log line "Skipping settings.local.json copy into …: it resolves localSettings to the canonical repo root".
  - In the code, `wZn`'s `localSettings` case returns `Sj(cwd, canonicalGitRoot)`.
  - The only condition is ownership. orient, its `.git` and its `.claude` are all uid 502, the current user. Its `.claude/settings.local.json` is git-ignored, so it never reaches the worktree, but it is still read from the main checkout.
- **What that file adds:** it pre-approves rtk's git, read, grep and diff subcommands with any arguments. It also approves `rtk proxy`, which your deny list already blocks.
- **Why it matters:**
  - My `rtk hook claude` probes show the hook rewrites `git checkout -b x`, `git stash`, `git worktree add ../y`, `git -C /x checkout -- .` and `git -C . fetch` to their `rtk git …` forms without giving a decision. It also rewrites `cat` to `rtk read`.
  - The user's `~/CLAUDE.md` sits in a parent folder of both worktree roots, so it loads, and it tells the model to type `rtk` itself.
  - So in orient rows, a run can, without a prompt:
    - create branches, stashes, config or worktrees in the shared `.git`. A new branch is visible in the developer's checkout after the run, and the repo snapshot does not record branches;
    - run git against any repo with `-C`;
    - reach the network in forms the `git fetch *` deny does not match: `rtk git -C . fetch`, `ls-remote`, `remote update`, `submodule update`;
    - read any file with `rtk read`, `rtk grep` or `rtk diff`.
- **Caveat:** this assumes rules are matched against the hook-rewritten command. That is the same open question as N1. The 2.1.332 code I read (the no-decision branch of `Uri`) points that way; I have not verified it with a run.
- **Smallest fix:** add `--setting-sources user,project` to `claudeArgs`, which drops every main checkout's local settings.
  - Confirm the flag in `claude --help` and add it to the verified-flags table.
  - Trade-off: the developer's local rules are not replayed.
  - Also add `git for-each-ref` and `git stash list` to the repo snapshot.

**2. Jarvis's tracked project settings let 12 rows reach well outside the worktree, with no deny counterpart.**
- At the eval commit (a17158a5), Jarvis's project settings pre-approve five `./scripts/proactive.py` subcommands (`say`, `snooze`, `announcements`, `ci`, `weather`, some with any arguments) and `./scripts/look.sh`.
- From the scripts at that commit, these:
  - speak aloud and post desktop notices (plan/10 requires runs to stay silent);
  - write the developer's live Jarvis state in `~/.cache/jarvis` and `~/Library/Logs`, where snooze or announcements-off would change real behaviour;
  - run `gh run watch` as a subprocess, which the `gh` deny never sees;
  - fetch from open-meteo;
  - take a screen capture.
- No Jarvis row's prompt or check mentions these scripts (counted only), so the risk is incidental.
- **Fix:** deny `Bash(./scripts/proactive.py*)` and `Bash(./scripts/look.sh*)`, each with its `rtk ` form.

**3. The rtk hook approves `grep` on any path, in every row.**
- The probe returns `"permissionDecision":"allow"` for `grep -r x /outside/path`, rewritten to `rtk grep`.
- The run can find the case folder:
  - the worktree's name carries the row id;
  - its `.git` file names the main checkout, and in the two PromptEnh rows `evals/cases/` sits under that checkout;
  - elsewhere, a `grep -rl` over `~/Downloads/Antigravity` finds it.
- So hidden tests, `reference.*` and `wrong.txt` can be read before the check, along with any file the user can read, including credentials in the developer's own config files.
- **Unverified:** in the 2.1.332 code, a hook "allow" still passes through the rule check, and an objection there sends the call to the full pipeline, which denies in `-p`. I could not tell whether that check objects to an outside path behind `rtk grep`.
- **Fix:** the developer's call. Either:
  - add deny rules that name the eval data, such as `Bash(*evals/cases*)`, `Bash(*evals/set*)`, `Bash(*prompts.jsonl*)` and `Bash(*evals/runs*)`, after checking the docs for leading-`*` support; or
  - keep the hidden material out of the case folder while the claude run is going.

**4. Finding 6 is only partly fixed: Claude Code puts its tool shells and hooks in their own process groups.**
- The binary spawns them with `detached:!0`:
  - the Bash tool shell (`{type:"bash",shellPath:e,detached:!0`, offset 321415685);
  - hooks (offset 372033291, the spawn that sets `CLAUDE_PROJECT_DIR`);
  - the shell runner (offset 351003661, `toolCgroupClass:"shell"`).
- `process.kill(-claude.pid)` reaches none of them. When claude is SIGKILLed (stop after 2 s, timeout after 10 s), a running test, server or hook can be left orphaned.
- The fake's child stays in the fake's group, so the tests do not model this. Not verified with a real run.
- **Fix:** before the SIGKILL, walk `ps -A -o pid=,ppid=` down from claude's pid and signal each descendant's group. Add a fake knob that starts a child with `detached: true`.

**5. Low: the 10 s timeout SIGKILL timer is never cleared (`replay.ts:355`).**
- If claude exits on SIGTERM, the `finally` block (`:370`) has already killed the group.
- Ten seconds later, `process.kill(-pid)` hits whatever then owns that pgid: another run's claude at `-j` above 1, or any setsid process on the machine.
- **Fix:** keep the timer handle and clear it in the `finally` at `:367-372`.

**6. Low: the normal-end group kill (`replay.ts:370`) has no test.** The end-to-end test does not set `FAKE_CLAUDE_CHILD`. The code reads correctly.

**7. Info:**
- **Repo snapshots:** you said the before/after snapshots of the 8 repos are unchanged. 7 are identical. PromptEnh's status hash differs (HEAD and the worktree count are unchanged).
  - Most likely cause: other agents' edits during the run window. For example, `docs/sprint4/handoffs/P1-4-floor-review.md` was written at 01:54:18, inside the 01:54:11 to 01:54:52 fake run.
  - The snapshot method is not recorded, so I could not recompute it.
- **`package.json`:** its test script changed (`./evals` became `./evals/*.test.ts`). The file is outside `evals/` and uncommitted; please confirm who owns that change.
- **Prompt text:** no eval prompt text appears in any tracked file, or in any untracked file that is not ignored, from this part. 3 rows match files committed on 29 Nov in `tools/judge/` and `prompt-enhancer/evals/`. That is not from this part, and both folders are unchanged.

Done when: tests cover `--setting-sources project` on every call, the Jarvis deny rules, the descendant walk (a detached child is gone after a stop, a timeout and a normal end), the cleared timer, and the snapshot's new fields. Your sweep of the tracked project settings is in your reply (counts and rule shapes, no values). Then, with the fake only: `--check-baseline` 65 of 65 ok (evals/runs/check-baseline-r5.txt), a fake replay of all 65 (evals/runs/fake-r5/), 0 worktrees left, the 8 repos' snapshots (with branches and stashes) unchanged apart from PromptEnh's own working files. ~/.bun/bin/bun test ./evals/*.test.ts passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Never run evals/replay.ts without `--claude "$HOME/.bun/bin/bun evals/fake-claude.ts"`; start no real claude -p run (`claude --help` is fine). Worktrees only under ~/wingman-worktrees/ or ~/jarvis-worktrees/; never write to a main checkout, ~/jarvis or ~/.claude. Leave prompt-enhancer/, tools/judge/ and drivers/ unchanged. No git stash. Keep prompt text and any settings value out of tracked files and out of your reply. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
