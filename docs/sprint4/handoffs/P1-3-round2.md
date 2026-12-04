Task: P1-3 round 2: headless driver, review fixes
Phase: 1, Stage B wrapper
Goal: Fix the reviewer's findings for the driver before the live smoke test.
You own: drivers/. Touch nothing else.
Inputs: the review (handoffs/P1-3-4-review.md was its task). It passed: the environment filter, no --bare or bypass, --max-budget-usd always passed, prompt on stdin, field names, tests using only the fake and temp folders. The reviewer's probe scripts are in the session scratchpad (kill-check.ts, parent.ts, sym-check.ts, throw-check.ts, gt/); you may read them.
Shared types: unchanged.

Lead decisions
- Finding 8: stream-json --verbose stays; the lead updates plan/09.
- Finding 9: no change; your report already showed the refusal output.
- Finding 10: the tsc error is in engine/rewriter.test.ts, which the framework agent is fixing now; not yours.
- The developer has given the go for the live smoke test (5 December 2026). It runs after this round passes review; do not run it yourself.

Reviewer's findings for P1-3, word for word
1. [P1-3] The installer can be steered outside `<target>/.claude/`.
   - Where: `drivers/headless.ts:196`, `:205`, `:206`. `readFileSync`, `mkdirSync({recursive})` and `writeFileSync` all follow symlinked folders. The `wx` flag only protects the last part of the path.
   - Evidence: I made a temp target whose `.claude/agents` is a symlink to another folder. `installClaudeFiles` returned `{"ok":true,...}` and wrote `builder.md`, `helper.md`, `reviewer.md` and `scout.md` into that other folder. A project whose `.claude/agents` links to `~/.claude/agents` would get Wingman's agents in every project.
   - Smallest fix: before writing, `realpathSync` each existing folder on the path (`.claude`, `.claude/agents`, `.claude/skills/interview`). If it does not sit under `realpathSync(target)/.claude`, or `lstat` shows a symlink, return it as a conflict.

2. [P1-3] Stopping a run does not stop Claude's own child processes, and killing the parent orphans the run.
   - Where: `drivers/headless.ts:150-153`. `p.kill()` and the later SIGKILL reach only the direct child. `Bun.spawn` does not start a new process group, and there is no cleanup when the parent exits.
   - Evidence, timeout: I used a fake that starts a grandchild `sleep 97`, with `timeout_ms: 500`. After 7 seconds, `ps` showed `62238 1 sleep 97`: the grandchild was still running, re-parented to process 1.
   - Evidence, parent killed: I ran the parent in its own process group and sent SIGTERM to the parent only. The parent died and the fake claude was still running. The Ctrl-C case works only because the terminal sends SIGINT to the whole group: the group test left nothing running.
   - Unknown: whether real Claude cleans up its tool processes on SIGTERM.
   - Smallest fix: spawn with `detached: true` and kill the group with `process.kill(-pid, sig)`. Also kill the run on the parent's `exit`, `SIGTERM` and `SIGHUP`.

3. [P1-3] The smoke test's guard accepts `~/jarvis` itself when it is reached through a symlink.
   - Where: `drivers/smoke.ts:14-16` checks the resolved path prefix and `--git-common-dir`. The main checkout and every linked worktree share the same common dir.
   - Evidence: in a scratch repo, a symlink `wts/link` pointing at `main` gave `--git-common-dir` equal to `main/.git`. That is exactly the value a real worktree gives, so `~/jarvis-worktrees/x -> ~/jarvis` would pass, and the script would install and run in `~/jarvis`.
   - Smallest fix: also require that `git rev-parse --git-dir` differs from `--git-common-dir`, so only linked worktrees pass. Compare `realpathSync(wt)` against `realpathSync(~/jarvis-worktrees)`.

4. [P1-3] `runTurn` throws on a malformed request.
   - Where: `refusal()` runs at `drivers/headless.ts:89`, before the `try` at `:98`. Line `:44` calls `r.allowed_tools.some` and `t.trim()`. The comment at `:33` says the request can come from config.
   - Evidence: with `allowed_tools` set to `"Edit"`, left undefined, or set to `[1]`, `runTurn` throws a TypeError each time instead of returning a TurnFailure.
   - Smallest fix: move the `refusal()` call inside the `try`, or start the check with `!Array.isArray(r.allowed_tools) || r.allowed_tools.some((t) => typeof t !== "string" || ...)`.

5. [P1-3] A timeout throws away a result that has already arrived.
   - Where: `drivers/headless.ts:121-122` returns `{kind:"timeout"}` without looking at `seen.result`.
   - Effect: if Claude prints its result and then hangs on teardown, the session id and cost are lost, and the next turn cannot resume. I found this by reading the code; I did not run it.
   - Unsure: if a child process ever held Claude's stdout open, a finished turn would wait for the whole 30-minute timeout. I do not know whether Claude does this.
   - Smallest fix: on timeout, if `seen.result` exists, handle it as on the normal path.

6. [P1-3] Two tests check less than their names say.
   - Timeout test (`drivers/headless.test.ts:112-116`): it checks only the returned value and the elapsed time, not that the process was stopped. It would pass even if `kill` did nothing.
   - Start-up test (`:118-122`): the "slow" fake sleeps before any output, so start-up time and total duration come out almost equal. A bug that set `startup_ms = duration_ms` would pass.
   - Smallest fix: have the fake write its pid and assert the process is gone. Add a fake that sends its first event and then waits before the result, and assert `startup_ms < duration_ms - 200`.

7. [P1-3] The `previous_total_usd` doc is incomplete after a failed turn.
   - Where: `drivers/headless.ts:69` says to pass "that turn's TurnResult.total_cost_usd".
   - Effect: after a `budget` or `run_error` failure on a resumed session there is no TurnResult, so the next turn's cost would include the failed turn's cost.
   - Smallest fix: add to the doc "or `error.result.total_cost_usd` after a budget or run_error failure".

Done when: findings 1 to 7 are fixed, each with a test built from the reviewer's evidence (a symlinked .claude/agents is a conflict and nothing is written outside; a grandchild is gone after a timeout and after the parent gets SIGTERM; a symlink to a main checkout fails the smoke guard; a malformed request returns a TurnFailure; a result that arrived before a timeout is returned; startup_ms is clearly below duration_ms with a fake that pauses after its first event). bun test drivers passes and leaves no fake processes (pgrep -fl fake-claude is empty). ~/.bun/bin/bunx tsc --noEmit -p . has no errors in drivers/. The smoke script still refuses /tmp/not-a-worktree and ~/jarvis.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run and make no worktree. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
