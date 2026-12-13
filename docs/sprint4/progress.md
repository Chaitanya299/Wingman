# Sprint 4 task board

Kept by the lead. Statuses: not started, in progress, blocked, done (with commit id and test result).
If a session is compacted or restarted, read this file and `handoffs/` first.

## Before any task (lead)

| Step | Status | Note |
| --- | --- | --- |
| 1. Jarvis repo path | done | Developer said "git init in the folder". `~/jarvis` is now a git repo on `main`, commit `a17158a` "Initial commit: Jarvis as of 4 December 2026" (229 files). A new `.gitignore` keeps out `.venv/`, the dashboard token, `.env` files, `config/*.env`, `.claude/settings.local.json`, the wake pipe, logs, router-eval results and tool state |
| 1a. Where Wingman's code lives; reuse earlier code | done | Developer: "use this folder itself and reuse the older code". Code goes in the project root beside `prompt-enhancer/`, package name `wingman`. Recorded in ADR-0009 (`docs/decisions/0009.md`, not committed yet) and in `plan/12` |
| 1b. Branch `sprint4-stage-b` | done | Created from `main` (`89fbed5`) on 4 December 2026. Never pushed |
| 2. Read README, plan.md, prompts.md | done | Also read plan/11 and plan/12 (lead's row in the reading map) |
| 2a. Rewrite the sprint 4 docs to match the project folder | done | Developer asked for this before anything else. plan.md, README.md, prompts.md, plan/01, 05, 06, 07, 09, 10, 11, 12 and all 12 prompts rewritten or corrected. Checked by script: every existing path named in backticks exists; every reused function or constant is defined where the docs say; each prompt's header matches the roster and reading map |
| 3. Check the subagent format; create 11 files in `.claude/agents/` | done | Format checked at code.claude.com/docs/en/sub-agents. Recopied after the rewrite; all 11 bodies match their prompts word for word (checked by script). reviewer: Read, Grep, Glob, Bash. docs-checker: Read, Grep, Glob, Bash, WebFetch, WebSearch, Write. Others inherit all tools. `.claude/` is git-ignored |
| 4. Subagents callable | done | The 11 agent types are listed in this session, so no restart was needed |
| 5. progress.md | done | This file |
| 5. plan-checklist.md | done | Developer said "read it". 98 rows from plan/04 to plan/12. The two rows no task owned, 9.10 (`claude/agents/`) and 9.11 (`claude/skills/interview/`), were built by the lead at the developer's request on 4 December 2026; P1-3 driver copies them into the target project |
| 6. Kickoff update | done | All six questions answered on 4 December 2026. Waiting on the developer's go for P0-1 |

## Phase 0, baseline

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P0-1 Project setup | setup (Sonnet) | — | done (review passed on round 2; round 1 found the build ran nothing, fixed with --loader :ts) | `0585285` | bun run test 2 pass; dist/wingman runs; tsc clean; claude plugin test 419 pass |
| P0-2 Verify flags, hooks and file formats | docs-checker (Sonnet) | P0-1 | done (14 items; 15 plan changes listed; one wrong value corrected on request) | see `git log -- docs/sprint4/verified-flags.md` | no code; lead spot-checked permission modes, desktop variables and three hooks claims against the docs |
| P0-3 Fix the plan from verified-flags.md; write engine/types.ts | lead (Opus) | P0-2 | done (review round 1: 11 findings, 9 fixed, 2 left to the developer; round 2: 1 finding, fixed; committed at the developer's word after two rounds) | `7be7c16` | bun run test 4 pass; tsc clean |
| P0-4 Evaluation set, replay harness, baseline | eval (Opus) | P0-3 | part 1 built (extraction, 12 prompts with checks, replay harness, fake claude; no live runs). Review: needs changes (13 findings), sent back. Developer: add prompts from other repos' history; baseline on Opus; one smoke run approved after findings 1 to 3 pass review. Round 2 built: 13 findings fixed; 65 prompts from 8 repos (21 bug_fix or feature, 13 of 20 task types), case folders git-ignored; lead reran: 15 tests, --check-baseline 65 of 65 ok, fake replay 65 rows, 0 worktrees left. Lead: 65 is within plan/10's 60 to 100; partial checks kept with notes; armor-1d3b19af27 kept. Round-2 re-review (handoffs/P0-4a-rereview.md): needs changes. Findings 1, 2 and 4 to 13 fixed; 3 fixed as filed but open in a wider form. New: N1 the developer's rtk PreToolUse hook approves most Bash commands in every claude -p run, so allowed_tools limits nothing (docs: a deny rule still wins over a hook's allow); N2 the 7 portfolio rows start `npx -y @claude-flow/cli@latest` from their .mcp.json; N3 concurrent runs delete each other's worktrees; N4 Python can write into a main checkout's .venv; N5 some patterns (git grep, git log, mkdir -p, tsc) can write anywhere or run a command; N6 hidden tests run under a bare `bun test`. Second failed round: the developer chose (5 December 2026) a deny list for network and install commands, no MCP for rows whose commit tracks a .mcp.json (only the 7 portfolio rows; their project hooks run local helpers), and round 3 with the test-runner risk accepted (handoffs/P0-4a-round3.md, sent). Round 3 built: deny list (143 rules: network, install and git network commands bare, with arguments and with the rtk prefix; WebFetch, WebSearch); an rtk probe of 80 commands found allow only for curl, pip install and pytest; --strict-mcp-config on rows whose commit tracks .mcp.json (the 7 portfolio rows); per-invocation worktree names; PYTHONDONTWRITEBYTECODE on the run and a cloned venv; git grep, git log and mkdir -p patterns dropped, tsc pinned; hidden tests stored as *.hidden; Ctrl-C and SIGHUP kill after 2 s; --worktrees inside a repo refused. Developer (5 December 2026): portfolio's hook log line in ~/.claude-hook-debug.log accepted; `mcp__claude-flow__*` denied in eval runs, other user MCP servers kept. Lead reran: 17 eval tests, 347 in all, tsc clean, --check-baseline 65 of 65, fake replay 65 ok with strict MCP on 7, 0 worktrees. Round-3 re-review (handoffs/P0-4a-round3-review.md) sent. The smoke run waits for it to pass. Round-3 re-review: needs changes (third failed round, so the developer decides). N2 to N6 and the finding 1 and 9 left-overs fixed; N1 fixed but the deny rules `Bash(npx claude-flow *)` and `Bash(npx @claude-flow *)` miss `npx claude-flow@alpha` and `npx @claude-flow/cli@latest`, which the developer's allow rules (no space) approve: drop the space. New: (1) the user-scope claude-flow MCP server still starts in 58 rows (denying its tools does not stop `npx -y @claude-flow/cli@latest`), and voicemode re-fetches with `uvx --refresh`; (2) N7 real runs save transcripts with prompt text under ~/.claude (no --no-session-persistence); (3) cleanup gaps: a Ctrl-C during `git worktree add` leaves a locked entry (needs `--force --force`), the leftover count includes other invocations', interrupted rows read as setup_error; (4) `rtk lint` runs ESLint itself and might npx-install; (5) rtk-approved pytest can write .pytest_cache into a main checkout; (6) claude's MCP children may outlive a SIGKILL. The round-3 logs predate the last replay.ts change (01:32), so the lead reruns them after the fixes. Developer (5 December 2026): round 4 then the smoke run; no MCP in any eval run (`--strict-mcp-config` on all 65 rows); `--no-session-persistence` on every eval run. Lead: drop the space in the claude-flow deny rules and check the rest against the developer's allow rules; `--force --force`; leftovers counted by stamp; `interrupted` rows; `npm_config_offline=true` and `PYTEST_ADDOPTS=-p no:cacheprovider` on the run; claude in its own process group; drop PWD, OLDPWD and INIT_CWD. Round 4 sent (handoffs/P0-4a-round4.md). Round 4 built: strict MCP and --no-session-persistence on all 65 rows; claude-flow deny rules without the space, plus ollama pull, tailscale and the gstack browse binary after checking the deny list against the developer's allow rules; --force --force; leftovers by stamp; interrupted rows; npm offline, no pytest cache, PWD/OLDPWD/INIT_CWD dropped; each claude run in its own process group. Lead reran: 19 eval tests, 365 in all, tsc clean, check-baseline-r4 65 of 65, fake-r4 65 ok with strict MCP on 65, 0 worktrees. plan/10's start-up comparison with and without MCP no longer happens in eval runs; measure it separately if still wanted. The eval agent found a credential in the developer's local settings (not copied anywhere); reported to the developer. Round-4 re-review sent (handoffs/P0-4a-round4-review.md). Round-4 re-review: needs changes (fourth failed round). Round-3 items fixed except process cleanup (partly). New: settings still in force in eval runs widen what a run may do: a main checkout's git-ignored local settings apply in its worktree runs (orient, 24 rows: git branch, stash and file reads); Jarvis's tracked settings allow scripts that speak, notify, change live state and fetch (12 rows); the developer's rtk hook and user `grep *` rule let any run read outside its worktree, hidden tests included; Claude Code's tool shells and hooks run in their own process groups, so the group kill misses them; a timeout timer is never cleared. Developer (5 December 2026): "Project settings only": eval runs load only each repo's tracked project settings (no user settings, hooks or plugins, no local settings); the same setup for both arms. Round 5 sent (handoffs/P0-4a-round5.md): `--setting-sources project`, Jarvis script denies, a sweep of every row's project settings, a descendant walk before SIGKILL, the timer cleared, branches and stashes in the snapshot. Round 5 built: `--setting-sources project` on every run (help text confirmed; verified-flags row 15); the sweep found settings only in portfolio and Jarvis; denied Jarvis's proactive, look and project-status scripts, `node .claude/*`, voicemode and brain MCP; Jarvis's additionalDirectories (14 outside folders) denied per row at run time (lead accepted, and the `node .claude/*` reversal); a descendant walk signals every child process group; the timeout timer cleared; snapshots record branches and stashes. Lead reran: 22 eval tests, 374 in all, tsc clean, check-baseline-r5 65 of 65, fake-r5 65 ok with project-only settings, strict MCP and no persistence on all 65 calls, snapshots identical, 0 worktrees. Round-5 re-review sent (handoffs/P0-4a-round5-review.md). Round-5 re-review: needs changes (fifth failed round). All round-4 findings fixed; new: auto memory still loads and writes the main repo's memory folder in 53 rows (setting sources do not turn it off); Jarvis's tracked settings enable a plugin whose prompt hook saves prompt text under ~/.claude and set non-Opus fallback models; the home folder's CLAUDE.md still loads; an unhandled rejection in the process walk. Developer (5 December 2026): round 6 with a fixes-only re-review, then the smoke run; exclude ~/CLAUDE.md in eval runs. Lead: CLAUDE_CODE_DISABLE_AUTO_MEMORY=1; one --settings JSON turning project-enabled plugins off and excluding ~/CLAUDE.md (keys confirmed first); other_models recorded and counted instead of overriding the fallback; the Jarvis Read() deny side effect on compound reads accepted. verified-flags row 15 corrected. Round 6 sent (handoffs/P0-4a-round6.md). Round 6 built: auto memory off; one --settings per run turning the row's project-enabled plugins off and excluding the home CLAUDE.md (precedence and key format confirmed from the 2.1.332 binary; verified-flags rows 16 to 18); other_models and off_model per row, counted in summary.md; the process walk cannot crash the harness. Lead reran: 25 eval tests, 377 in all, tsc clean, check-baseline-r6 65 of 65, fake-r6 65 ok, 0 off_model, every call with memory off, project-only settings and one --settings, 0 worktrees. Fixes-only re-review (handoffs/P0-4a-round6-review.md): pass (all six fixed, none introduced a problem; settings precedence and the exclude key confirmed from the binary only). Committed (`bad8ac5`). Smoke run, 5 December 2026 (row dbe6a5ade9, a Jarvis codebase question, cap $5): it never started claude. The default `--claude` word `claude` was made absolute because the repo root has a `claude/` folder, so spawn failed with EACCES; cost $0, repos, worktrees and ~/jarvis unchanged. Fix (handoffs/P0-4a-smoke-fix.md): only a word with a `/` that exists becomes a path; 26 eval tests; review passed (handoffs/P0-4a-smoke-fix-review.md); committed. Low, for later: a `--claude` word with a `/` that does not exist from the harness folder, or a bare file name, is resolved inside the worktree (both fail loudly in practice; the documented forms are unaffected). Smoke run rerun, 5 December 2026 (row dbe6a5ade9, Jarvis codebase question, Opus at xhigh, cap $5; log evals/runs/smoke-p04b/, git-ignored): passed its check; 3 turns, $0.172, wall 13.8 s, start-up 0.67 s, cache write 18k tokens (about 48k with the developer's full setup), 0 permission denials; apiKeySource none (plan sign-in); Opus only; no MCP servers; only Claude Code's built-in plugins (the project-enabled plugin did not load, no new file in its store); no new session folder; Jarvis's memory folder unchanged; Jarvis's additionalDirectories not applied (0 in the init event); the model ran plain grep, not rtk; repos, ~/jarvis and the worktree roots unchanged. Its assistant events carry message.usage with input, cache read and cache creation and parent_tool_use_id null on the main session, the format the pipeline's context_tokens assumed (P1-5 F4). New: the run had 26 tools, some acting outside it (notifications, scheduling, publishing, messaging, worktrees, Workflow); lead: deny them before the baseline (handoffs/P0-4a-tools-deny.md, sent). Label skim for the developer: evals/runs/labels-skim.md (git-ignored). Lead estimate for the baseline (65 prompts × 3 on Opus at xhigh, plan usage, API-equivalent): 35 question, planning and writing rows at ~$0.2–0.6, 30 code rows at ~$0.5–3; ~$22–110 and 1.5–5.5 h per pass. Developer (5 December 2026): "Not yet": the baseline is held; Phase 1 continues with the interface. Outward-tool denies (handoffs/P0-4a-tools-deny.md): 12 tools denied by name; review passed (handoffs/P0-4a-tools-deny-review.md); committed. Open for the developer before the baseline (the reviewer's finding 1, from the 2.1.332 binary, not run): the kept Task tool can create a git worktree (`isolation: "worktree"`) or point a subagent at another folder (`cwd`); deny rules cannot target those options. The repo snapshot would catch a left-over worktree or branch but not prevent it. Options: accept and rely on the snapshot, deny Task, or check `cwd` in a one-off run. Developer (7 December 2026): "Keep Task": Task stays allowed in eval runs (both arms, so the comparison stays fair); the lead takes `--snapshot` of every row's repo before and after the baseline and compares them, and any left-over worktree or branch is removed only with the developer's yes. Cost correction given to the developer the same day: ~$22–110 is one pass, so the 3-pass baseline is ~$66–330 API-equivalent and ~4.5–16.5 h. Outside review (Codex, gpt-6-luna, read-only, 7 December 2026, at the developer's /codex request): the replay counts no correction turns and records no Claude Code version (lead confirmed both in replay.ts); no comparison contract yet; cost needs staged passes with a stop point. Developer (7 December 2026): "send them to eval agent". Sent handoffs/P0-4a-pre-baseline.md: claude_version in meta.json and summary.md, `--summarize` across run folders, evals/CONTRACT.md drafted with every number PROPOSED for the developer. Built (eval): claude_version recorded (the real CLI printed 2.1.332; a failed `--version` refuses to start), `--summarize` with refusals by field and renumbered runs, CONTRACT.md draft (Phase 1 gate, run procedure with caps, stop conditions; correction turns deferred to live use; who answers Wingman's questions open for P1-7). Lead reran: 29 eval tests, 427 in all, tsc clean, two fake passes combined with exit 0, CONTRACT.md has no home path and no prompt text (0 of 65 share a 6-word run). Lead's answer to the agent's question: `--summarize` also refuses folders whose row-id sets differ (sent back); built, lead reran: 30 eval tests, 428 in all, tsc clean, the fake passes still combine. Review sent (handoffs/P0-4a-pre-baseline-review.md). Review: needs changes (first failed round). The version check, refusals and renumbering work, and privacy is clean. Findings:
- `--summarize` accepts the same pass twice;
- meta.json records no hash of prompts, cases or harness, and doesn't compare `jobs`;
- the version is checked once per pass while the updater is active;
- `--out` can overwrite another folder's summary;
- an argument after `--out` is dropped;
- CONTRACT.md's Part A needs log fields that don't exist yet;
- "rerun once" can't be done;
- the scout's cost may be counted twice;
- the half-width is credited to the wrong sprint;
- Δ isn't computed anywhere yet;
- low: a grandchild holding stdout outlasts the 30 s version timeout.

Lead decided each (handoffs/P0-4a-pre-baseline-round2.md, sent): realpath and stamp refusals; prompts, cases and harness hashes plus `jobs` compared; a low-budget flag; the version per row, with mismatches refused; `--out` guarded; all arguments taken; the CONTRACT edits (Part A's figures as P1-7 prerequisites, with a timeout-rate threshold PROPOSED; rerun the whole pass; only calls outside the main session add cost; credit sprint 2; Δ in P1-7); finding 8 left as a known limit. Plan differences for the developer: correction turns deferred (plan/11 lists them among the Phase 0 numbers); at least 2 valid runs per arm (sprint 3 needed 1). Round 2 built (eval):
- realpath and copy refusals;
- prompts, cases and harness hashes (the harness hash includes copy-hidden.sh) plus `jobs` in SAME_FIELDS;
- the low-budget note;
- the per-row Claude Code version, with mismatches refused;
- `--out` guarded, all folder arguments taken, unknown flags refused;
- the CONTRACT edits;
- finding 8 as a known limit.

The agent reports 32 eval tests and 430 in all passing, and the old fake-p1 passes refused for missing hashes. Its question: a stamp is `<pid>-1`, so two real passes could share one. Lead: a copy only when stamp AND started both match (sent); built. Lead reran: 32 eval tests, 430 in all, tsc clean, fake-p2a and fake-p2b combine, the same folder twice is refused, the old p1 passes are refused for missing hashes, no fake-claude left. Fixes-only re-review sent (handoffs/P0-4a-pre-baseline-round2-review.md). Re-review: pass. Every finding is fixed as decided, and every probe now fails where it should. Low items:
- N1: CONTRACT.md:37 conflicts with the harness-hash refusal across arms;
- N2: `.DS_Store` and `.pyc` files move cases_hash;
- N3: all-null row versions pass silently;
- N4: node_modules, Jarvis's .venv and the interpreters sit outside the hashes and the snapshot;
- plus the note that the fake passes predate the final replay.ts.

Lead (developer's standing "Fix small leftovers"):
- N1: the fields that must match across arms are named; harness_hash is within an arm only, and plain is rerun if the diff changes how runs execute.
- N2: skip those files.
- N3: count all-null rows, and refuse them in `--summarize`.
- N4: a Known limits section, plus a manual record of the interpreter versions before each pass.
- Fresh fake passes on the final file.

Sent as handoffs/P0-4a-pre-baseline-leftovers.md. Built (eval):
- N1: the fields to match across arms are named, plus a "Harness changed between arms" stop;
- N2: stray files are skipped in cases_hash;
- N3: missing versions are counted, and refused when every row is missing one;
- N4: a Known limits section (node_modules in 2 rows, a copied .venv in 1, Jarvis's venv, interpreters), with interpreter versions recorded per pass.

Lead reran (7 December 2026):
- 34 eval tests, 432 in all, tsc clean;
- fresh fake passes p3a and p3b combine, with exit 0;
- their harness hash equals the current file's (e09ea3eec4a2323);
- CONTRACT.md has no home path, and 0 of 65 prompts share a 6-word run with it;
- no fake-claude left.

Ready to commit. The leftover ~/jarvis-worktrees/wingman-p16-live is the lead's P1-6 live-test worktree (3 modified files, 2 untracked folders); its removal waits for the developer. Low: ListAgents can list the developer's other sessions into the git-ignored run stream. The developer skims the labels before the full baseline (plan/10) | | bun run test 13 pass; tsc clean; lead reran --check-baseline (12 of 12 fail first) and a fake replay (0 worktrees left) |
| P0-5 Three switch tests (evals/switch-tests.md) | eval (Opus) | P0-4 | not started | | |
| Phase 0 gate: baseline repeats across three runs | lead | P0-5 | not started | | |

## Phase 1, Stage B wrapper

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P1-1 Gate and classifier | gate-classifier (Opus) | Phase 0 gate | Classifier v2 approved by the developer (7 December 2026), ADR-0010 (docs/sprint4/classifier-v2-proposal.md); not built yet, so its work order follows the pre-baseline fixes. Developer (7 December 2026): "After the baseline fixes": step 0 (fail open on model failure) starts once the pre-baseline fixes are committed. Step 0 built by the lead (handoffs/P1-5-fail-open-review.md); review round 1: needs changes (risk floor skipped, named model ignored, no log reason, mentions dropped); round 2 fixed those, re-review: needs changes (second failed round: R1 high, a topic-shift re-prepare rewrites from the rules' guess; R2 an upward lift is never confirmed, no Fable note; R3 no-Opus config). Per lead.md the developer is asked before a third round. Developer (7 December 2026): "Third round". Round 3 (lead): no classification carried (only mentions, for previous); the model from route() with the session model as the hint, so its floor, confirm, Fable and allowed-model rules apply; 436 tests pass incl. the R1 runSession sequence; fixes-only re-review sent (handoffs/P1-5-fail-open-round3-review.md). Round-3 re-review: needs changes on one small item (third failed round). R1 is fixed on every path; R2 and R3 match route() in 7 cases. N1 (low-medium): on a first turn the router's reason was replaced, losing the Fable note and why a confirm asks. Note: a session already on Fable can get a downward stay (no effect). Lead fixed N1: the reason is replaced only when nothing was forced (no confirm, no model change, no named model); first-turn tests added (they fail on the round-3 rule); 436 tests pass, tsc clean. The developer is asked whether to commit or re-review. Developer (7 December 2026): "One more review"; round-4 fixes-only re-review sent (handoffs/P1-5-fail-open-round4-review.md). Round-4 re-review: pass (N1 fixed; 1,230 enumerated cases match route(); R1–R3 clean). Low M1 (log only): a session on Fable with a named model the floor refuses logged a reason naming the guessed type. Lead fixed it under "Fix small leftovers" (the reviewer's condition: a named model counts only when used), test added (fails on the round-4 rule); 436 tests pass, tsc clean. Committed (`1b23fbb`). Step 1, decision columns in the label skim (handoffs/C2-1-label-columns.md, eval): done, and the lead reran the checks. All 65 rows have `v2`, 13 of them blind, including 4 of the 21 bug_fix and feature rows. Every ask slot is allowed for its workflow, and every question is at most 160 characters. Excerpts are at most 300 characters. The skim has 65 v2 lines, with bug_fix and feature rows first. 34 eval tests and 436 tests pass, and tsc is clean. Developer's label pass (7 December 2026): "all fine". The 52 pre-filled rows and every task type are confirmed as they are. The 13 blind rows were still empty. Developer: "Pre-fill them too", which drops the check of how much pre-fills sway the labels. Sent to eval (handoffs/C2-1b-blind-prefill.md) and done; the lead reran the checks. All 65 rows are pre-filled. The 52 confirmed rows and every task type and excerpt are unchanged. The 13 NEW rows come first in the skim. 34 eval tests and 436 tests pass, and tsc is clean. Developer (7 December 2026): "All fine" on the 13, so all 65 labels are confirmed. Step 2 (measure today's rules and Haiku against the labels; 65 Haiku calls, cents): developer (7 December 2026): "Yes, run it". Sent to eval (handoffs/C2-2-v1-haiku-measure.md). Built: evals/classifier-eval.ts and its test (38 eval tests and 440 tests pass, tsc clean; uncommitted). The live run stopped by its own rule after 5 failed calls, at $0: the plan sign-in had expired. The lead confirmed it with a direct call outside the wrapper. Free rules-only numbers: of 65 rows, 5 pass through and 8 are decided by the rules (type right 3/8, workflow right 5/8); 52 need the model. Type-map ceiling: 52/65. The developer signed in again ("Signed in, rerun"). The rerun (evals/runs/classifier-v1b, $0.0149) covered all 65 rows, and the lead recomputed every number from the row file:
- **Haiku:** answered 58, timed out 7. Median 2,589 ms, 90th percentile 4,001 ms.
- **Haiku accuracy, on the answered rows:** type 33/58, workflow 43/58 (74%).
- **v1, end to end:** type 29/65, workflow 42/65; 8 sent as typed (5 control messages, 3 with no Haiku answer).
- **Workflow mix-ups:** change → diagnose 5; decide_plan → question 4; change → none 4.
- **Continues previous:** 26/35 yes and 17/23 no (both 74%).
Next: step 3. The script gets reviewed with it, before it is committed. Developer (7 December 2026): "Go on to step 3". Sent to eval (handoffs/C2-3-classifier-eval.md). It is free and has these parts:
- three arms: pass-through, rules-only, and v1 frozen from the classifier-v1b picks;
- every §4 metric and the PROPOSED cost weights;
- a `--runs N` flip rate, tested with a fake claude only;
- the launch targets, PROPOSED, in a new CONTRACT.md section.

Built. The lead reran the checks:
- 45 eval tests and 447 tests pass, and tsc is clean;
- the second freeze exits 2, and engine/ is unchanged;
- no prompt window is in a tracked file;
- v1's workflow 42/65, ask 2/19 and 2/2, risk 2/10 with 1 false positive, and weighted cost 26 were all recomputed independently.

Review sent (handoffs/C2-3-review.md). Round-1 review: needs changes. Its 8 findings:
1. the wrapper could pass a `.env` API key to claude;
2. sent as typed lost the risk floor;
3. per-type usable was judged on recall alone;
4. a reused `--out` was read;
5. the frozen file wasn't tied to text;
6. v1's risk was not `floorOf`;
7. reply text was logged;
8. the statistics methods were mixed.

Round 2 sent to eval with the findings word for word and the lead's decisions (handoffs/C2-3-round2.md). Round 2 is done:
- Every finding has a test that fails with its fix reverted.
- v1 was re-frozen with hashes. It matches step 2 on 65/65, and only 3 no-answer rows' risk moved from null to false.
- The rules-only arm's risk is now 2/10 recall with 3 false positives, because the floor is kept on unsure rows.
- The lead reran the checks: 58 eval tests and 460 tests pass, tsc is clean, and the CONTRACT diff is additions only.

Fixes-only re-review sent (handoffs/C2-3-round2-review.md). Result: pass, with nothing new.
- Findings 1–8 are fixed as decided. The `.env` scenario now shows the key unset, three ways.
- Each of 11 one-fix reverts fails its test.
- `unsureRisk` matches `prepare()` on all 52 unsure rows (4 lifted).

Ready to commit. Open for the developer: whether v2 classifies too-long prompts (5 rows, all real tasks); the PROPOSED minimums (30 control, 30 high-risk, 30 asks, 5 per type); and a control label column for step 6. Committed (`3a38701`). Developer (8 December 2026), asked in plain words:
- Long prompts: "Check, never rewrite". v2 classifies a prompt over the length limit for the model choice and the risk floor, asks nothing about it, and sends it exactly as typed. Pastes (a code block, or over 40 lines) still go as typed; the question covered length only.
- Step 6's examples: "Targeted sets". A random held-out set of 50 judges the workflow, plus 30 high-risk prompts, 30 where a question is right and 30 control messages found in the transcripts (about 30–40 extra minutes of labelling). This settles the minimums of 30 and adds the control label. The other PROPOSED numbers in CONTRACT.md stay open.

Step 4 (build v2) is in progress. The lead tagged `3a38701` as `classifier-v1` (local; not pushed). The work is split into five parts, each with its own handoff:
- 4a, eval (sent): freeze the rules-only arm, and make the classifier eval read v1 and rules-only from frozen files only, so v1's code can go (handoffs/C2-4a-freeze-rules.md).
- 4b, gate-classifier: the facts, the model's input, schema and parser, the combiner, the workflow config, and deleting v1's scoring (handoffs/C2-4b-classifier-v2.md).
- 4c, framework: the rewriter's single question with the `value` slot, and the pass, facts and brief policies (handoffs/C2-4c-rewriter-v2.md).
- 4d, router: reads the v2 result (handoffs/C2-4d-router-v2.md).
- 4e, lead: engine/types.ts first, then the pipeline (the schema call, its log fields, long prompts, "unknown", side jobs from the relation) and one live `--json-schema` check, which needs the developer's OK.

4b to 4d go out together once 4a is done and the types are in. Then one review covers the whole of step 4, and one commit follows.

4a is done, and the lead reran the checks:
- 52 eval tests and 454 tests pass, and tsc is clean.
- The grep for v1 engine code in the two eval files finds nothing.
- evals/runs/classifier-rules-frozen.jsonl has 65 rows and is git-ignored.
- The free-arm summary is byte-identical to step 3's.
- No prompt overlaps the changed files (counts-only check).

Eval left one item outside its area: evals/CONTRACT.md's Classifier section is partly stale (rules-only via `decide()`, the freeze refusal, `--runs`). It is fixed with step 5's v2 arm.

The lead put the v2 types in engine/types.ts:
- new: `Workflow`, `AskSlot`, `Policy`, `PromptFacts`, `ModelReading`, `ClassifierCall`, and `ClassifierResult` in its new shape;
- `DecisionLogEvent.classifier_call`;
- engine/types.test.ts updated to the new shape.

4b, 4c and 4d are sent to gate-classifier, framework and router (8 December 2026). Until they land, tsc errors are expected in their folders, the pipeline and engine/ui/screen.ts (`second_type`). The screen belongs to the interface agent; that fix goes into 4e.

4d (router) is done, and the lead reran the checks: 98 router tests pass, and tsc shows no errors in engine/router/. The change:
- `route()` reads workflow, a nullable task_type, second_job and risk_high;
- `decided_by`, the unsure branch and the `side_needs` input are gone;
- with no type, nothing is delegated and the reason names the workflow;
- the relation decides the side job: after_main and independent split, and same_brief stays in one brief.

The router asked two questions, and the lead answered both:
- Tests as a second job now split when the relation is after_main, which v1 never did. That is intended. The classifier's system prompt defines same_brief as "same change, needs its context", for example a fix plus its test (sent to gate-classifier as an addition to C2-4b). Until step 5 lists reliable types, the combiner drops every second job. Under the "pass" policy, the pipeline adds no split lines (4e).
- On an "unknown" workflow, a risky type sets no floor. That's moot: the combiner never keeps a type there, because no type fits "unknown". risk_high and the security domain still set the floor.

rules.json keeps `tier` and `output` on every type, because the router reads them (also in the C2-4b addition).

The live `--json-schema` check: the developer approved it on 8 December 2026 ("Yes, run the check"), and the lead ran one Haiku call. It used a made-up prompt, the plan sign-in with childEnv, the classifier's isolation flags, and a draft schema with the ModelReading shape (enums with null, anyOf for ask and second_job, no extra keys). Result:
- Claude Code 2.1.337, model `claude-haiku-5-5`, subtype success, $0.00049, 3.0 s wall time, 2 turns;
- the answer arrives as an object in `structured_output`, and the same JSON as text in `result`;
- it matched the schema.

So the pipeline reads `structured_output` and falls back to parsing `result`. parseReading stays strict either way, and `error_max_structured_output_retries` counts as an invalid call.

4c's follow-up is done: `out_of_scope` is gone from every template, so scope stays as typed; done_when stays a step; facts carry no scout summary or example file. The lead reran: 45 rewriter and framework tests pass.

4b (gate-classifier) is done: decide() returns pass-through or facts (a long prompt gets facts with `long: true`, a long paste still passes); SYSTEM_PROMPT, SCHEMA, modelInput (tags escaped, the prompt cut to its first 4,000 and last 2,000 characters), a strict parseReading, CLASSIFIER_VERSION, combine and parseClassifierConfig; v1's scoring deleted; rules.json cut to what is read. The lead reran: 137 gate and classifier tests pass. The lead accepted all six of its questions as built:
- second_job is not checked against the main workflow (a migration plus its commit message crosses workflows);
- "unknown" keeps safe defaults (Opus, a change), though the pipeline sends it as typed anyway;
- ask_one_question is no longer emitted;
- no workflow allows "sample";
- two_actions is not sent to the model;
- write's default domain is docs.

4e (lead) is built:
- askClassifier: one `claude -p` call with the strict schema, the input on stdin, a 4 s timeout and its own process group. It logs `classifier_call` (outcome, ms, cost, model id, version).
- prepare(): decide, then the call, then combine, then rewrite, then route.
  - A failed call goes as typed, "unsure".
  - An "unknown" workflow goes as typed, "unknown". This is checked after the classify block, so a re-route with a passed-back classification can't skip it; integration found that gap.
- `routedAs()` is the one view the router gets, also in keepModel:
  - "unknown" routes as a typeless change;
  - "pass" and a long prompt drop the types, so no delegate or side-job line is added.
- Reason "facts" is separate from "brief". `previous_prompt` replaces `previous`, and is null after a secret.
- --no-text also blanks the model's question in the log.
- The screen: "sent as typed (workflow)", the "unsure" and "unknown" lines, and "Framework: facts".
- The pipeline and UI tests use a stand-in classifier reply.

The lead's whole-step rerun:
- 428 tests pass, tsc exit 0, 52 eval tests pass;
- no eval prompt in any changed file, whole or as a 30-character window; no local paths.

Whole-step review sent (handoffs/C2-4-review.md). Result: needs changes, with 9 findings. Round 2:
- 1 and 2: a skipped question, in the loop or in `wingman run`, is routed, floored and logged, and goes as typed. Before, it re-prepared raw.
- 3: the router agent added `words_only` (handoffs/C2-4-round2-router.md). It turns off delegation and the side route but keeps tiers and floors. `routeView()` replaces `routedAs()` and keeps both types, so "pass" no longer drops a risky type's floor. Router: 109 tests.
- 5: gate-classifier cuts each listed file and symbol to 120 characters, and the tag escape also catches a cut tag (handoffs/C2-4-round2-classifier.md). 139 tests. Lead: the remaining worst case, about 17.5k characters, is accepted.
- 6: tests for a failed call's floor, a secret typed in an answer, and an incomplete reading.
- 7: `ask_one_question` and `MissingFact` are removed.
- 8e: `AUTO_SPLIT = false` (ADR-0010: a split runs automatically only after the replay shows it helps). Automatic mode and `run` merge a second job; the review screen still offers it.
- Recorded with no change:
  - 4: the floor applies only to change outputs, per proposal §3.3 and E22. Step 5 scores the floor that was applied.
  - 8b: the CLI version is not logged, since the ADR's logging list governs.
  - 8c: test_command_known is left to P2-1.
  - 8d: Phase 1 has no pointers or checks, so "facts" adds only the guardrail and the answers. Flagged for P1-7.
- 8a: the developer chose "Yes, stay in task" (8 December 2026), so a failed call never starts a new task.
- Lead's rerun: 445 tests pass, tsc exit 0, 52 eval tests, privacy check clean.

Fixes-only re-review sent (handoffs/C2-4-round2-review.md). Result: pass, and every new test fails with its fix reverted. Routing with `words_only` missing or false matches round 1 on 300,000 random inputs. One new low item: three comments said delegation needs a brief, but it needs a type and `words_only` false. The lead fixed pipeline.ts; the router agent is fixing the README and index.ts comments (handoffs/C2-4-round2-router-wording.md). Lead's rerun after the fix: 445 tests, tsc exit 0, 52 eval tests. Committed (`dbc6940`).

Step 5: the developer approved the paid v2 eval on 8 December 2026 ("Yes, run step 5"). Sent to eval (handoffs/C2-5-v2-eval.md) in two parts:
- part A (free): the v2 arm, preferably through prepare(), with the previous turn read locally from the source transcripts. It also adds a "floor applied" metric for finding 4, tests, and CONTRACT.md fixes;
- part B: the live run of 65 × 3, starting only after part A passes review. Expected cost is a few tenths of a dollar, with the $1 stop.

No tuning in this task.

Part A is built:
- the v2 arm calls prepare() with the eval's wrapped claude;
- the context comes from the source transcripts: 65 of 65 rows found, kept in a git-ignored file with hashes;
- "floor applied" routes each answer as a first turn with Haiku requested;
- 28 classifier-eval tests.

Lead's answers:
- a gate pass counts as no floor;
- latency covers only rows that made a call.

Lead's rerun: 455 tests, tsc exit 0, 62 eval tests. The free arms' summary is byte-identical to step 4a's. Review sent (handoffs/C2-5-review.md).

Result: pass, nothing blocking, six low items.
- Before the run, these go to eval (handoffs/C2-5-round2.md):
  - 1: an Ask's floor re-runs prepare() instead of a copied route() call;
  - 2: the summary says v2's type comes from the model's reading;
  - 3: the CLI prints repo-relative paths;
  - 4: four missing tests;
  - 6: refuse a --context path that isn't git-ignored.
- 5 is accepted: the gate sees the 600-character reply tail rather than the full reply, and the two agree on all 65 rows. It gets one sentence in CONTRACT.md.

Round 2 is built:
- an Ask is re-run through prepare() with empty answers, which makes no second call;
- v2's summary notes that its type comes from the model's reading;
- the CLI prints repo-relative paths;
- 4 tests are added;
- a --context path that isn't git-ignored is refused.

The eval agent ran 10 reverts, and each one failed a test. Lead's rerun: 456 tests, tsc exit 0, 63 eval tests, the free arms byte-identical, no paths. Part B (65 × 3 live) started at the lead's go.

Part B ran all 3 runs, with no stop rule fired: $0.0396 recorded over 139 answered calls. Run 1 (the free arms are unchanged from 4a):

| | v1 (frozen) | v2 |
| --- | --- | --- |
| Workflow right | 42/65 | 40/65 |
| Sent as typed | 8 | 20: 18 timeouts, 2 pastes |
| Weighted confusion | 26 | 25 |
| `risk_high` recall | 2/10 | 6/10 |

- **v2's floor:** applied on 6 of the 10 high-risk rows, with 0 false positives out of 55.
- **Asks and continuations:** v2 asked nothing (the set has 2 labelled asks). It got "continues" right on 38/45.
- **Timeouts are the problem:** 50 of 189 calls (26%) hit the 4 s limit. Part A's budget is at most 5%.
  - Answered calls: p50 3,510 ms, p95 3,913 ms, slowest 3,943 ms.
  - On the 45 answered rows, workflow is right on 40/45, and all 5 high-risk rows got the floor. The lead counted this from the rows.
  - Every floor miss is a timeout: only 1 of the 5 timed-out high-risk rows had the keyword floor.
- **Flip rate:** workflow flipped on 28/65 rows, 24 of them with a timeout in some run. Of the 34 rows answered in all three runs, 4 flipped.
- **Context:** 0 of 65 rows had none.
- The timeout (`HAIKU_TIMEOUT_MS`, the developer's choice of 5 December) went to the developer, who chose "Measure, then set it" (8 December 2026). Sent to eval (handoffs/C2-5b-latency.md):
  - a `--timeout-ms` flag;
  - one pass of 65 with a 15 s limit, about $0.02;
  - the timeout share for each limit from 4 to 10 s.

  The lead then sets the limit, and a final 3-run eval follows (about $0.05).

Step 5b result: all 63 calls answered within 15 s, with p50 3,742 ms, p95 4,636 ms and the slowest 4,902 ms. Cost $0.0153.
- **Simulated limits:**

  | Limit | Calls timed out | Workflow right |
  | --- | --- | --- |
  | 4 s | 22/63 | 33/65 |
  | 4.5 s | 6/63 | 47/65 |
  | 5 s to 10 s | 0/63 | 52/65 |

- **With every call answered:**
  - workflow 52/65, weighted confusion 13;
  - codebase_question 18/20 recall and 18/22 precision, the first type to reach "usable";
  - floor 6/10 with 0 false positives, against 2/10 from keywords alone;
  - second job 9/12 precision and 9/17 recall;
  - continues 50/63.
- **Lead:** `HAIKU_TIMEOUT_MS = 6000`. 5 s lost no call, but it was only 98 ms over the slowest one, and the median moved by about 230 ms between runs. The limit bounds only the worst case. ADR-0010 and the proposal still say 4 s; this note and the constant's comment record the change.
- **Final 3-run eval at 6 s:** sent to eval (handoffs/C2-5c-final-run.md), with the test and CONTRACT.md:97 now following the constant.

Step 5c result: 0 of 189 calls timed out or failed, against the 5% budget.
- **Latency:** answered calls ran p50 3,678 ms, p95 4,730 ms, with the slowest at 5,181 ms.
- **Run 1, v2 against v1:**

  | | v2 | v1 |
  | --- | --- | --- |
  | Workflow right | 53/65 | 42/65 |
  | Weighted confusion | 14 | 26 |

  - Fine types: bug_fix 5/12 with precision 5/5, feature 5/9 with precision 5/5, codebase_question 16/20 recall and 16/19 precision ("usable").
  - Floor 6/10, with 0 false positives in every run; `risk_high` 6/10 with 1 false positive.
  - Second job 11/14 precision and 11/17 recall, relation 8/11; continues 49/63.
  - Asks: 0 (2 labelled).
- **Other runs:** workflow right 58/65 and 56/65. The workflow flipped on 12/65 rows and the floor on 1.
- **Cost:** $0.0457 in all. Step 5 in total cost about $0.10.
- **Lead:** reran the checks (456 tests, tsc exit 0, 63 eval tests, free arms byte-identical, no paths) and the run's counts. The lead read the small `--timeout-ms` diff itself; it was not sent for review.
- **Left for later:**
  - one weight-3 miss, a high-risk devops question read as a change;
  - 3 decide_plan rows read as question;
  - asks can't be judged until step 6 adds labelled asks;
  - the held-out set waits for step 6.

Committed (`df5cdb8`).

Step 6: the developer started it on 8 December 2026 ("Yes, start step 6"). Sent to eval (handoffs/C2-6-label-sets.md).
- The held-out set is 140 rows from the candidate pool, minus the dev rows and their sessions:
  - a random 50, drawn first with a fixed seed;
  - 30 asks, 30 high-risk and 30 control rows (10 of the control rows are near-miss tasks), found from what the transcripts show happened. None are found by Wingman's classifier, the gate or Haiku. At least half the high-risk rows come from what the turn touched, not keywords.
- The eval agent pre-fills the labels by reading, with a new `control` label and 20% of rows blind. There are four skims for the developer to confirm.
- A `--heldout` mode refuses to run until every row is confirmed, and logs each run.
- Free: no model call.

Part A is built.
- Pool: 1,153 candidates; 618 left after dropping the dev rows, their near-duplicates and sessions, and 3 rows the scrub emptied.
- Sets: random 50 (seed 20261208), ask 30, high-risk 19, control 30 (20 control and 10 near-misses).
- 15 of the 19 high-risk rows came only from what the turn touched.
- `--heldout` refuses while rows are unconfirmed. 460 tests pass, tsc is clean, and the free arms are byte-identical.

Lead's answers (handoffs/C2-6a-round2.md):
- high-risk: widen "touched" to the rest of the same task (up to 5 turns, `touched_later`), and don't pad;
- add 10 more control rows;
- drop the 4 random rows that weren't typed (side-session briefs and an interrupt marker), take the next 4 in seeded order, and make extraction skip them;
- the scrub now catches credential-like URL query values;
- the contact details in one ask row stay, in git-ignored files only.

Round 2 is built.
- Sets: random 50 (the 4 untyped rows replaced by seeded positions 51 to 54), ask 30, high-risk 22 (3 `touched_later`; 18 of 22 don't depend on the words; still under 30, not padded), control 40 (30 control picks and 10 near-misses).
- 142 rows, 28 of them blind. 33 rows are pre-filled as control, plus the blind ones.
- The scrub catches URL query keys: 3 candidate rows changed, and no dev row. Extraction skips interrupt markers.
- 462 tests pass and tsc is clean. The free arms are byte-identical, and `--heldout` refuses.

Lead:
- high-risk keeps all 22 rows. Two sessions hold 9 of them, so the report also gives recall at 3 per session;
- the four skims went to the developer;
- the review was sent at the same time (handoffs/C2-6-review.md), with anything that would redo labels marked blocking.

Review: needs changes.
- Finding 1 might have mattered: each skim's header example used a real blind row's id with example values, on 4 rows. The developer had sent no labels yet.
- The others:
  - `found_by` on control rows gave away the builder's control call;
  - `--heldout --v2` crashed after logging when the stop rule fired, and logged a refused `--out`;
  - there was no high-risk line capped at 3 per session;
  - 9 of the 28 blind rows had stray proposals in labels.ts;
  - 6 mutations went uncaught.
- The draw, dev overlap, context, privacy and the dev-set path were all confirmed.
- Lead: fix 1 to 6 (handoffs/C2-6b-review-fixes.md). The blind proposals move to a hidden git-ignored file, filled for all 28 rows, for the sway measure and never merged. Accept 7: the scrub eats trailing punctuation, which errs toward redacting more.

Fixes are built.
- The skim headers use `<id>`: 2 lines changed per skim, and the row blocks are byte-identical.
- Control `found_by` is uniform.
- `checkOut()` runs before a held-out run is logged, and v2 is scored over the rows it reached.
- The capped high-risk line uses `seeded_rank` (19 of 22 rows kept).
- The 28 blind proposals are in a hidden file. `loadHeldout` refuses an unconfirmed blind row that has a value, so part B fills and confirms in one write; the lead accepts that.
- 10 of 10 mutations are caught.

Lead's rerun: 463 tests pass, tsc exit 0, `--heldout` refuses and writes no log, and no real id appears in any header. The fixes-only re-review was sent (handoffs/C2-6b-rereview.md). The skims went to the developer.

Re-review: pass on all 7 findings. Each skim changed only header lines 7 and 8, and the row blocks are byte-identical. 17 of 17 reverts are caught. A simulated part B shows the blind guard never refuses a correctly confirmed row.
- N1: `seeded_rank` for part A follows the seed+2 order of the final 83-candidate list, not the order of the first 65 rows read. In one session the capped line would swap one row. Lead: keep it, because that order is what reproduces from the seed and the data. A comment records it.
- N2: in a stopped run the control line now says "over every row reached".
- No label is affected.

N1's comment and N2's wording are in. The control line reads "over every row reached" in every run. Lead's rerun: 463 tests pass, tsc exit 0, and `--heldout` refuses. Part A is committed (`d045c09`). Part B waits for the developer's labels.

New task type, 9 December 2026: the developer decided in a side session to add `progress` under decide_plan, for questions about where the work stands and what comes next, with `planning`'s tier, framework and rewrite policy. Confirmed here ("Yes, ADR then build"), and recorded as ADR-0011 ("Yes, write it"), which supersedes only ADR-0010's type list. The lead added it to engine/types.ts. Sent at the same time: to gate-classifier, the classifier map, prompt line and rules.json row (handoffs/C2-6p-progress-classifier.md); to eval, the eval maps and a git-ignored list of rows that may be `progress` for the developer to re-check (handoffs/C2-6p-progress-eval.md). The router and frameworks need no change: the router reads each type's tier from rules.json. Built:
- CLASSIFIER_VERSION went from 4decad62dbc9 to 52af6686d800.
- Router E38's case count went from 720 to 756 (handoffs/C2-6p-progress-router.md), and a test checks that progress routes like planning.
- The eval maps are updated, with one test.
- The git-ignored candidate list holds 14 rows: 3 dev, 8 labelled held-out, 3 blind with no type shown.

Lead's rerun: 466 tests pass, tsc has 0 errors, and both git-ignored files are ignored. In review (handoffs/C2-6p-progress-review.md).

Review: needs changes, but the code passed. Every type list is updated, `progress` routes like `planning`, and 11 of 12 reverts are caught (the twelfth can't change a route). Findings:
1. The candidate list held 3 blind rows: medium.
2. The skims didn't list `progress`: low.
3. CONTRACT.md:48 said "13 of the 20": low.
4. The plan docs said 20 types: low.

Round 2 (handoffs/C2-6p-round2.md):
- The 3 blind ids are off the list, and the list holds 11 rows.
- The developer had already been pointed to the list, so part B leaves those 3 out of the blind proposal comparison. They are recorded in the git-ignored evals/set/heldout-blind-proposals-excluded.jsonl: c-4bdb9c1207, 20b07f9cb2 and fe652ddd87.
- The skim headers list `progress`, and the row blocks are byte-identical.
- CONTRACT.md now says "13 of the 21". The lead added one sentence to plan/06 pointing to ADR-0011.

Lead's rerun: 466 tests pass and tsc has 0 errors. The eval agent asked whether CONTRACT.md:67 ("Seven types have no rows") needs updating. Lead: yes, with the dev-set rerun, once the re-check settles the counts.

The conversation was rewound after this. Files were kept, but the reviewer's history was lost, so a fresh reviewer runs the fixes-only re-review (handoffs/C2-6p-rereview.md).

Re-review: pass. All four fixes are in, and no code changed after round 1. A rebuild in scratch gives byte-identical skims and set files. Before part B, the sha256 prefixes are: heldout.jsonl 6d2257160e1c, heldout-context.jsonl f9efa7998ab8, proposals 2ad0fd52055c. Three low notes:
1. CONTRACT.md:67 says "Seven types have no rows", against line 48's 21. Deferred to the dev rerun, as decided.
2. The exclusion file's path was named only in a handoff. The path and the 3 ids are now in this log.
3. plan.md:18 and checklist 6.6 said 20 types. Both now add "(21 since ADR-0011)".

The developer's labels put `progress` under question. Asked "Should progress sit under the question workflow?", they answered "Yes, under question" (9 December 2026). ADR-0012 is drafted to supersede ADR-0011's placement and waits for the developer's OK on its wording. Fresh builders, since the rewind lost the old ones, did handoffs/C2-6q-progress-to-question.md:
- `progress` is now a question type with `codebase_question`'s rules.json values: RTF, sonnet, answer.
- It is in the router's `ONE_OFF`.
- The decide_plan prompt line is back to HEAD's wording.
- CLASSIFIER_VERSION is 3c83f226849b.
- No label is `progress` yet.

Lead's rerun: 466 tests pass, tsc has 0 errors. Review (handoffs/C2-6q-review.md): pass. 339,552 comparisons through combine and route found 0 differences from `codebase_question`, and 8 of 8 reverts are caught. Two low notes, neither active while `reliable_types` is empty:
1. As a one-off, a status question goes to the scout. The scout has no conversation history and no Bash for git history. Asked of the developer with ADR-0012.
2. The RTF brief has no `progress` wording, so under a "brief" policy `progress` would send as typed. Lead: deferred to P1-7, which sets the per-workflow policies.

The lead deleted 3 scratch copies, outside git, that held prompt excerpts.

Note 1, asked in plain words: the developer chose "ok keep it to main" (9 December 2026). ADR-0012 is written that way, and ADR-0011's "Superseded by" line and the plan/06 sentence point to it. Router (handoffs/C2-6r-progress-main-session.md):
- `ONE_OFF` is back to HEAD's set.
- `splitSide` gives `progress` no subagent.
- The test compares `progress` with `codebase_question` under `words_only`, and a counter makes sure delegation really happens for the comparison.

Lead's rerun: 466 tests pass, tsc has 0 errors. Review (handoffs/C2-6r-review.md): pass. In 449,280 cases `progress` is delegated 0 times, and otherwise it routes like `codebase_question`. Each guard is caught by a test. Two low notes:
1. The state doc and this log were behind; now updated.
2. Under a "brief" policy, the type-agnostic `scout_first` modifier can still tell the main session to start with the scout on a whole-repo status question. Lead: deferred to P1-7, with the RTF wording for `progress`.

Committed (`fd8f31f`).

13 December 2026. The developer: "delete the jarvis worktree. i will do the heldout labels after sometime ... start the dev-set rerun and held-out, do the p1-7, p0-5, phase 0 gate also start it." Lead's reading and actions:
- The P1-6 live-check worktree of Jarvis is removed. It was on a detached HEAD, with 19 lines of the live check's own edits from 5 December. `git -C ~/jarvis worktree list` now shows only the main checkout.
- The held-out run waits for the developer's labels: `--heldout` refuses until every row is confirmed. P1-7 waits for them too: ADR-0010 says "P1-7 waits for v2 to be evaluated", and the held-out set decides `reliable_types`.
- P1-7's rewrite arms also wait for two decisions by the developer:
  - who answers Wingman's questions during a replay (CONTRACT.md, "Questions Wingman asks during a replay");
  - the PROPOSED numbers.
- The baseline is approved by the developer's "do ... phase 0 gate" after the lead showed its cost ($66–330 API-equivalent for 3 passes). The lead uses the contract's PROPOSED cap ($110 for pass 1, then 1.5 × pass 1's real cost) and its PROPOSED Phase 0 gate (success spread at most 0.10, cost-per-completed spread at most 25% of the median). Every stop condition stays.
- Before the baseline (handoffs/P0-4b-baseline-prep.md, eval):
  - the dev-set rerun for CLASSIFIER_VERSION 3c83f226849b;
  - `prompts_hash` stops hashing labels, so relabelling a dev row later does not break the baseline-to-P1-7 comparison.
- P0-5 (handoffs/P0-5-switch-tests.md, a second eval agent): built with a fake claude first. The live run is capped at $10 API-equivalent and timed between baseline passes, so plan-usage readings are not skewed.
- P1-7 prerequisite, Part A of the contract (lead): the Haiku call's time, outcome and cost were already logged (`classifier_call`). The decision log now also keeps:
  - `rules_ms`, the gate and rules alone, carried through an Ask like `call`;
  - `sent_chars`, kept even with `--no-text`.
  One new pipeline test checks both. Breaking either field, or the Ask carry, makes it fail. 36 pipeline tests pass, tsc is clean.
- Results of the P0-4b prep (eval):
  - **Dev rerun** ($0.058): workflow right on 54/65 (step 5c: 53), type 36/65 (41), floor 6/10 with 1 false positive (0), 0 of 189 calls timed out.
  - The 3 dev `progress` candidates are picked as `progress` in every run. Relabelled, workflow would be 57/65 and type 39/65.
  - The slowest call took 5.8 s against the 6 s limit (step 5c: 5.2 s). Watch it on the held-out run.
  - CONTRACT.md:67 now says eight types have no rows.
  - **`prompts_hash`** leaves out `task_type`, `v2` and `note`; every other field is hashed.
- Review (handoffs/P0-4b-review.md): pass, with three low findings:
  1. P1-7 takes types from the current prompts.jsonl, not from runs.jsonl. CONTRACT.md Part B now says so, and that no run input lives in `v2`.
  2. The lead's tests now cover `rules_ms` on the gate pass-through, the as-typed send and all three carries in session.ts. Dropping each carry fails a test.
  3. The hash test now covers `allowed_tools`, `repo`, `commit` and row order.
- 475 tests pass and tsc is clean. One UI test failed once, while an agent's tests ran at the same time. It then passed 3 runs in a row.
- P0-5 is built: 7 model turns, about $2.66 expected and $4.48 at worst, about 13 minutes. Its review (handoffs/P0-5-review.md) went to the reviewer by message, because a hook blocked spawning a second reviewer.
- Committed: `316e9e5` (`prompts_hash` and CONTRACT.md) and `21536af` (`rules_ms` and `sent_chars`).
- P0-5 review: needs changes, round 1.
  - Medium: Jarvis's tracked settings set a `fallbackModel`, so a turn that falls back from Opus would go unnoticed.
  - Five lows: untested guards, small cap overshoots, ways to misread (a) to (c) and `/usage`, absolute paths in the summary, and one request per turn assumed.
  - The findings went word for word to the builder (handoffs/P0-5-round2.md). The re-review brief is handoffs/P0-5-rereview.md.
- Baseline pass 1 started 13 December, 16:07 UTC: `bun run evals/replay.ts --runs 1 -j 1 --max-cost-usd 110 --out evals/runs/baseline-p1`.
  - Versions are in the git-ignored evals/runs/baseline-notes.txt: claude 2.1.337, node 26.11.1, python3 3.12.7, Jarvis venv 3.12.15.
  - Snapshot 0 is in evals/runs/baseline-snap-0.txt.
  - This repo is one of the 8 snapshot repos (the `wingman` rows), so during a pass nobody commits or adds, deletes or renames a file in it.
  - Each pass is bracketed by its own before and after snapshots. P0-5's live run and its commit happen between passes.
- P0-5 round 2 is done: all six findings fixed, 15 switch tests, and each of 17 removed guards fails a test. Lead rerun: 483 pass, tsc clean, the estimate unchanged at $2.66, and git status unchanged.
  - The new stop rules: a main-thread model that differs, no prompt tokens, any listed tool, and one request per turn (message ids and num_turns).
  - Open risk: num_turns of 1 on a no-tool turn is inferred, not seen yet. If it's wrong, the run stops after A1, at about $1.02.
  - The re-review (round 2 of 2) went to the reviewer by message.
- P0-5 re-review: needs changes again. Round 2 of 2 failed, so the lead stops and asks the developer (lead rule). Three lows, none about cost, the cap or isolation:
  1. The new label check calls correct prose answers `wrong-label`, for example "w1 for north".
  2. The username is still in the summary, inside the dashed session-folder name.
  3. 4 mutations fail no test: the probe cost, the remaining budget, the uncached values, and `since_same_model_ms`.
  - num_turns: the A1 inference holds (5 real streams). Resumed turns have not been seen; a false stop would cost about $1.09 at A2.
  - Optional fix: apply the num_turns stop only on a session's first turn.
- Developer: "One more fix round".
  - Round 3 decisions:
    - drop `wrong-label` and record the nearest labels, with the pairing judged by hand in the write-up;
    - replace the dashed home path;
    - add asserts for M21, M20b, M26 and M30;
    - apply the num_turns stop only on a session's first turn.
  - The round 3 handoff is appended to handoffs/P0-5-round2.md, and its check brief to P0-5-rereview.md. New files would have changed the baseline's `git status` snapshot.
- P0-5 round 3: the check passed.
  - Lead rerun: 16 switch tests pass 3 runs in a row, the full suite is 484 pass, tsc is clean, and the estimate and git status are unchanged.
  - Reviewer: 39 of 40 mutations caught. The one missed (R6, a multi-word answer's nearest labels) doesn't matter.
  - One Low test gap remains: the 150 ms window is wider than a fake turn (about 50 ms), so a gap measured from the turn's start passes (M30c, M30d). The builder is fixing it in the test only: the fake sleeps about 300 ms per turn in the full run. The lead checks it; there is no further review round.
  - The live run goes after baseline pass 1, then the commit.
- P0-5's test gap is closed: the fake's model turns sleep 300 ms in the full run (test file +3 −1).
  - Lead check: a gap shifted by a turn's length (+350 ms) now fails a test, and the switch tests pass 3 runs in a row.
  - A fixed +140 ms offset (M30d) still passes. The lead accepts that: no plausible edit makes it, and a 20 ms window would risk false failures on a busy machine.
  - P0-5 is ready for its live run after baseline pass 1.
- Baseline pass 1 ended at 17:25 UTC (started 16:07). The before and after snapshots match.
  - It is not usable: 28 rows ok (20 checks passed), 37 `run_error`, $26.73 spent.
  - The cause was the network, not the harness. From 16:56:37 to about 16:57:55 UTC, every call failed with "API Error: Unable to connect to API: SSL certificate has expired".
  - Each failing row took about 2 s, so the harness ran through 36 prompts during that outage. Plan usage was fine (five-hour window at 39%), and the connection was healthy again by 17:26.
  - Decision (lead): rerun pass 1 in full, in a new folder; baseline-p1 is kept.
  - First, P0-4c (handoffs/P0-4c-api-error-stop.md) makes replay.ts stop on a connection error, like a usage limit.
  - Cost: about $27 is already spent, and about $55 per full pass expected (28 rows averaged about $0.83). That gives about $190 for the whole baseline, inside the $66–330 range approved.
- P0-5's live run started between passes, with its write-up to follow (evals/switch-tests.md).
- P0-4c is built: `api_error` stops the pass like `limit`; "Request timed out" stays `run_error` (lead). Lead rerun: 485 pass, tsc clean, and removing the branch gives 1 fail. In review (handoffs/P0-4c-review.md).
- P0-5 live run: partial, $1.37 of the $10 cap.
  - Attempt 1 (17:26 UTC, $0): stopped by the start guard, because Glob and Grep were listed. The builder added them to the deny list (2 lines, unreviewed; now in the P0-4c review) and ran again.
  - Attempt 2 (17:28 UTC): A1 ran on Opus. A2 was refused: Opus 5.5's safeguards flagged the (c) question as a request for its internal reasoning. The harness stopped, as designed, and nothing was retried or rephrased.
  - (a), Opus only: A1's prompt was 164K tokens (about 2.1 characters per token), all written to the one-hour cache, $1.31. That makes an uncached Opus re-read $8 per million tokens, twice plan/08's floor.
  - (b) was not measured. A2, the same-model control, read the conversation from cache at $0.068.
  - (c) was not measured. A1's thinking stream had no summary text, and the question is flagged.
  - `/usage` works headless as a `-p` prompt, at $0. It read 51% (five-hour) and 16% (week) both before and after A1.
  - The write-up is evals/switch-tests.md, 134 lines. The Jarvis worktree is removed.
  - The builder's 1 failing test came from the lead's own check, which swapped in a broken replay.ts for a moment. The suite is 485 pass afterwards.
  - Lead's recommendation: drop (c), with no redesign around the flag, and rerun (a) on Sonnet and Haiku plus (b) with neutral turns. About $3.60–4.80, so about $6.20 at most in total, under the $10 cap. The developer's call.
- Developer: "Drop it, rerun rest".
  - (c) is dropped entirely, with no redesign, and the turns become neutral one-word replies.
  - The logbook is sized to about 100K tokens.
  - The rerun goes between baseline passes, inside the $10 cap.
  - Handoff: handoffs/P0-5-rerun.md.
- P0-4c review: pass, with three lows. The eval agent is applying all three before the pass 1 rerun, because replay.ts is frozen once a pass starts:
  1. the usage-limit stop gets a test;
  2. the stop is checked again just before claude starts (matters only with `-j` above 1);
  3. a connection error on stderr alone also stops the pass.
  - Also confirmed: all 37 pass 1 errors match the new regex, and the Glob/Grep deny only tightens isolation.
- The three P0-4c fixes are in. Lead check: 485 pass, tsc clean, and removing the stderr fix gives 1 fail. Committed as `bacf050`.
- Baseline pass 1 restarted at 17:45 UTC: `--runs 1 -j 1 --max-cost-usd 110 --out evals/runs/baseline-v2-p1`, harness `bacf050`, same versions as before.
  - Notes are in evals/runs/baseline-v2-notes.txt and snapshot 0 in baseline-v2-snap-0.txt.
  - The API certificate check was OK before the start. baseline-p1 is kept as it is.
- The P0-5 rerun build is done:
  - switch-tests.ts +29 −90, test +26 −64;
  - 16 pass, and each of 27 removed guards fails a test;
  - the estimate is $2.59 ($4.41 worst case), with a cap of $8.63 left of the $10.
  - The builder also fixed a test hazard. The refusal tests called `main()` without `--claude`, so a broken cap or repo guard could have started the real claude from `bun test`. They now pass a claude that can't run.
  - In review: handoffs/P0-5-rerun-review.md.
- P0-5 rerun review: pass, with one Low finding.
  - The checks:
    - (c) is gone, and a test rejects reasoning words in any prompt;
    - 33 single-line mutations of the guards, with claude off PATH: all caught but G12 (env), which the driver re-applies anyway;
    - the three earlier-blocked mutations are caught;
    - a tripwire claude stayed silent, so no test can reach the real claude;
    - the estimate checked by hand ($2.59, $4.41 worst case);
    - privacy clean.
  - The Low finding: a resumed turn that reports doubled cache reads (seen on the refused A2: 327K against A1's 164K, with cost matching one read) would pass every guard.
  - Lead's decision: no new stop, because it could halt a correct run. The write-up compares each resumed turn's prompt tokens with the previous turn's and flags any above 1.5×. The uncached figure (prompt minus cache read) isn't affected when only cache reads double.
  - P0-5 is ready for its live rerun after pass 1, with a cap of $8.63.
- Baseline pass 1 rerun (evals/runs/baseline-v2-p1) ended at about 20:09 UTC, after starting at 17:45.
  - All 65 rows ok; no `run_error`, `api_error` or `limit`.
  - 50 of 65 passed their check (0.769), and 26 ended on a question.
  - None ran on a model other than claude-opus-5-5, and no check was flaky.
  - Cost $49.02, or $0.980 per completed task. The most expensive row cost $4.06.
  - Wall time 143.6 minutes in total, with a median of 58 s per row.
  - Snapshot 1 (baseline-v2-snap-1.txt) matches snapshot 0, and no worktrees were left.
  - Passes 2 and 3 are each capped at 1.5 × $49.02 = $73.52.
  - P0-5's live rerun goes first, in the gap.
- P0-5 live rerun, 20:10–20:17 UTC: no stop fired. It cost $2.63, so both runs together cost $4.00 of the $10 cap.
  - The lead rechecked the per-turn figures and the total against the run's rows.
  - The Jarvis worktree is removed, and the 16 switch tests pass.
  - (a): an uncached re-read is written to the one-hour cache, so it costs twice the input price. That is $8.00 per million tokens on Opus, $4.00 on Sonnet and $1.00 on Haiku. On a 117K prompt that is $0.93, $0.47 and $0.12.
  - (b): the return to Opus 360 s after A2, with a Sonnet turn between, was warm. It read 99.8% from cache for $0.026. Staying on Opus cost about 1/30 of a switch.
  - The 1.5× check flagged nothing: resumed turns ran 1.0005 to 1.0012 of the previous prompt.
  - `/usage`: the 5-hour window went from 35% to 36%, and the week stayed at 22%.
  - Open item: Claude Code prices Haiku 5.5 input at $0.50 per million, five times plan/08's "from $0.10". plan/08 and the estimate's Haiku price need updating before the Phase 3 router uses them.
  - The write-up is evals/switch-tests.md, 146 lines.
- P0-5 is committed, with the helper's message: the full suite has 485 passing tests, tsc is clean, and a scan found no local paths or secrets.
- Baseline pass 2 starts right after that commit:
  - `--runs 1 -j 1 --max-cost-usd 73.52 --out evals/runs/baseline-v2-p2`, on the same harness (`bacf050`);
  - its start time and versions go in evals/runs/baseline-v2-notes.txt, and its snapshots in baseline-v2-p2-snap-0.txt and -snap-1.txt;
  - these notes stay untouched until it ends.

Developer's first held-out answers (9 December 2026): 7 blind random rows, kept word for word in the git-ignored evals/set/heldout-answers.md. Of those, "b098d8cb2" is read as 6b098d8cb2, the only match. Next: settle the open points with the developer, collect the remaining corrections, the dev-set rerun (about $0.05), then part B. built (gate.ts, classifier/ with rules.json; 109 tests). Review: needs changes (15 findings across P1-1 and P1-2); modifier and missing-fact names pinned in engine/types.ts. Round 2 fixed (129 tests). Re-review: needs changes (round 2 failed: 13 of 15 round-1 findings fixed, 2 answered; new N3 yes-reply after Claude's question gets classified, N4 done-check clause loses its action words; finding 14's bare `/` still open). Two failed rounds: the developer chose round 3 (5 December 2026). Round 3 (handoffs/P1-1-round3.md) fixed: 137 tests; yes-replies after Claude's question stay replies, done-check words (not clauses) are dropped, a bare `/` is a control message. Round-3 re-review (handoffs/P1-1-2-round3-review.md): pass. Committed. Follow-up for P1-5 (handoffs/P1-1-haiku-type.md): a Haiku-picked task type rebuilds the result with decided_by haiku; review passed; committed (`962d7f2`). A single trigger word no longer decides (confidence capped at 0.65), so all 12 real prompts now go to the Haiku fallback; tune the rules on a separate sample only if P1-7 shows a latency problem. Started before the Phase 0 gate at the developer's word ("do everything as planned parallely"); no live runs. On the 12 real prompts the rules decide 4 (2 wrong), 8 go to the Haiku fallback | | |
| P1-2 Frameworks and rewriter | framework (Opus) | Phase 0 gate | built (8 templates, rewriter.ts; 32 tests). Review: needs changes; round 2 (handoffs/P1-2-round2.md) fixed: 64 tests, incl. a 25-row end-to-end table (real gate and classifier into the rewriter); whole-project tsc clean. Scout summary and pointers are screened on their own (checkOptions plus order verbs) instead of being left out of known. Lead: clear questions going light or as typed is intended (ADR-0008, P1-7 decides). Re-review: needs changes (round 2 failed: new N1 the pointer screen rejects ordinary paths such as deploy.sh and drops the brief and the answer; N2 mid-sentence orders pass the screen). Developer chose round 3, and for N2 "accept, fix the comment" (5 December 2026). Round 3 (handoffs/P1-2-round3.md) fixed: 67 tests; a failing pointer or scout summary is dropped on its own (listed in the brief's `dropped`), the brief and answers still go out; verbs inside file names no longer count. Lead: pointers skip the one-way and link checks (repo facts per plan/07), keep order, shell and injection. Round-3 re-review: needs changes (R3-1: with `:` no longer a boundary, an order right after a colon reaches the brief from a pointer or the scout summary, partly reopening round-1 finding 2). Third failed round: the developer chose "pointers = paths only" (5 December 2026). Round 4 (handoffs/P1-2-round4.md) fixed: 69 tests; a pointer must be a bare path (optionally :line), anything else is dropped as "not a path"; the scout summary treats ": " as a sentence break again. Round-4 re-review: pass (handoffs/P1-2-round4-review.md). Committed. Follow-up (handoffs/P1-2-followup.md) done and committed: pointers starting with / or ~ or holding a .. segment are dropped as "outside the repo"; at most five pointers of at most 200 characters (70 tests, full suite 317). Non-ASCII paths stay dropped (fails safe). Residual risk for the context manager: an order written as one path-shaped token passes the shape check; the pointer index must emit only paths that exist in git. Follow-up 2 (handoffs/P1-2-brief-cap.md, sent): the 4,000-character brief cap (plan/05, checklist 5.6) was enforced nowhere; drop the scout summary, then pointers from the last, each listed in `dropped`; if the developer's own words still exceed it, send them as typed with the answers. Built: MAX_BRIEF_CHARS 4000, drops listed with why `size: brief over 4,000 characters`, the `send` fallback carries the prompt and `<slot>: <answer>` lines (no `dropped` on `send`); 73 rewriter tests, 355 in all, tsc clean (lead reran). Review: pass (handoffs/P1-2-brief-cap-review.md; 120,000 fuzzed inputs, no brief over the cap, briefs under it byte for byte unchanged, every answer kept). Committed (`b15d92e`). Follow-up 3 (handoffs/P1-2-followup2.md, sent): a RISEN or Spec full rewrite can come back as a role-only brief after the drops (fall back to send instead); the guard's fallback drops the developer's answers while the size fallback keeps them (lead: keep them in both, one helper). Built: one `fallback()` for both, a role-only brief falls back to send; 75 rewriter tests, 367 in all, tsc clean (lead reran; the agent's single-file `git stash` left the shared tree intact). Review: pass (handoffs/P1-2-followup2-review.md; 40,000 fuzzed inputs changed only the two intended cases). Committed (`4d61321`). Lead: an answer that trips the guard (e.g. one holding `[REDACTED`) still goes out as typed, since it is the developer's own text and the pipeline's secret check still covers the sent text; a multi-line answer's later lines carry no slot prefix (low, accepted). Lead to do after the P1-5 re-review: the pipeline maps every rewriter `send` to "already clear"; map the size fallback to its own reason. Started before the Phase 0 gate at the developer's word; no live runs | | |
| P1-3 Headless driver | driver (Opus) | Phase 0 gate | built (drivers/headless.ts, fake claude, 14 contract tests, installs Wingman's agents and skill without overwriting; smoke.ts not run). Review round 1: needs changes (7 findings: installer follows symlinked folders, Claude's child processes survive a timeout, smoke guard accepts a symlink to ~/jarvis, a malformed request throws, a result before a timeout is lost, two weak tests, a doc gap). Round 2 (handoffs/P1-3-round2.md) fixed: 19 tests; installer refuses any symlink on its path; runs get their own process group and are stopped as a group, also when wingman exits or gets a signal; smoke guard needs a linked worktree; malformed requests return a refusal; a result before a timeout is kept. Round-2 re-review (handoffs/P1-3-4-rereview.md): needs changes. All 7 round-1 findings fixed; new N1 Ctrl-\\ (SIGQUIT) kills wingman and leaves the run going (one-word fix), N2 nohup does not protect wingman (doc), N3 a run that hangs after its result holds the turn until the timeout, N4 the group is not stopped after a normal exit. None touch the smoke test's path. Second failed round: the developer chose round 3 (handoffs/P1-3-round3.md) and to run the smoke test now. Smoke test run 5 December 2026 on the round-2 driver (2 runs, $0.21, log evals/runs/p1-3-smoke.txt, git-ignored): plan sign-in (apiKeySource none); same session on both turns; turn 2 on Haiku accepted --effort low; Wingman's 4 agents loaded; Explore and Plan off; first event at 0.41 to 0.45 s, walls 9.1 s and 4.6 s; the prompt-enhancer plugin skips headless runs. modelUsage is cumulative on --resume, like total_cost_usd. A fresh session starts with about 60k tokens of the developer's global setup (hooks, plugins, agent list): turn 1 wrote 48k to cache on Sonnet ($0.20), the switch to Haiku wrote 58k. Round 3 built: SIGQUIT handled (exit 131); nohup documented; after the result the driver waits at most 10 s for exit, then stops the group; after every turn it stops what is left in the group, and smoke.ts reports leftovers; model_usage doc says cumulative. Lead reran: 22 tests pass, no fake-claude left, tsc clean, smoke.ts still refuses /tmp/not-a-worktree. Round-3 re-review (handoffs/P1-3-round3-review.md): pass; 320 tests across the suite. New low N5: a crash with no result is reported as a timeout when a child holds stdout open (nothing left running); sent as a follow-up (handoffs/P1-3-followup.md): built, 24 driver tests, also reports an exit that beat the timeout; review passed; committed (`377e447`). Residual risks: SIGTERM after the 10 s grace may land during SessionEnd hooks or the session save (smoke turns took 9.0 s and 4.6 s in all); a process Claude starts with setsid escapes the group stop; the leftover `ps` call has no time limit (only with onLeftovers). Consequence of the after-turn stop: a dev server Claude starts is stopped when its turn ends. Committed. Lead: stream-json stays, plan/09 updated. Lead: a refused request stays kind "process"; duration_ms is wall time; no install guard in the product, the live-test scripts check the worktree. Live smoke test (2 runs): developer's go given 5 December 2026, runs once the review passes | | |
| P1-4 Router, Phase 1 part (one fixed tier per task type) | router (Opus) | one of P1-1 to P1-3 | built (engine/router/, 62 tests; routing part of config/enhancer.toml), Review round 1: needs changes (8 findings, incl. a delegate turn has no main-session model, a delegated model the agent file does not enforce, policy inlined at build time). Round 2 drafted (handoffs/P1-4-round2.md) with lead decisions: floor follows risk high; Decision carries the session's model and effort; delegate only when the agent file pins the same model; R8 effort step stays (plan/08 "reach for effort first"); policy read at run time. Round 2 fixed: 72 tests; Decision carries session_model and session_effort; delegation only when the agent file pins the same model; route() takes the config read at run time. Lead: migration, security types and the security domain stay in the floor. Round-2 re-review: pass (low notes N5, N6 go to P1-5). Committed. Lead: risk floor follows risk high, not the DevOps type, so plan/06 and plan/08 agree. Follow-up (handoffs/P1-4-floor-followup.md, sent): the floor must also cover a second job (36 combinations left a security or migration second job below Opus), new E38; README's context_tokens source updated. Built: the floor is the higher of both jobs' floors, so the session goes to Opus (new_session or switch, never a delegate below the floor) and both jobs stay in one brief; E38 with a 228-case test; 78 router tests, 365 in all, tsc clean (lead reran). Review: pass (handoffs/P1-4-floor-review.md); committed (`647feb5`). Follow-up 2 (handoffs/P1-4-floor-followup2.md): R1, a question whose second type is security or migration now goes to Opus; lead accepted it (safe side, cost only), documented in E22 and E38 with a test; R2, a forced mid-task switch that cannot reach the floor names the gap (E20). 80 router tests, 370 in all (lead reran). Review: needs changes (R3: a switch away from a model no longer allowed still does not name the floor gap; two rows called E38). Round 2 built: the reason names both facts when the session's model is no longer allowed and Opus is out of reach; the second E38 is now E39; 81 router tests, 371 in all (lead reran). Re-review: pass (414,000 inputs: no routing decision changed, only reason text). Committed with follow-up 2 | | |
| P1-5 engine/pipeline.ts with the Haiku fallback | lead (Opus) | P1-1, P1-2, P1-4 | built (engine/pipeline.ts, 19 tests): loadConfig from Wingman's own folder; askHaiku (judge.py's isolated call, prompt on stdin, childEnv, hard 2 s timeout, picks only the type; classify() rebuilds the rest, decided_by haiku); prepare() never throws, sends as typed on the session's model on --raw, a control message, a secret or an engine error (4.8); an Ask reuses its classification with the answers; delegate and side-job lines; send() installs Wingman's files first and stops on a conflict, starts fresh on new_session, keeps totals, per-turn usage per model and context_tokens; writeLog to ~/.wingman/log, one file per day, 30 days, no text with --no-text or a secret. Classifier follow-up (handoffs/P1-1-haiku-type.md): SessionContext task_type and second_type. Lead reran: 347 pass, tsc clean. Lead measured: the rules return needs_model for 52 of the 65 eval prompts, so the Haiku call runs on most prompts. Developer chose to time it: 5 live calls on made-up prompts took 2.4 to 3.3 s each (median 2.5 s), all valid picks, 2 of 5 differing from the rules; then chose to keep it on with a 4 s limit (plan/05 budget and checklist 5.5 updated; plan.md change log). In review (handoffs/P1-5-review.md). Review: needs changes (F1 send() throws on a missing or read-only target; F2 the delegate line hands the second job to the subagent too; F3 --no-text still logs backticked spans in mentions; low: F4 context_tokens from whole-run modelUsage, F5 the Haiku timeout kills only the direct child, F6 no budget cap on the Haiku call); the classifier and driver follow-ups passed and are committed (`962d7f2`, `377e447`). Round 2 built by the lead (handoffs/P1-5-round2.md): install errors return kind install_error; the delegate line names the main job's part and says to do the second part yourself when there is no side route; --no-text empties mentions' files and symbols; context_tokens from the last main-session assistant event's usage, modelUsage as the fallback upper bound (event shape unverified live); the Haiku call runs in its own process group, killed as a group, with --max-budget-usd 0.05. 24 pipeline tests, 352 in all, tsc clean, nothing left running. Round-2 re-review: pass (F1 to F6 fixed; 8,000-prepare probe of the appended lines found no mismatch). Committed (`c33b7b0`). New from that review: N1 (medium, router) a security or migration second job can run below Opus, sent to the router (handoffs/P1-4-floor-followup.md); N2 a running Haiku call outlives wingman's exit, N3 a zero-usage event zeroed context_tokens: both fixed by the lead with a "brief too long" reason for the rewriter's size fallback (26 tests, 359 in all); review passed; committed (`a3d6250`). Then the lead mapped a guard `send` to "rewrite refused" (was "already clear"; reviewer's P2) and decided the 4,000 cap covers the rewriter's text, the routing lines adding at most ~150 characters (reviewer's P1); 27 pipeline tests; review passed; committed (`4ec2ce7`). Lead: "nothing to add" keeps the "already clear" label. Known limit: a /compact turn with no assistant event falls back to modelUsage (too high, safe side); P1-6 must stop a running Haiku call on a bare Ctrl-C before the first turn | | bun run test 352 pass; tsc clean |
| P1-6 Interface (bin/wingman.ts, engine/ui) | lead (Opus; no new agent can be spawned in this session) | P1-3, P1-5 | built: bin/wingman.ts commands (interactive loop in review or automatic mode, --raw, --no-text, new, run with JSON out, eval, doctor stub, --cwd, --permission-mode, --max-budget-usd); engine/ui/screen.ts (review screen, automatic line, pass-through lines, switch and delegate lines, numbered split jobs, ask screen, turn line), session.ts (the loop: ask before rewriting, switch confirmation with keepModel, review keys Enter/e/o/a/m, denial rerun with the tool allowed, install conflict stops, Ctrl-C cancels a turn or leaves, decision log per turn), terminal.ts (raw-mode keys, piped input, private temp file for edits); pipeline mergeJobs and keepModel. 15 ui tests, 393 in all, tsc clean. Not built: shadow mode (left to P1-7), session state across invocations. Review: needs changes (a failed log write or a missing editor crashed the session; an option before the command was not parsed; a switch without a brief was not shown; Infinity accepted as a budget; Ctrl-C at the denial offer exited 1; tools allowed with r outlived /new; no way to name a model). Round 2 built by the lead (handoffs/P1-6-round2.md): all fixed; /new resets allowed tools; `/set model <tier>` sets the router's requested model (a yes to Fable holds for the task); SIGTERM and SIGHUP leave through the exit hooks; a switch the risk floor forces cannot be declined into a lower model (n sends nothing). 26 ui and bin tests, 404 in all, tsc clean. Round-2 re-review: needs changes (findings 1 to 8 and SIGTERM/SIGHUP fixed; A: the floor check misses the router's two R6 wordings, so n can keep risky work below Opus when the config leaves out Opus; B: a requested model, including a Fable yes, outlives its task). Two rounds failed; the developer decided (5 December 2026): A, n sends nothing on any floor-forced switch; B, a named model ends at the next task; round 3 a fixes-only review. Round 3 built by the lead (handoffs/P1-6-round3.md): keepModel asks the router what naming the current model would do (R4) instead of reading the reason text, which also covers a declined requested Fable on risky work; the loop drops a named model when a later prompt starts a new task and routes it again with the same classification. 28 ui and bin tests, 405 in all, tsc clean. Round-3 re-review: pass (A: over 9,192 asked decisions, n never keeps risky work below Opus or a model outside allowed_models, and every non-risky decline keeps the current model; B: a new task drops the named model with no second Haiku call). Committed (`5bdf885`). Live check (developer approved, "test all the modes"; 5 December 2026; worktree ~/jarvis-worktrees/wingman-p16-live; transcripts in git-ignored evals/runs/p16-live/; 12 turns, $2.76 plus a few cents of Haiku classifier calls): passed: review mode (question, brief on Sonnet, Enter), the denial offer (r reruns on the same session), the split screen ("1. quick edit: Sonnet, 2. housekeeping: Haiku (after 1)") and the pinned helper on Haiku, the * bypass and --raw (as typed on Opus), automatic mode with /set model haiku mid-task (switch line shown, same session id on --resume), new with --no-text (no prompt text or file names in the log), run (JSON, exit 0), doctor (exit 2), eval (options passed to the replay harness, fake claude), --version; ~/jarvis unchanged. Found: L1 the helper's result never reaches the developer (it ran in the background and the headless turn ended first); L2 acceptEdits denies read-only Bash (ls, grep, git diff, pytest) in 4 of 7 sessions, and r allows only the exact compound command, so the next turn is denied again; L3 the goal question fires on most change prompts even when the file and fix are named; L4 run's JSON names a framework for a prompt sent as written; L5 log day files use the UTC date; L6 a fresh session writes 54k to 71k cache tokens on its first turn (Opus first turns cost about $0.53), P2-1's target. Not tested live: the e, o, a and m keys, Ctrl-C and SIGTERM, a Fable ask (unit tests cover them). L2 follow-up: root cause is the developer's CLAUDE.md, which has Claude prefix commands with rtk; Claude Code's built-in read-only set (ls, cat, grep, diff, read-only git) does not cover rtk's forms. Developer chose "Read-only rtk forms" (5 December 2026): bin/wingman.ts pre-approves Bash(rtk <c>) and Bash(rtk <c> *) for ls, read, grep, diff, git status/diff/log/show on every turn (plan/09's short allow-list); test runs still go through the denial offer. Review: needs changes (rtk git diff/log/show --output=<file> writes a file anywhere, with text Claude can choose). Lead chose deny rules: the driver agent added TurnRequest.disallowed_tools and --disallowedTools (handoffs/P1-3-disallowed.md); bin/wingman.ts denies Bash(rtk <c> --output*) and Bash(rtk <c> *--output*) for git diff, log and show on every turn. 409 tests, tsc clean. Re-review: pass for the code as built (every --output spelling whose text contains --output is denied, per the docs; deny rules reach every turn, the denial rerun, /new and run). Open until a live run: escaped spellings (--out""put=, --outp\ut=, $'...') still write and carry no literal --output, so they are caught only if Claude Code matches parsed words, not raw text; the recheck must also show a plain --output form denied, rtk ls and rtk git status running without a prompt (two lists read apart), and whether deny refusals appear in permission_denials (then r would offer a rule that cannot win). Known cost: a deny rule also refuses rare read-only forms containing --output (--output-indicator-*, a path or search text). Committed (`0e7a749` driver, `0c95826` wingman). Live recheck (developer approved, 5 December 2026; one bypass turn on Opus, $0.51; transcript evals/runs/p16-live/recheck.txt): rtk ls and rtk git status ran without a prompt (the two lists are read apart); the plain --output form and the --out""put= and --outp\ut= spellings were denied; the $'...' spelling was refused by Claude Code's own escape-code check; nothing was written. Deny refusals do appear in permission_denials, so wingman offers r for them, and the allow rule r adds cannot beat a deny rule (a wasted rerun; small follow-up). L1 follow-up: the helper's answer was not lost by Claude Code: the session transcript shows Claude launched the helper in the background, ended its turn, then took a second turn relaying the commit message after the task notification; the driver stops at the first result event and stops the run's group 10 s later. Lead's fix: CLAUDE_CODE_DISABLE_BACKGROUND_TASKS=1 on every run, so Claude waits for subagents (docs; verified-flags row 19); built by the driver agent (handoffs/P1-3-nobackground.md; spawn() sets it after childEnv(), test checks the child gets 1 over a parent's 0); 409 tests, tsc clean; review: needs changes (Monitor watches, /loop wakeups and MCP tasks can still start a second turn; the reader comment overstated). Lead chose the reviewer's option a with workflows: the driver also sets CLAUDE_CODE_DISABLE_CRON and CLAUDE_CODE_DISABLE_WORKFLOWS (both in the 2.1.332 binary), bin/wingman.ts denies Monitor on every turn; a long MCP call can still background (comment says so). Round 2 built (driver: the two variables and an accurate reader comment; lead: Monitor in DENIED_TOOLS); 409 tests, tsc clean; fixes-only re-review: pass (a bare Monitor in --disallowedTools removes the tool, per the docs; the driver passes it); its one note, the comment should say "an MCP task", not "a long MCP call", fixed by the driver agent. Committed (see git log). Committed (`48c18ac` driver, `5ae76d7` wingman). Live recheck (developer approved, 5 December 2026; one split turn through prepare() and send() with wingman's allow and deny lists, $0.29; events in evals/runs/p16-live/bg-events.jsonl): passed. The helper's commit message is in the turn's answer; the Agent call has no run_in_background and no Bash call does; 5 subagent events before the result, none after; exactly one result; nothing left in the run's group; 24 s. system/init: no Monitor, no CronCreate, no built-in workflow tool; the subagent tool and Wingman's builder, helper, reviewer and scout present; Explore and Plan absent; the Stop hooks ran (5); no task notification in the session transcript. Denied only bash -n (not read-only; the developer's choice); plain head, ls, grep and git status ran without a prompt. New for P2-1: system/init lists 808 tools, nearly all from the developer's MCP servers (claude-flow among them), which load in every wingman run; part of the 54k to 71k first-turn cache write (L6), and the one remaining source of a late second result (MCP tasks). Leftovers (developer: "Fix small leftovers", 5 December 2026): the lead built no r offer for deny-rule refusals (shown as blocked), run's JSON framework null unless a brief (L4), log files named by the local date (L5); review: pass (covers() cannot throw, builds its regex from the deny rule only, 0 to 7 ms on 20,000-character commands; local-day retention is off by at most the timezone offset). Its two low notes fixed by the lead: the covers() comment now names wrappers, leading VAR=value and compound commands as forms still offered; the review screen and the automatic line name no framework for a send without a brief (test added). To be rechecked with the classifier change. L3: on the 65 eval prompts (rules only) 23 ask before rewriting, 19 of them the goal question alone; cause: any prompt with other than one action clause has action missing. Developer chose "Ask only if unclear": two clear actions go straight to a brief; built by the gate-classifier agent (two action clauses no longer miss the action; clarity unchanged): the goal question now fires on 14 of 65 eval prompts, not 19 (23 still get some question: goal 14, acceptance 4, pointers 2, audience 2, symptom 1). Lead approved its follow-up: a file named like a verb (deploy.sh) no longer counts as an action clause. Three rewriter tests expected the old question; the framework agent updated them (handoffs/P1-2-two-actions-tests.md; the N1 test's other two verb-named pointers keep its end-to-end check). Verb-named file fix also covers the gate's "no, fix X instead" check. 418 tests, tsc clean, goal question 14 of 65. Review: rewriter tests pass; screen fixes pass; classifier needs changes (1a: VERB_END stops counting slash-joined verbs such as deploy/rollback; 1b: hyphenated verb-named files such as test-utils.ts still count; neither occurs in the 65 eval prompts). Lead: a slash stops the verb only when the next segment is not a verb; hyphenated files excluded too; round 2 built by the gate-classifier agent (handoffs/P1-1-two-actions-round2.md): VERB_END checks the segment after a slash against the verb list, excludes hyphenated file names, "rollback" added to the verbs; 421 tests, tsc clean, goal question still 14 of 65; fixes-only re-review: needs changes (second failed round on this piece; asked the developer). Developer chose (5 December 2026) "Third round": handoffs/P1-1-two-actions-round3.md sent to the gate-classifier agent (the reviewer's chain fix). Round 3 built: the reviewer's inner check in VERB_END, comment updated, chain, stay-out and speed tests; lead reran: 424 pass, tsc clean, goalcount unchanged (14 of 65), the three chain prompts count again; Fixes-only re-review: pass (every evidence prompt equals HEAD before round 1; four-link chains count; chains ending in a file stay out; linear to about 2.8 MB). Low items: A, a slash chain with a trailing slash (deploy/rollback/) still counts, same as HEAD, kept as a known limit; B, the speed test ran 778 ms against a 1 s limit because of classify()'s older quadratic time, sent back as a small leftover (handoffs/P1-1-two-actions-round3-test.md); C, over about 4 MB opensWithJob returns false, kept as a note. B fixed by the gate-classifier agent (classify() call cut to 500 links; the test runs in 95 ms). Lead reran: 424 pass, tsc clean, goalcount 14 of 65. Committed: classifier `fab21fb`, rewriter tests `1258730`, the leftovers and these notes in the commit after. 1b fixed; 1a fixed for two-verb pairs, but a chain of three listed verbs (add/remove/rename, build/test/deploy) still stops counting, against the lead's rule; lead confirmed it. No eval prompt has the pattern. Reviewer also noted, outside this change: classify() is quadratic on large crafted input (200 KB in 36 s), same as HEAD. Reviewer's note for the developer: the 5 prompts that lost the goal question each get another question instead (1 symptom, 1 pointers, 2 audience, 1 acceptance), because two clauses still lose the clarity point and a full rewrite asks its required slots; asks before the rewrite stay at 23 of 65; P1-7 measures it The live recheck must show: one result holding the helper's answer, helper messages before it, no run_in_background on Agent or Bash calls, the run exiting within EXIT_GRACE_MS; system/init without Monitor, CronCreate or a workflow tool, with Agent and Wingman's four agents, without Explore and Plan, hooks loaded; rtk ls still running without a prompt | | bun run test 393 pass; tsc clean |
| P1-7 Replay through Wingman vs baseline | eval (Opus) | P1-6 | not started | | |
| Phase 1 gate: inside latency and size budgets; rewritten beats plain on bug-fix and feature prompts | lead | P1-7 | not started | | |

## Phase 2, context manager

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P2-1 Context manager | context (Sonnet) | Phase 1 gate | not started | | |
| P2-2 Replay and compare | eval (Opus) | P2-1 | not started | | |
| Phase 2 gate: compacted sessions keep changed files and check commands; always-loaded context shrinks on Jarvis | lead | P2-2 | not started | | |

## Phase 3, cost-aware router

| Task | Agent (model) | Needs | Status | Commit | Test result |
| --- | --- | --- | --- | --- | --- |
| P3-1 Router, Phase 3 part | router (Opus) | Phase 2 gate | not started | | |
| P3-2 Replay and compare | eval (Opus) | P3-1 | not started | | |
| Phase 3 gate: cost per completed task falls, no drop in verified success; predicted switch costs match measured | lead | P3-2 | not started | | |

## Phase 4, tune and roll out

Not started by design: the lead reports and asks the developer what to tune first.

## Developer-directed work

- 5 Dec 2026, lead: the eval cases copied from other repos broke `bun run test` and `tsc`; `tsconfig.json` now excludes `evals/cases` and the test script runs `./evals/*.test.ts`. 154 tests pass.

| Work | Status | Commit | Test result |
| --- | --- | --- | --- |
| Rename `bin/wingman` to `bin/wingman.ts`, so `tsc` checks the entry point (developer: "rename them") | done; review passed | `f79cd24` | bun run test 2 pass; tsc lists bin/wingman.ts; build test fails if `--compile` or the entry is broken |
| Wingman's runtime agents (scout, builder, helper, reviewer) and `/interview` skill, built by the lead (developer: "build the agents yourself") | done; review passed on round 2 | `fae8f74` | YAML parses; `claude plugin validate --strict` passes |
| Commit `docs/sprint4/` and ADR-0009 (developer: "commit") | done | this commit (see `git log -- docs/sprint4`) | secret scan clean |
| `architecture.md` update | after Phase 1, as the developer said; the uncommitted date marker was undone | | |

## Open items from reviews

| From | Item | Goes to |
| --- | --- | --- |
| P0-1 review, finding 2 | Decided: renamed to `bin/wingman.ts` | done |
| P0-1 re-review, minor | Build test repeated the build command and needed `bun` on PATH | done: it now runs `scripts.build` with `process.execPath` |
| P1-3 smoke test | `modelUsage` is session-wide on `--resume`, so the decision log's per-turn cache tokens need the previous turn's figures subtracted per model. Each new session loads about 60k tokens of the developer's global Claude Code setup, so a new session or a model switch costs that re-read | Lead, P1-5 (log); Phase 3 router (switch cost) |
| P1-4 re-review, N5 and N6 | On a delegate turn, a side job that stays (`side: null`) runs in the main session on `session_model`, never in the subagent's brief. The pipeline must resolve `config/enhancer.toml` from Wingman's own location or a user config folder, not the target project's folder | Lead, P1-5 |
| P1-4 review, finding 12 (side note) | The agent files pin their models (helper haiku, builder and scout sonnet, reviewer opus). When Claude picks a subagent on its own, that model is used even if the policy's allowed_models leaves it out (checklist 8.7) | Lead, P1-5: decide whether the install step or the brief handles it |
| Runtime agents review, finding 8 | A codebase question may go to the built-in Explore agent (Opus on a subscription) instead of the scout (Sonnet). Either the brief names the scout, or the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` | Done: the driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` after the env filter (P1-3); the smoke test checks Explore and Plan are absent |
| Runtime agents review, finding 1 | The runtime reviewer is read-only by instruction only: Bash can still write files under `acceptEdits` | Accepted for now; a blocking hook is possible later |
| Codex outside review of `1b23fbb` (P1 by Codex; lead: low, test-only) | With `haiku: false`, an unsure prompt still goes to the rewriter with the rules' guess. Only tests set `haiku: false`; the wingman command never does. | Done. Developer (7 December 2026): "Doc line now". The option's doc in engine/pipeline.ts now says it is test-only and rewrites from the rules' guess; comment only, 436 tests pass |
