# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders. Plugin tests unchanged: 419 pass.
- The entry point is `bin/wingman.ts` (owner's decision), so `tsc` checks it; `bun run build` compiles it to `dist/wingman`. `bin/build.test.ts` runs the real build script and fails if `--compile` or the entry is broken.
- Wingman's runtime agents in `claude/agents/` (scout and builder on Sonnet, helper on Haiku, reviewer on Opus) and the `/interview` skill in `claude/skills/interview/`, built by the lead at the owner's request. The interview asks in reply text, at most three questions a turn, so it works in headless runs.
- The sprint 4 plan, build prompts and records (`docs/sprint4/`) and ADR-0009 are committed.
- P0-3: the plan fixed where the docs disagree (Stop hook synchronous, Explore off, cost per turn from the cumulative total, runs drop `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, prompts with secrets never logged), and the shared types in `engine/types.ts` (`7be7c16`).
- P0-2 docs checker: flags, hooks and file formats checked against the official docs for Claude Code 2.1.332, in `docs/sprint4/verified-flags.md`.
- P1-1 gate and rule-based classifier (`1b48857`; Haiku-type follow-up `962d7f2`), P1-4 router (`1b72e05`), P1-2 frameworks and rewriter (`996dd5c`, follow-up `a8df14b`: pointers are bare repo paths, at most five). Each passed review after 2 to 4 rounds.
- P1-3 headless driver (`e811899`, follow-up `377e447`: an exit that beats the timeout is reported as an exit). Live smoke test on 5 December (2 runs, $0.21): plan sign-in, resume, Haiku at effort low, agents loaded, Explore and Plan off; modelUsage is cumulative on resume.

## In progress
- P1-5 pipeline (lead): committed (`c33b7b0`, follow-up `a3d6250`: a Haiku call stopped when wingman exits, a zero-usage event ignored, a "brief too long" reason). A guard refusal is now reported as "rewrite refused" (`4ec2ce7`).
- P1-4 follow-up committed (`647feb5`): a security or migration second job lifts the session to Opus too (E38). Follow-up 2 committed: reasons name the gap when Opus is out of reach; a question with a security second type going to Opus is documented (E39).
- P1-2 brief cap committed (`b15d92e`): a brief never exceeds 4,000 characters. Follow-up committed (`4d61321`): no role-only brief; the guard's fallback keeps the developer's answers. The rules mark 52 of the 65 eval prompts unsure, so the Haiku call runs on most prompts; live calls took 2.4 to 3.3 s, and the developer chose to keep it with a 4 s limit (was 2 s).
- P0-4 part 1: set is 65 prompts from 8 repos with proven checks (git-ignored). Second review failed: the developer's own rtk hook approves most Bash commands in -p runs, the portfolio rows start a networked MCP server, plus 4 harness fixes. The developer chose a deny list for network and install commands (claude-flow's MCP tools included), no MCP for rows with a .mcp.json, and accepted portfolio's hook log line. Round 3's re-review failed (third failed round): two claude-flow deny rules need the space dropped; the user-scope claude-flow MCP server still starts; real runs save transcripts with prompt text under ~/.claude; worktree cleanup gaps; rtk lint and pytest side effects. The developer chose round 4 with no MCP in any eval run and no saved transcripts; round 4 failed its re-review (the developer's own settings still widen eval runs). The developer chose project settings only for eval runs; round 5 failed its re-review (auto memory, a project-enabled plugin and the home CLAUDE.md still reach runs). The developer chose round 6 with a fixes-only re-review, then the smoke run; round 6 passed its fixes-only review and the harness is committed (`bad8ac5`). The smoke run passed on 5 December ($0.17; plan sign-in, Opus only, isolation held, nothing leaked). Outward-facing tools are denied (committed). The Task tool stays allowed in eval runs (the developer, 7 December: "Keep Task"), with repo snapshots before and after the baseline. Pre-baseline fixes (after a Codex outside review; review passed on round 2, small leftovers fixed): each pass records the Claude Code version per pass and per row, plus hashes of the prompts, cases and harness; `--summarize` combines staged passes and refuses any that differ; evals/CONTRACT.md drafts the Phase 1 rules with every number PROPOSED for the developer. The full baseline waits for the developer's label skim and cost approval (~$66–330 API-equivalent for 3 passes). Eval: evals/replay.ts could import childEnv from drivers/headless.ts (one copy).

- P1-6 interface (lead): the wingman command and its screen are built; round-2 review found two small gaps (a floor-forced switch can be declined in configs without Opus; a requested model outlives its task); the developer chose to block the decline and end a named model at the next task; both fixed (405 tests pass); round-3 review passed; committed (5bdf885). Live check done ($2.76, every mode works); the helper's lost result is fixed and confirmed live (runs turn off background tasks, cron and workflows; wingman denies Monitor). Leftovers done and committed: no r offer for deny-rule refusals, no framework shown for unrewritten sends, local-day log files, and two clear actions skip the goal question (19 to 14 of 65 eval prompts); the classifier part passed on its third round, the one the developer chose (`fab21fb`, rewriter tests `1258730`). Read-only rtk commands are now pre-approved, with --output denied on rtk git diff/log/show (review passed; live recheck passed: no --output form ran).
- Classifier v2 proposal (`docs/sprint4/classifier-v2-proposal.md`, 7 December): the rules' type matches the agent's labels on 11 of 60 and Haiku runs on 52 of 60, unmeasured. Codex's and Claude's designs are combined: rule facts, one strict-schema Haiku call for meaning, send as typed by default, ask only for facts the developer owns, rewrite policy per workflow set by the P1-7 replay. Approved by the developer on 7 December and recorded as ADR-0010 (it supersedes ADR-0009's classification clause only). Committed as `c21c288`; the pre-baseline fixes as `4cbc912`. Step 0, fail open, is built by the lead: when the rules are unsure and Haiku gives no answer, the prompt goes as typed on the current model, with reason "unsure". 433 tests pass. Its round-1 review failed. Findings:
- the fail-open skipped the Opus risk floor;
- a named model was ignored;
- the log had no reason;
- the turn's mentions were dropped.

The lead fixed them all:
- the typed text goes on the named or current model, lifted to Opus by the risk floor;
- the rules' result is carried but not acted on;
- the log gains `reason`.

435 tests pass. The fixes-only re-review is sent (handoffs/P1-5-fail-open-round2-review.md). Re-review: needs changes (second failed round). Findings 1–5 are fixed, but carrying the rules' classification opened three new problems:
- R1 (high): after `/set model`, an unsure prompt that shifts topic is re-prepared from the rules' guess and gets rewritten into a brief;
- R2: an upward lift is never confirmed, and a named Fable gets no Team-plan note;
- R3: with Opus not allowed, a risky prompt stays low without asking.

The developer chose "Third round" (7 December). Round 3 (lead) fixes the root cause:
- no classification rides along, only its mentions;
- the router picks the model from the session's model as the hint, so its floor, confirm, Fable and allowed-model rules all apply.

436 tests pass, including the reviewer's R1 sequence through runSession. The fixes-only re-review is sent (handoffs/P1-5-fail-open-round3-review.md). Round 3's re-review found one small item, so it is the third failed round:
- R1 is fixed on every path, and R2 and R3 match the router.
- N1: on a first turn, the router's reason was replaced, losing the Fable note.

The lead fixed N1 and added tests; 436 tests pass. It's uncommitted. The developer chose "One more review", and the round-4 fixes-only re-review is sent (handoffs/P1-5-fail-open-round4-review.md). It passed. Its one log-only leftover (M1) was fixed with a test, and 436 tests pass. Committed (`1b23fbb`). Next in v2's order: decision columns in the label skim (before the developer labels), then measure today's Haiku (paid, cents; needs the developer's OK). Developer (7 December): "Yes, add them first". Step 1 is sent to eval (handoffs/C2-1-label-columns.md): a `v2` object per row, pre-filled, with 13 blind rows; the skim is regenerated with correction instructions. Step 1 is done and checked by the lead: 52 rows pre-filled, 13 blind, and all tests pass. The developer's label pass (7 December): "all fine", so the 52 pre-filled rows and every task type are confirmed as they are. The 13 blind rows were still empty. The developer chose "Pre-fill them too", which drops the check of how much pre-fills sway the labels. The eval agent pre-filled them (handoffs/C2-1b-blind-prefill.md), and the lead checked the result: all 65 are now pre-filled, the 52 confirmed rows are unchanged, and the tests pass. The developer confirmed the 13 ("All fine", 7 December), so all 65 labels are confirmed. Step 2 measures today's rules and Haiku against those labels (65 Haiku calls, cents). The developer approved it on 7 December ("Yes, run it"), and it's sent to eval (handoffs/C2-2-v1-haiku-measure.md). evals/classifier-eval.ts is built (38 eval tests and 440 tests pass, tsc clean, not committed). The live run stopped after 5 failed calls ($0): the plan sign-in for `claude -p` has expired ("OAuth session expired and could not be refreshed"). The lead confirmed this with a direct call that went around the eval wrapper. Rules alone, free: of 65, 5 pass through, 8 are decided by the rules (type right 3 of 8, workflow right 5 of 8), and 52 need the model. Type-map ceiling: 52 of 65. After the developer signed in again, the rerun covered all 65 rows ($0.0149), and the lead recomputed every number:
- Haiku answered 58 and timed out 7 at the 4 s limit (median 2.6 s). On the answered rows the type is right 33/58 and the workflow 43/58 (74%, against the 90% target).
- Today's v1, end to end, is right on the type 29/65 and the workflow 42/65; 8 are sent as typed.
- The main mix-ups: change labelled, diagnose picked (5); decide_plan labelled, question picked (4).
- Whether the prompt continues the previous turn makes no difference (74% both ways).

Step 3, the classifier eval and its launch targets, is next. classifier-eval.ts is uncommitted and gets reviewed with step 3. The developer chose "Go on to step 3" (7 December), and it's sent to eval (handoffs/C2-3-classifier-eval.md). It's free and has these parts:
- three arms: pass-through, rules-only, and v1 frozen from the recorded picks;
- every §4 metric, with PROPOSED cost weights;
- a flip rate tested with a fake claude;
- a "Classifier (ADR-0010)" section in evals/CONTRACT.md, with the targets PROPOSED.

Step 3 is built and the lead reran the checks:
- 45 eval tests and 447 tests pass, and tsc is clean;
- no prompt text is in a tracked file.

Free arms, workflow right out of 65: pass-through 0, rules-only 5, v1 frozen 42. For v1 frozen:
- weighted cost 26;
- ask precision 2/19, recall 2/2;
- high-risk recall 2/10.

What the 65 can't judge: risk (10 rows), asks (2), control (none), review (none). The review is sent (handoffs/C2-3-review.md). Round-1 review: needs changes. The findings:
- the cost wrapper could pass a `.env` API key to claude;
- a row sent as typed lost the rules' risk floor;
- the per-type "usable" mark ignored precision and row count;
- a reused output folder and a stale frozen file were read silently;
- v1's risk rule differed from `floorOf`;
- reply text was logged on errors;
- the contract mixed two statistics methods.

Round 2 is sent to eval with the lead's decisions (handoffs/C2-3-round2.md). Round 2 is done, and the lead reran the checks:
- 58 eval tests and 460 tests pass;
- the wrapper ignores `.env` and filters its environment;
- the frozen file is hashed;
- no prompt text is in tracked files.

The fixes-only re-review is sent (handoffs/C2-3-round2-review.md). It passed with nothing new:
- the `.env` scenario now reaches claude with the key unset;
- each fix's test fails when that fix is reverted;
- `unsureRisk` agrees with today's `prepare()` on all 52 unsure prompts.

Steps 2 and 3 are committed (`3a38701`). The developer answered both design questions (8 December 2026):
- Long prompts: "Check, never rewrite". v2 classifies a prompt over the length limit, for the model choice and the risk floor only. It asks nothing and sends the prompt exactly as typed. Pastes still go as typed.
- Step 6: "Targeted sets". A random held-out set of 50, plus 30 high-risk prompts, 30 asks and 30 control messages from the transcripts. This settles the minimums of 30 and the control label.

Step 4 (build v2) is built and passed review on round 2 (handoffs/C2-4-round2-review.md). A comment-only wording fix is in. Committed (`dbc6940`). Step 5, the v2 eval, is approved ("Yes, run step 5") and with eval (handoffs/C2-5-v2-eval.md): The v2 arm passed review, and the paid 65 × 3 run is done ($0.04). v2 is right on 40 of 65 workflows (v1: 42); on the 45 it answered, 40 are right. At 4 s, 26% of calls timed out, against a budget of 5%. The developer chose "Measure, then set it": a 15 s pass found the slowest call at 4.9 s, so `HAIKU_TIMEOUT_MS` is now 6 s. The final 3-run eval at 6 s had 0 of 189 calls time out, with workflow right on 53/65 (v1: 42) and the floor on 6/10 with no false positives. Step 5 cost about $0.10 in all and is committed (`df5cdb8`). Step 6 (label sets): part A is built and reviewed (handoffs/C2-6-label-sets.md, C2-6a-round2.md, C2-6b-review-fixes.md). It holds 142 held-out rows, git-ignored: random 50, ask 30, high-risk 22 (not padded to 30), and control 40 (30 control, 10 near-misses). 28 rows are blind, and their proposals are hidden in a separate file. `--heldout` refuses until every row is confirmed, and logs each run. Part A is committed (`d045c09`). The four skims are with the developer. Part B applies their corrections. Then P1-7. On 9 December the developer added a `progress` task type under decide_plan, with `planning`'s tier and policy, recorded as ADR-0011 (it supersedes only ADR-0010's type list). The lead added it to engine/types.ts; gate-classifier and eval are adding it to the classifier and the evals (handoffs/C2-6p-progress-*.md). Review passed on round 2 (handoffs/C2-6p-rereview.md). The 3 blind rows that were briefly on the candidate list (c-4bdb9c1207, 20b07f9cb2, fe652ddd87) stay out of part B's blind proposal comparison; they are listed in the git-ignored evals/set/heldout-blind-proposals-excluded.jsonl. The developer's held-out answers are kept word for word in the git-ignored evals/set/heldout-answers.md. The developer then moved it under question (ADR-0012, "Yes, under question"): it has `codebase_question`'s rules row (RTF, sonnet, answer) and is never delegated to a subagent ("ok keep it to main"). Reviewed and passed (handoffs/C2-6q-review.md, C2-6r-review.md). Next: the developer's remaining held-out answers, a dev-set rerun (about $0.05), and part B. Round 1 (handoffs/C2-4-review.md) needed changes. In round 2:
- a skipped question is routed and goes as typed;
- the router's `words_only` keeps a risky type's floor under "pass";
- each listed item is capped at 120 characters;
- `AUTO_SPLIT = false`, per ADR-0010.
The rerun: 445 tests, tsc clean, 52 eval tests. A failed classifier call never starts a new task; the developer chose this on 8 December 2026 ("Yes, stay in task"). `3a38701` is tagged `classifier-v1` (local only). Its parts:
- 4a: eval froze the rules-only arm. Done and rechecked: 454 tests pass, and the free arms' summary is byte-identical to step 3's;
- the v2 types are in engine/types.ts;
- 4b (gate-classifier, 137 tests), 4c (framework, 45 tests; `out_of_scope` removed, so scope stays as typed) and 4d (router, 98 tests) are done. A second job splits by its relation, and same_brief keeps a fix and its test in one brief;
- 4e: the lead's pipeline and screen are built. That covers one strict-schema call logged as `classifier_call`, a failed call or "unknown" sent as typed, and `routedAs()` shared with keepModel. Under "pass" and on long prompts no routing line is added. The new reason is "facts", and `previous_prompt` is null after a secret. Whole step: 428 tests, tsc clean, 52 eval tests, privacy check clean. The live `--json-schema` check is done (developer: "Yes, run the check"): one Haiku call, $0.00049, 3.0 s. The answer arrives in `structured_output` and matched the schema. Step 2 then measures today's Haiku (paid, cents). Order: fail open on model failure; decision columns in the label skim; measure today's Haiku; the classifier eval; v2; eval, then P1-7. P1-7 waits for v2's eval. Codex outside review of `1b23fbb` (7 December, at the developer's request): it found the earlier findings fixed, plus one new item. With `haiku: false` (rules only, set only by tests; the wingman command never sets it), an unsure prompt is still rewritten from the rules' guess. The developer chose "Doc line now": the option's doc now says so (comment only).

## Blocked
- (none)

## Known issues
- The driver stops everything left in a run's process group when the turn ends, so a dev server Claude starts in a turn does not outlive it. A process Claude starts with setsid escapes that stop.
- The developer's rtk PreToolUse hook approves most Bash commands in every `claude -p` run, Wingman's included, so an allow list does not limit what runs; only deny rules do (docs: a deny rule wins over a hook's allow). The eval adds a deny list; Wingman's own runs match the developer's interactive setup.
- The runtime reviewer is read-only by instruction only; under `acceptEdits` its Bash could still write files.
- `docs/architecture.md` does not describe Stage B yet: the owner chose to update it after Phase 1.
