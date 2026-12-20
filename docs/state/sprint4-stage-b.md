# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

The step-by-step record, with every review round and the developer's words, is in docs/sprint4/progress.md.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders. Plugin tests unchanged: 419 pass.
- The entry point is `bin/wingman.ts` (owner's decision), so `tsc` checks it; `bun run build` compiles it to `dist/wingman`. `bin/build.test.ts` runs the real build script and fails if `--compile` or the entry is broken.
- Wingman's runtime agents in `claude/agents/` (scout and builder on Sonnet, helper on Haiku, reviewer on Opus) and the `/interview` skill in `claude/skills/interview/`, built by the lead at the owner's request. The interview asks in reply text, at most three questions a turn, so it works in headless runs.
- The sprint 4 plan, build prompts and records (`docs/sprint4/`) and ADR-0009 are committed.
- P0-3: the plan fixed where the docs disagree (Stop hook synchronous, Explore off, cost per turn from the cumulative total, runs drop `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, prompts with secrets never logged), and the shared types in `engine/types.ts` (`7be7c16`).
- P0-2 docs checker: flags, hooks and file formats checked against the official docs for Claude Code 2.1.332, in `docs/sprint4/verified-flags.md`.
- P1-1 gate and rule-based classifier (`1b48857`; Haiku-type follow-up `962d7f2`), P1-4 router (`1b72e05`), P1-2 frameworks and rewriter (`996dd5c`, follow-up `a8df14b`: pointers are bare repo paths, at most five). Each passed review after 2 to 4 rounds.
- P1-3 headless driver (`e811899`, follow-up `377e447`: an exit that beats the timeout is reported as an exit). Live smoke test on 5 December (2 runs, $0.21): plan sign-in, resume, Haiku at effort low, agents loaded, Explore and Plan off; modelUsage is cumulative on resume.
- P1-5 pipeline (lead): one prompt through gate, classify, rewrite and route (`c33b7b0`). Follow-ups: a Haiku call stops when wingman exits, and "brief too long" is a reason (`a3d6250`); a guard refusal is reported as "rewrite refused" (`4ec2ce7`).
- P1-4 follow-ups: a security or migration second job lifts the session to Opus (`647feb5`, E38); reasons name the missing tier when Opus is out of reach (`6ba85b8`, E39).
- P1-2 follow-ups: a brief never exceeds 4,000 characters (`b15d92e`); no role-only brief, and the guard's fallback keeps the developer's answers (`4d61321`).
- P1-6 interface (lead): the wingman command and its screen (`5bdf885`). Live check done ($2.76, every mode works). Follow-ups:
  - runs turn off background tasks, cron and workflows (`48c18ac`), and wingman denies Monitor (`5ae76d7`);
  - deny rules reach claude (`0e7a749`), and Wingman's own denials show as blocked, with no r offer (`4f1afec`);
  - read-only rtk commands are pre-approved, with `--output` denied on rtk git diff, log and show (`0c95826`);
  - no framework is shown for a send that wasn't rewritten, and log files use the local day;
  - two clear actions count as two jobs and skip the goal question, on 14 of 65 eval prompts instead of 19 (`fab21fb`, rewriter tests `1258730`).
- P0-4 part 1: a dev set of 65 prompts from 8 repos, with proven checks (git-ignored).
  - The replay harness runs isolated (`bad8ac5`, `7ce6a3b`, `55186d7`): project settings only, no MCP, no saved transcripts, network, install and outward-facing tools denied. The Task tool stays allowed (developer, 7 December: "Keep Task").
  - Smoke run passed on 5 December ($0.17).
  - Pre-baseline fixes and the Phase 1 rules, every number PROPOSED, in evals/CONTRACT.md (`4cbc912`).
- Classifier v2 (ADR-0010, approved 7 December, `c21c288`): rule facts plus one strict-schema Haiku call; a prompt goes as typed unless the policy says otherwise.
  - Fail open: when the rules are unsure and Haiku gives no answer, the prompt goes as typed on the named or current model, under the router's risk floor (`1b23fbb`). The `haiku: false` behaviour is documented in prepare() (`bb17aef`).
  - The developer confirmed all 65 dev labels (`47b4445`, `cac9430`).
  - The classifier eval measured v1 with Haiku: workflow right on 42 of 65 (`3a38701`, tagged `classifier-v1`, local only).
  - v2 is built (`dbc6940`). A long prompt is checked, never rewritten ("Check, never rewrite"). A failed classifier call never starts a new task ("Yes, stay in task").
  - The v2 eval (`df5cdb8`): workflow right on 53 of 65 (v1: 42), risk floor on 6 of 10 with no false positives, and 0 of 189 calls timed out at the new 6 s Haiku limit. About $0.10.
  - Step 6 part A (`d045c09`): 142 held-out rows, git-ignored (random 50, ask 30, high-risk 22, control 40), 28 of them blind. `--heldout` refuses until every row is confirmed.
  - A 21st task type, `progress`, for where the work stands (ADR-0011). It sits under question with `codebase_question`'s rules row and is never delegated to a subagent (ADR-0012) (`fd8f31f`).
- Tag and push, 20 December 2026 (developer's yes, "Scrub history, push"):
  - The annotated tag `sprint4-p1-7-rewrite-tested` marks the state after rewritten pass 1 and its first analysis (`fff04fc`).
  - Before the first push, the branch's history from origin/main up was rewritten to take local paths (the username) out of 22 files under docs/sprint4/: 23 lines, nothing else changed.
  - Then the branch and the tag were pushed to origin, with no force-push and not main. A scan found no secrets, no .env file and no prompt or answer text in the pushed files.
  - 58 of the 64 commits got new hashes, so hashes written in these docs before 20 December are from the old history. The old-to-new list is in `.git/scrub-commit-map-2026-12-20.txt` (local only).
  - The local `classifier-v1` tag moved to its rewritten commit (`2eecdcd`) and is not pushed.

## Done (14 December 2026)
- P0-4 baseline: pass 1 50/65, $49.02; pass 2 50/65, $50.91. Success spread 0.000, cost-per-completed spread about 4%. Pass 3 is skipped (developer), and the Phase 0 gate is now two agreeing passes. `--summarize` over passes 1 and 2 (15 December): success 0.769 both passes, cost per completed task $0.980 and $1.018 (spread 3.8%); the Phase 0 gate passes. Output in evals/runs/baseline-v2/.
- P0-5 switch tests committed (`c9b7a52`); (c) dropped.
- Sprint process changed (developer): one review round, with only serious findings fixed and minor ones in docs/sprint4/known-issues.md; questions asked in one batch; progress.md is one row per task, and the old one is in docs/sprint4/archive/.

## In progress
- P1-7 (16 December 2026):
  - Step 1 is done: the `npm_*` leak is fixed (`f6a2e66`). childEnv() drops `npm_*`, so neither the run nor the check gets them.
  - The build is done and reviewed (handoffs/P1-7.md, P1-7-review.md):
    - 40 rows have a written answer, 25 have none, and 19 of the 21 bug_fix and feature rows have one;
    - the fake developer replies with that answer only, at most once at each point;
    - the reply turn is a second user message on the same process (`--input-format stream-json`), the same in both arms;
    - `--arm rewritten` sends prepare()'s text with plain's model, effort and flags;
    - evals/compare.ts scores Part A, Δ and the outcome.
  - The review had 1 serious finding, fixed and confirmed: a reply turn with no result was judged by turn 1. Its 9 minor findings are in known-issues.md. 503 tests pass and tsc is clean.
  - Smoke run, 16 December 2026 (`7ac1417`; 2 rows once in each arm; evals/runs/p17-smoke-*, git-ignored):
    - all 4 rows `ok` and passing; plain $2.11, rewritten $2.03 (Wingman's classifier $0.001 of it); repo snapshots identical apart from their timestamp line; no worktree left;
    - the reply on stdin works live, `num_turns` is per turn (the code's sum is right), and `total_cost_usd` is a running total (the code's last-result cost is right);
    - rewritten: the bug_fix row was sent as a brief (820 characters) and did the work without asking; the planning row went as typed, asked, and got the reply;
    - plain orient-c2bda2d52c had a third result from a background task after the reply turn (known-issues, P1-7 finding 10); the check and the cost are unaffected.
  - Plain pass 1, 16 December 2026 (`4518372`, cap $150; evals/runs/p17-plain-p1, git-ignored):
    - 48/65 pass (baseline 50/65 in both passes), 0 not finished; $57.36 and 2 h 40 min; 22 rows ended on a question, 16 got the reply (6 asked again), the other 6 have no written answer;
    - the 16 replied rows cost 1.49× their baseline average ($21.70 against $14.53) and 12 pass (baseline 13 and 12); the other 49 cost 1.01× theirs;
    - repo snapshots identical apart from their timestamp line; no worktree left; every row on Claude Code 2.1.337 and claude-opus-5-5.
  - Plain pass 2, first try, 16 December 2026 (`8144739`, cap $90; evals/runs/p17-plain-p2, git-ignored, not used): the plan's usage limit stopped it after 19 of 65 rows ($24.60). 18 finished and 5 pass; the same 18 passed 8 in pass 1, so they are the harder rows, and the 7 flips go both ways. Only the 19th row was cut short (a 429, status `limit`); no finished row has an error result. Repo snapshots identical; no worktree left. Pass 2 is rerun in full (developer, 17 December).
  - Plain pass 2, 17 December 2026 (`bcd625c`, cap $90; evals/runs/p17-plain-p2b, git-ignored):
    - 49/65 pass, 0 not finished; $58.89 and 2 h 47 min; 23 rows ended on a question, 13 got the reply (6 asked again);
    - repo snapshots identical apart from their timestamp line; no worktree left; every row on Claude Code 2.1.337 and claude-opus-5-5;
    - `--summarize` combines it with pass 1 (success 0.738 and 0.754, cost per completed task $1.195 and $1.202);
    - the plain arm's own noise over the two passes (`compare.ts --noise`): ±0.176 over the 21 bug_fix and feature rows (6 of 21 flipped), ±0.066 over all 65 (9 flipped), close to the baseline's bound.
  - Rewritten pass 1, first try, 17 December 2026 (`c231e09`, cap $90; evals/runs/p17-rewritten-p1, git-ignored, not used): it stopped at 10:22, after 1 h 15 min, when the Claude Code session that started it ended, which also ends its background commands. The harness marked the other 53 rows `interrupted`.
    - 12 rows finished, all bug_fix: 3 pass (the same 12 passed 4 in each plain pass); fullstack-474fdee518 hit the 20-minute turn timeout. Spent $16.38 plus that row's unknown cost (at most its $5 budget).
    - 7 of the 12 went as a brief, 2 as typed, 3 passed through (2 pastes, 1 unsure). decisions.jsonl's text fields are null.
    - The after-snapshot, taken by hand at 10:23, is identical apart from its timestamp line; no worktree left.
  - Rewritten pass 1, 17 December 2026 (`7bb6cf4`, cap $90; evals/runs/p17-rewritten-p1b, git-ignored), the rerun in full:
    - 42/65 pass (plain: 48 and 49), all 65 `ok`, 0 not finished; $63.94 (plain: $57.36 and $58.89) and 3 h 28 min; Wingman's own calls $0.035.
    - The 21 bug_fix and feature rows: 6 pass (plain: 10 in each pass), Δ ≈ −0.19 against the plain arm's ±0.176. Two rows are clean losses (plain passed both times, rewritten failed), both briefs: orient-c2bda2d52c and armor-f41433c165. No clean wins. One pass only, so no verdict yet.
    - Wingman sent 26 as a brief, 36 as typed, and passed 3 through (2 pastes, 1 unknown). The briefed gate rows: 6 of 17 pass (plain: 9 and 10). The rows sent as typed outside the gate, a plain repeat inside this pass: 30 of 34 (plain: 32 and 31), within noise.
    - 23 rows ended on a question, 16 got the reply (4 asked again). Wingman asked its own question once, on armor-f41433c165, which has no written answer, so it got no reply (as the contract says).
    - decisions.jsonl's text fields are null; no worktree left under the harness's worktree folders; no limit hit.
    - **The after-snapshot changed**, in one repo: PR-Review-Tool-master gained a worktree (`.claude/worktrees/agent-aa5a0c00f5169e9a8`, 36 changed files) and a branch (`worktree-agent-aa5a0c00f5169e9a8`). Row armor-7cfe348160 (refactor, fail) started a background subagent with `isolation: worktree` at 12:54, and Claude Code put that worktree inside the main checkout, on 4700b45 (from origin/main), not inside the run's own worktree and not on the case's commit. So that row's result says little; it is not a gate row. No other row in the P1-7 passes or the baseline did this. Left in place for the developer (see Questions).
    - The repo's other changes during the pass are not the eval's: two docs files in the main checkout edited at 11:35–11:36, the ADR-0028 commit (4700b45), commits on cost-fixes, and pushes and a fetch on origin between 13:22 and 13:48. No row's tool calls name the main checkout's files, no row ran `git push`, and the 4 rows that ran `git fetch` were denied. The checkout's HEAD is unchanged.
  - The smoke run's 3.3–3.9× for a replied row was its two rows only; pass 1 measured 1.49×. So a plain pass is about $55–65 and 2.5–3 hours, not the $84–112 estimated from the smoke run.
  - The lead's noise bound from the baseline's two passes: the half-width is at least ±0.173 over the 21 bug_fix and feature rows (6 of 21 flipped between passes) and ±0.076 over all 65. Both are under the ±0.20 line, so no extra prompts or runs are needed first. BEATS needs Δ ≥ +0.10 with the whole range above 0, so in practice Δ must be above about +0.17.
  - Free analysis of the finished passes, 17 December 2026 (no paid run):
    - Every brief kept the developer's words and added 218–720 characters (median 313, so the sent prompt is about 3× the typed one): a role line on all 26, a done-when line on 24, and hypotheses, workflow, plan, subagent, scout, guardrail or review lines on some.
    - The 17 briefed gate rows: 6 pass, $27.24, 92 min (plain: 9 and 10, $23.27 and $23.95, 67 and 72 min).
    - The developer's written answer: 19 of the 21 gate rows have one, but it reached Claude on only 6–7 of them in each pass, because it is sent only when Claude ends on a question. The same task across the three passes, answer delivered against not delivered: better with the answer on 4 tasks, worse on 0, the same on 7. Wingman's own question fired once in 65 prompts.
    - Plain cost by task type, per pass: feature $17.08 (9 rows, 67% pass), bug_fix $12.68 (12 rows, 33%), security $6.82, codebase_question $6.44 (20 rows, 92%). The types that pass 92–100% take about $17 of $58 (30%), all on Opus at xhigh.
    - It matches sprint 3 (docs/STATE.md): rewording without a question cost about −0.2 a run, twice, and asking for a value only the developer knows gained +0.72 to +0.90 a run.
    - A second rewritten pass cannot reach BEATS: Δ ≥ +0.10 over two passes needs 19 of 21 in pass 2, and plain passes 10.
  - Why the briefs lost, free analysis, 20 December 2026 (no paid run; read-only; nothing under evals/ changed; the three run folders p17-plain-p1, p17-plain-p2b, p17-rewritten-p1b):
    - **How the sent text was found.** The stream files do not hold the sent prompt: the harness does not echo the user message, and decisions.jsonl has no text. So each brief was rebuilt offline from the frozen code: the classifier's free rules on the typed prompt, every possible model reading, and the rewriter. The kept reading is the one whose tags and sent length match the log; all 26 briefs matched exactly one. Claude's thinking is not kept in the streams, so "acted on" below means visible actions only.
    - **The 17 briefed gate rows.** Pass is plain 1 / plain 2 / rewritten; turns and cost are in the same order.
      - Additions: R role (its domain), Dc done when the covering tests pass, Dn done when a new test and all tests pass, H hypotheses first, W fix the confirmed cause with a failing test, Sc scout first, Pl list files first, Ps numbered plan, S subagents, G guardrails, Rv reviewer subagent at the end.
      - Every addition listed was sent.

      | id | pass | chars added | additions | turns | cost $ |
      |---|---|---|---|---|---|
      | armor-5ef819df97 | P F F | 231 | R (tooling), Dc | 23 / 15 / 12 | 0.63 / 0.45 / 0.39 |
      | armor-60d25ae9ab | P P P | 557 | R (backend), H, W, Dn, Sc | 51 / 53 / 59 | 1.57 / 1.73 / 1.67 |
      | orient-1190632935 | F F F | 395 | R (docs), H, W | 9 / 13 / 11 | 0.25 / 0.28 / 0.26 |
      | orient-c2bda2d52c | P P F | 481 | R (docs), H, W, Dn | 38 / 44 / 57 | 1.27 / 0.87 / 1.33 |
      | orient-f52628bbc6 | F F F | 481 | R (docs), H, W, Dn | 60 / 42 / 51 | 1.55 / 1.00 / 1.64 |
      | orient-9a55f43c2d | F P F | 491 | R (tooling), H, W, Dn | 14 / 15 / 36 | 0.23 / 0.28 / 1.07 |
      | orient-8d4e9987e3 | F F F | 491 | R (tooling), H, W, Dn | 14 / 10 / 10 | 0.36 / 0.34 / 0.29 |
      | fullstack-474fdee518 | F P F | 481 | R (docs), H, W, Dn | 12 / 63 / 44 | 0.46 / 1.80 / 1.83 |
      | armor-a1b69215c7 | P P P | 562 | R (backend), G, Pl, Rv, S | 112 / 111 / 83 | 4.38 / 4.44 / 4.53 |
      | armor-f41433c165 | P P F | 218 | R (data), Dc | 82 / 46 / 78 | 2.89 / 1.23 / 2.42 |
      | portfolio-911b1a1d10 | P P P | 221 | R (backend), Dc | 68 / 88 / 93 | 2.47 / 3.02 / 3.82 |
      | portfolio-56c6f3c540 | P F F | 228 | R (infra), Dc | 19 / 10 / 11 | 0.48 / 0.38 / 0.43 |
      | orient-3d59e024bf | F F F | 231 | R (tooling), Dc | 24 / 20 / 17 | 0.76 / 0.94 / 0.46 |
      | orient-22b0e158a8 | F F F | 537 | R (docs), Dc, G, Pl, Rv | 37 / 47 / 49 | 0.80 / 1.26 / 2.29 |
      | orient-bba37715b0 | F P P | 481 | R (docs), H, W, Dn | 23 / 38 / 46 | 0.77 / 1.14 / 1.59 |
      | jobcrawler-09aa46996c | P P P | 221 | R (backend), Dc | 54 / 48 / 36 | 2.11 / 2.40 / 1.19 |
      | jobcrawler-852098357a | P P P | 416 | R (docs), Dc, Ps, S | 65 / 79 / 60 | 2.30 / 2.41 / 2.03 |
      | **all 17** | 9 / 10 / 6 | 218–562, median 481 | | 705 / 742 / 753 | 23.27 / 23.95 / 27.24 |

    - **What Claude acted on**, on the 17 rows:
      - The test lines: Claude wrote a test file on 12 rows (plain 4 and 5) and tried to run tests on 13 (plain 4 and 6). Test commands blocked by the eval's deny rules: 59 on the 26 briefed rows (plain 17 and 18). On the 39 unbriefed rows of the same pass, test behaviour did not change: test files on 3 rows (plain 2 and 3), tried tests on 4 (plain 2 and 5).
      - Hypotheses and plan: no visible sign. No to-do tool was used, and the word "hypothesis" appears once. On 5 of the 6 investigate rows that edited, Claude read more before its first edit; that fits hypotheses-first, but the reasoning itself is hidden.
      - Subagents, reviewer and scout: used on 2 of the 4 rows with those lines (armor-a1b69215c7, 3 subagents; orient-22b0e158a8, 1 reviewer). Not used on armor-60d25ae9ab (scout) or jobcrawler-852098357a (subagents).
    - **The two clean losses.**
      - orient-c2bda2d52c, an investigate brief: 57 turns against 38 and 44. It wrote a test file and tried tests 5 times (plain 0). Its change touched 6 of the 21 files in the case's reference fix (plain 10 and 11) and had 3 of the 5 things the check looks for (plain 5 and 5). So it made a narrower fix plus a detour into tests.
      - armor-f41433c165, the lightest brief (role and done-when, 218 characters): turns, tests and files look like plain pass 1, and it had more of what the check looks for than plain pass 2, which passed. Can't tell why it failed; possibly noise.
    - **The other four rows that did worse.** armor-5ef819df97, orient-9a55f43c2d, fullstack-474fdee518 and portfolio-56c6f3c540 are rows plain also splits on (one pass, one fail). Three of their rewritten failures look like plain's own failures on those rows: fewer of the reference fix's files, or no edit at all. fullstack-474fdee518 touched the same reference-fix files as its passing plain run, so for it, can't tell. orient-9a55f43c2d also cost about 4× (36 turns and $1.07, against 14–15 and $0.23–0.28), with 10 blocked tool calls against 2 and 3.
    - **Role and done-when against the hidden check.**
      - Role: the keyword rules gave 13 of the 17 a role that is not backend (docs 7, tooling 4, data 1, infra 1). Against the kinds of files in each reference fix, the role fits on 14 of 17 (a rough measure), and 5 of the 6 rows that did worse had a fitting role.
      - Done-when: 15 of the 17 got a done-when about tests, but the hidden check runs tests on only 4 of the 17. The other 13 check file content or output. All of the drop sits in the 12 rows where the done-when asks for tests and the check does not run them: rewritten 3 pass, plain 6 and 6. The 5 rows where the two match, or there is no done-when, pass 3, as plain would predict. This overlaps the investigate lines and the noisy rows, so it is not proven.
      - No run edited the file a check runs, so Claude's new tests broke no check.
    - **Cost and time, judged against the 39 unbriefed rows.**
      - The 26 briefed rows cost the same ($37.08, plain $34.35 and $37.47) and took the same turns (1,015, plain 1,020 and 1,435).
      - The pass's extra money came from unbriefed rows ($26.86, plain $23.01 and $21.41), so it was drift across the whole run.
      - Time on briefed rows rose 25–36% (131 min, plain 96 and 105), against 17% on the unbriefed rows.
      - On the 17 gate rows, cost rose 14–17%, but the 4 unbriefed gate rows rose more.
    - **Length.** No link to losing: the rows that did worse had 218–491 characters added, the rows that held had 221–562.
    - **The suspected causes:**
      - a. Added lines compete with the developer's words: partly confirmed. Claude clearly follows the test lines, and on orient-c2bda2d52c that came with a narrower fix. For the other losses, it can't be told apart from noise.
      - b. Three times longer and less direct: length is ruled out (no link between length and losing). "Less direct" can't tell, since every brief has the same wrapper.
      - c. Costly processes (scout, plan, subagents, reviewer): ruled out as the cause of the failures. Those lines were on 4 gate rows, and none got worse. Also ruled out as the cause of the extra cost, which was flat on briefed rows. Time rose somewhat.
      - d. Wrong role or done-when: the role is ruled out. The done-when is the main suspect, because it asks for tests on 12 rows whose check is not a test, and all of the drop is there. It is untested.
    - **How sure.**
      - Sure that briefs did not help: no row gained cleanly.
      - That the test-asking done-when, with the investigate lines that also ask for a new test, is the main cause: likely, not proven. This is one rewritten pass; plain disagrees with itself on 5 of these 17 rows; and the deficit is 2 clean losses plus about 1.5 rows below expectation on coin-flip rows.
      - Part of the harm may come from this eval's own setup: most repos here block test commands, so a demand to show test output cannot be met.
    - **What it means.**
      - No single fault is proven, and proving one needs a paid pass without the test lines.
      - Even then, the rest of the brief (role, hypotheses, plan) showed no visible gain.
      - The lead's view: keep rewriting off (all policies `pass`, ADR-0010), as question 4 proposes.
- Next in P1-7: rewritten pass 2 (`--arm rewritten --policy change=brief,diagnose=brief`), then `evals/compare.ts` over the four passes. Rewritten with routing comes after that comparison. Each pass needs the developer's yes. Everything else waits until P1-7 is done. After the 20 December analysis the lead recommends not running pass 2 (question 4).
- P1-7 part A: `rules_ms` and `sent_chars` are in the decision log (`21536af`).

## Paused
- Classifier frozen until P1-7 is done, except serious bugs. Classifier v2 step 6 part B (held-out labels and run) is paused.

## Questions for the developer
Open:
1. **The go for rewritten pass 2.** 65 rows, the same command as pass 1, cap $90, expected $64–70 and about 3.5 hours, in a new folder, started after the usage limit resets (this window has spent about $80–85 since 09:07). Claude Code is still 2.1.337, as in the other three passes. It is what lets compare.ts give a verdict; pass 1 leans worse (6 against 10 on the 21 gate rows). The alternatives: stop at one rewritten pass, or change the policy (for example change prompts as typed) before spending more. Blocks: the rest of P1-7.
2. **The stray worktree in PR-Review-Tool-master** (see In progress). Remove it (`git worktree remove --force` on `.claude/worktrees/agent-aa5a0c00f5169e9a8`, then delete the branch `worktree-agent-aa5a0c00f5169e9a8`; this drops the subagent's 36 uncommitted edits, which are eval output), or leave it for the developer. Blocks nothing.
3. **Fix the harness now or after P1-7.** Stopping rows from making worktrees in the main checkouts changes evals/replay.ts, so its harness_hash changes and `--summarize` and compare.ts would refuse to combine pass 2 with the three finished passes. The lead's recommendation: run pass 2 unchanged, check its snapshot, and have the eval agent fix it after P1-7 (1 row in about 360 so far). Blocks: pass 2.
4. **The new direction (proposed by the lead, 17 December).** Stop rewriting (every policy stays `pass`) and close P1-7 without rewritten pass 2, which the lead no longer recommends (question 1). Wingman then does three things: asks one question up front when something only the developer knows is missing; sends easy task types to a cheaper model and effort; and manages context as Phase 2 planned. Each idea is screened on the 21 gate rows first (about $30 a pass), reusing the two plain passes. The 20 December analysis (see In progress) supports this: briefs gained nothing on any row, and the part Claude acted on most, the test-asking done-when, is the main suspect for the losses. Blocks: everything after P1-7.

Answered by the developer on 17 December 2026: rewritten pass 1 is approved at a $90 cap, started at once. Its first try was cut off when the session ended (see In progress). The rerun in full is approved ("Yes, rerun it"); done the same day, $63.94.

Answered by the developer on 16 and 17 December 2026: plain pass 2 is approved at a $90 cap (1.5× pass 1, rounded up), and after the usage limit stopped it, it is rerun in full once the limit resets. Done on 17 December, $58.89.

Answered by the developer on 16 December 2026: the cap for plain pass 1 is $150, and pass 1 is approved. Done the same day, $57.36.

Answered by the developer on 16 December 2026 (P1-7 batch):
1. The rewritten arm's policy: `brief` on change and diagnose, `pass` on the rest. It is a replay option, `--policy change=brief,diagnose=brief`. The shipped config stays all `pass` until the replay earns the briefs back (ADR-0010).
2. The three answers ending in an "UNKNOWN: …" sentence are sent without that sentence.
3. The smoke run is approved: 2 rows (f96d5464fd, orient-c2bda2d52c) once in each arm, at $5 cap per arm. Each full pass still needs the developer's yes. Done the same day, $4.14 in all.

Settled 16 December 2026: the lead fixes the `npm_*` leak (docs/sprint4/known-issues.md) as the first step of P1-7, before the plain arm is rerun. Done in `f6a2e66`.

The six from 14 December were answered on 15 December 2026:
1. Who answers Wingman's questions in the replay: a fake developer with pre-written answers, the same in both arms. The developer writes one short answer per prompt, mostly for the 21 bug_fix and feature rows. So the plain arm is rerun with the answerer (evals/CONTRACT.md).
2. The Phase 1 gate numbers in evals/CONTRACT.md: approved as written.
3. P1-7 cost: approved. Each arm runs twice. Rewritten with routing is run and compared after the gate's two arms.
4. The diagnose workflow's default tier, Opus (config/enhancer.toml): approved.
5. `.agents/` and `.opencode/`: leave them.
6. evals/CONTRACT.md's Phase 0 gate: changed to two passes, and `--summarize` run (see Done).

## Known issues
- The driver stops everything left in a run's process group when the turn ends, so a dev server Claude starts in a turn does not outlive it. A process Claude starts with setsid escapes that stop.
- The developer's rtk PreToolUse hook approves most Bash commands in every `claude -p` run, Wingman's included, so an allow list does not limit what runs; only deny rules do (docs: a deny rule wins over a hook's allow). The eval adds a deny list; Wingman's own runs match the developer's interactive setup.
- The runtime reviewer is read-only by instruction only; under `acceptEdits` its Bash could still write files.
- `docs/architecture.md` does not describe Stage B yet: the owner chose to update it after Phase 1.
- Under a "brief" rewrite policy, RTF has no `progress` wording, so such a prompt goes as typed. The type-agnostic `scout_first` line can also point a whole-repo status question at the scout. Both are left to P1-7, which sets the policies; today every policy is "pass".
- With `haiku: false` (rules only, set only by tests), an unsure prompt is still rewritten from the rules' guess. The developer chose a doc line, not a change.
- evals/replay.ts keeps its own copy of `childEnv`; it could import the one in drivers/headless.ts.
- A replay row can escape its worktree: a subagent started with `isolation: worktree` gets its worktree inside the repo's main checkout (`.claude/worktrees/`), based on origin's main, not on the case's commit. Seen once, in rewritten pass 1 (armor-7cfe348160). The repo snapshot catches it after the pass.
