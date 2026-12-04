Task: P0-4 part 1 re-review (round 2): eval set, checks and replay harness
Phase: 0, baseline
Goal: Check that your 13 round-1 findings are fixed, and review what is new: the set now holds 65 prompts from 8 repos, with case folders, setup scripts and per-repo allowed tools. Findings 1 to 3 must pass before the developer's approved smoke run (1 prompt × 1 run on claude-opus-5-5 at xhigh).
Read first: your round-1 findings (handoffs/P0-4a-review.md was the task); docs/sprint4/prompts/eval.md (steps 1 to 4, constraints); docs/sprint4/plan/10-evaluation.md, including the "Other repos" row; docs/sprint4/verified-flags.md rows 1, 2, 8 and 11.
Code: evals/replay.ts, evals/replay.test.ts, evals/fake-claude.ts, evals/extract.ts. Git-ignored data you may read but must not quote: evals/prompts.jsonl, evals/cases/<id>/ (check.sh, setup.sh, reference.patch, reference.txt, wrong.txt, hidden/, pyshim/), evals/set/.
You own: nothing. Read-only: change no files.

What changed, per the eval agent:
- Findings 1 to 13 fixed: Ctrl-C kills children and removes worktrees synchronously (exit 130); each run gets --max-budget-usd min(5, cap - spent) and reserves it, under $0.50 headroom no run starts; Jarvis allows only Bash(python3 tests/test_*), Bash(~/jarvis/.venv/bin/python tests/test_*), Bash(sh tests/test_*), and loadPrompts rejects allowed_tools entries with a comma or the word claude; scrub() fixes; --check-baseline proves a check fails at its commit (twice), fails on wrong.txt, passes on the reference; usage-limit stop marks later rows and exits 3; flaky checks re-run 3 times; extract.ts fixes; id charset; model id; async git and check calls; 15 tests.
- New: each prompt carries its repo; worktrees under ~/wingman-worktrees/<repo>-<id>-r<n> (Jarvis under ~/jarvis-worktrees/); optional per-row setup and allowed_tools; checks get CASE, REPO (main checkout, read only), ANSWER, PYTHONDONTWRITEBYTECODE, JARVIS_PY.
- Known, from the agent: armor-ed0c6d583a's setup copies node_modules from the separate worktree ~/Downloads/Antigravity/armor-cost-pr2; the armor allowed patterns include Bash(npx vitest run *) and Bash(npx tsc --noEmit *), which can download a package; orient-22b0e158a8 may commit inside its detached worktree (objects, no refs); armor Python cases use a pyshim to Python 3.11's Flask.

Lead decisions (do not report these as findings):
- 65 prompts over 13 of the 20 task types (21 bug_fix or feature) is enough for the baseline; plan/10 asks for 60 to 100. The developer skims the labels before the full baseline.
- Checks that cover only part of their prompt are kept, with the row's note saying what is left out.
- armor-1d3b19af27 (commit dated 4 days after its prompt) is kept, since its check passes the baseline proof; report it only if you find the batch commit changes what the check tests.

Do not run evals/replay.ts in any mode, and do not create worktrees: the lead is running --check-baseline and the fake replay now, and a second run would collide on worktree paths. Read the lead's logs instead: evals/runs/check-baseline-lead.txt and evals/runs/fake-lead.txt (counts and statuses only; do not quote prompt text). If they are not finished when you need them, say so.

Done when: a verdict (pass or needs changes), with findings 1, 2 and 3 called out first, then a status for each of findings 4 to 13 (fixed, answered, or still open, with evidence), then any new findings with file, line and evidence. Check in particular:
1. Safety, as in round 1: environment, never --bare or bypass, --max-cost-usd required and enforced, usage-limit stop; runs only in worktrees under ~/jarvis-worktrees/ or ~/wingman-worktrees/, always removed (also on error or Ctrl-C); no main checkout of any of the 8 repos is written to (REPO is read only; check whether any check.sh or setup.sh writes to $REPO or another main checkout).
2. The setup.sh and check.sh scripts: what they run, whether any reaches the network, starts claude, or writes outside its worktree and the run folder.
3. The allowed_tools patterns per repo: can any let a run start claude, reach a main checkout, or run an arbitrary command?
4. The --check-baseline logic: can a weak or leaky check pass it (a check that reads the reference, or passes without the change)?
5. Secrets: no committed file holds prompt text or a real key; the case files were scanned.
Run: ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git status --porcelain -- evals .gitignore; git check-ignore evals/prompts.jsonl evals/cases/x evals/runs/x evals/set/x. Read-only git commands in the 8 repos are fine.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/, ~/jarvis and every other main checkout unchanged. Keep prompt text out of your reply: the repo is public. Do not commit.
Reply: Verdict, findings 1 to 3 first, a status for 4 to 13, new findings with evidence, then the commands you ran.
