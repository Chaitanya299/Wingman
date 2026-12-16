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
  - Expected cost per pass: $50–68 in either arm, so $200–272 for the four passes.
  - The lead's noise bound from the baseline's two passes: the half-width is at least ±0.173 over the 21 bug_fix and feature rows (6 of 21 flipped between passes) and ±0.076 over all 65. Both are under the ±0.20 line, so no extra prompts or runs are needed first. BEATS needs Δ ≥ +0.10 with the whole range above 0, so in practice Δ must be above about +0.17.
- Next: P1-7, the replay through Wingman against the baseline. The plain arm is rerun with the answerer, twice, as well as the rewritten arm.
  - The developer's answers are written (16 December 2026): one per prompt, all 65, in the git-ignored `evals/runs/p1-7-answers.md`. Copy them into an `answer` field in `evals/prompts.jsonl` first (evals/CONTRACT.md); evals/runs/ holds run output and can be cleared.
  - Still to build before any paid run: the rewritten arm in replay.ts; the reply turn (runs use `--no-session-persistence` today, so the change must be the same in both arms); the answer to Wingman's gate question; the comparison step (paired Δ and its 95% range); the half-width bound from the baseline's two passes.
  - Four passes, about $50 each, under the approved $110 cap per pass. Each paid pass still needs the developer's yes, as in the run procedure. Everything else waits until P1-7 is done.
- P1-7 part A: `rules_ms` and `sent_chars` are in the decision log (`21536af`).

## Paused
- Classifier frozen until P1-7 is done, except serious bugs. Classifier v2 step 6 part B (held-out labels and run) is paused.

## Questions for the developer
Open, to be asked in one batch when the P1-7 build is done, together with the first paid run's cost:
1. **Which rewrite policy does the rewritten arm run under?**
   - Every workflow in config/enhancer.toml is `pass` today, so the rewritten arm would only add Wingman's one question, answered, with the prompt as typed plus the answer. No framework brief would ever be sent.
   - The gate's 21 rows sit in two workflows: bug_fix under diagnose and feature under change.
   - Blocks: the rewritten passes, not the build.
   - Suggested: `brief` for change and diagnose, `pass` for the rest, so the gate tests the rewrite on the rows it judges. The alternative is today's config (ask only).
2. **Three answers end with an extra "UNKNOWN: …" sentence after the answer** (armor-1d3b19af27, orient-4fa493f219, armor-7cfe348160).
   - Blocks: nothing; recopying is cheap.
   - Suggested, and used for now: send the answer without that sentence.
3. **Go for a smoke run** (paid):
   - two rows, f96d5464fd and orient-c2bda2d52c, once in each arm;
   - both ended on a question in both baseline passes and have a written answer;
   - it checks live that Claude Code accepts the reply message on stdin, and whether `num_turns` is per turn;
   - cap $5 per arm, $10 in all; expected about $1.20–2.40 (baseline $0.24 and $0.34 a row, plus the reply turns);
   - the rewritten half runs on today's config, because it tests the mechanics, not the policy;
   - blocks: the four full passes.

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
