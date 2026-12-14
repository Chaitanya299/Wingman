# Plan checklist

Every requirement in `plan/04` to `plan/12` that Stage B must meet, with the section, the task that covers it, and its status. Written by the lead on 4 December 2026. Stage A and everything under "Future: to be built" are left out. The reviewer updates the status in each phase-end audit: not checked, built as planned, differs, or missing.

Two requirements have no task yet (marked **none**). The lead raises them with the developer before Phase 1.

| ID | Section | Requirement | Task | Status |
| --- | --- | --- | --- | --- |
| 4.1 | 4 | Every turn shows the rewritten prompt and the chosen model; review mode waits for approval; automatic mode sends at once and prints one summary line | P1-6 | not checked |
| 4.2 | 4 | The developer's exact words travel inside the message in their own tag; where brief and original disagree, the original wins | P1-2 | not checked |
| 4.3 | 4 | A prompt that names a file and a check, a slash command, a short reply, or a bypassed prompt is sent as typed | P1-1 | not checked |
| 4.4 | 4 | A missing fact becomes one to three questions before the turn, or a clearly labelled assumption; no invented file names, requirements or acceptance criteria | P1-2, P1-6 | not checked |
| 4.5 | 4 | The brief names files, commands and patterns; it never pastes their contents | P1-2, P2-1 | not checked |
| 4.6 | 4 | Every build or fix brief ends with a check Claude can run and show | P1-2 | not checked |
| 4.7 | 4 | A model switch happens only when its expected gain is worth the uncached re-read, preferably at a task boundary | P3-1 | not checked |
| 4.8 | 4 | If the enhancer errors or passes its time budget, the original prompt is sent on the current model | P1-5, P1-6 | not checked |
| 4.9 | 4 | Each framework and route ships in shadow mode first and becomes default only after it beats the baseline | P1-6, P1-7 | not checked |
| 4.10 | 4 | The brief fills only missing, relevant slots; a typical brief is under 100 words | P1-2 | not checked |
| 5.1 | 5 | Components exist as listed: terminal loop, gate, classifier, rewriter, context manager, router, session driver, decision log, evaluation harness | P1-1 to P1-7, P2-1 | not checked |
| 5.2 | 5 | Each turn is a new `claude -p` that resumes the session, with the rewritten prompt, `--model` and `--effort`; total cost comes from the JSON result | P1-3 | not checked |
| 5.3 | 5 | Tool approvals: a permission mode and an allow-list are set up front; anything else is denied | P1-3 | not checked |
| 5.4 | 5 | Gate and rules take under 50 ms | P1-1 | not checked |
| 5.5 | 5 | A classifier or rewrite model call has a hard 4 s timeout (2 s until 5 December 2026), then falls back to the rules result | P1-5 | not checked |
| 5.6 | 5 | Brief size is usually under 1,200 characters and never over 4,000 | P1-2 | not checked |
| 5.7 | 5 | Review step: one keypress to accept, edit, or send as typed | P1-6 | not checked |
| 5.8 | 5 | After each turn the ledger and the decision log are updated | P1-6 (log), P2-1 (ledger) | not checked |
| 6.1 | 6 | Control messages are always sent as written: `/` or the bypass prefix (`*` by default), short replies, `wingman`'s own commands, and secret-looking text (sent with a warning, never classified) | P1-1 | not checked |
| 6.2 | 6 | A skipped rewrite shows "sent as written: already clear" | P1-6 | not checked |
| 6.3 | 6 | Clarity test of five checks: 5 sends as written, 3 or 4 a light rewrite, 0 to 2 a full rewrite with one question if a key fact is missing | P1-1, P1-2 | not checked |
| 6.4 | 6 | The ten-slot schema; a slot is filled only when empty and needed by the task type | P1-2 | not checked |
| 6.5 | 6 | Labels on seven axes with the listed values | P1-1 | not checked |
| 6.6 | 6 | 20 task types (21 since ADR-0011) with their signals, framework and tier hint | P1-1, P1-2, P1-4 | not checked |
| 6.7 | 6 | Rules decide when the top type leads clearly; below 0.7 confidence or with the top two close, one Haiku call decides | P1-1, P1-5 | not checked |
| 6.8 | 6 | Eight frameworks: RTF, RISEN, CRISPE, CO-STAR, Investigate, Spec, Teach, Plan | P1-2 | not checked |
| 6.9 | 6 | Split jobs: a side job on a lower tier goes to a subagent, after the main job or alongside it; a dependent second job or a same-tier pair stays in one brief | P1-1, P1-4, P1-6 | not checked |
| 6.10 | 6 | The review screen lists each job with its model; one key merges them | P1-6 | not checked |
| 6.11 | 6 | The seven modifier rules run in order after the framework is chosen | P1-2 | not checked |
| 6.12 | 6 | A prompt too vague to classify gets up to three questions; large features get the interview suggestion | P1-2, P1-6 | not checked |
| 6.13 | 6 | The classifier returns the JSON shape in Section 6; rules and the Haiku call return the same shape | P0-3, P1-1, P1-5 | not checked |
| 6.14 | 6 | Techniques live where the table puts them; for example, chain of thought is set through effort, not a prompt line | P1-2, P1-4 | not checked |
| 7.1 | 7 | `wingman doctor` flags always-loaded context: length, duplication, content better moved to a skill or a path-scoped rule | P2-1 | not checked |
| 7.2 | 7 | Doctor limits: CLAUDE.md over 200 lines, a skill's description plus when_to_use over 1,536 characters, a skill body over 500 lines | P2-1 | not checked |
| 7.3 | 7 | Before each turn, the brief carries up to five pointers; a new task opens a fresh session with the ledger summary | P2-1 | not checked |
| 7.4 | 7 | SessionStart with the compact matcher re-injects the ledger | P2-1 | not checked |
| 7.5 | 7 | PreToolUse on Bash trims test and log output to the useful tail | P2-1 | not checked |
| 7.6 | 7 | SubagentStart gives a subagent the goal and constraints | P2-1 | not checked |
| 7.7 | 7 | Stop, synchronous, appends decisions, changed files and check commands to the ledger | P2-1 | not checked |
| 7.8 | 7 | PreCompact says what the summary must keep; PostCompact saves the summary into the ledger | P2-1 | not checked |
| 7.9 | 7 | Ledger: one small Markdown file per session holding goal, decisions, files changed, checks and open questions; outside the context window and out of git | P2-1 | not checked |
| 7.10 | 7 | Pointers come from text search and git, at most five paths, no embedding index | P2-1 | not checked |
| 7.11 | 7 | Context pressure offers, each after a one-key confirmation: new session for an unrelated prompt, clear after a second correction, fresh session when the context fills at a task end, scout for broad reading, interview and spec for a large feature | P2-1 | not checked |
| 7.12 | 7 | Nothing breaks the prompt cache by accident; only a priced model switch does | P1-3, P1-4, P3-1 | not checked |
| 7.13 | 7 | Wingman's hooks sit beside Jarvis's own hooks and do not depend on running first or alone | P2-1 | not checked |
| 8.1 | 8 | Tiers: Haiku housekeeping, Sonnet standard, Opus expert and the default when unsure, Fable only on explicit request | P1-4 | not checked |
| 8.2 | 8 | Switch-cost figures are checked against the plan usage `/usage` reports before and after a switch | P0-5 | not checked |
| 8.3 | 8 | Measured: does a return to an earlier model find its cache warm? | P0-5 | not checked |
| 8.4 | 8 | Measured: does earlier reasoning carry over a switch? | P0-5 | not checked |
| 8.5 | 8 | Routing rules: choose freely at boundaries, stay put within a task, switch down for routine stretches, switch up on evidence, delegate one-off pieces, raise effort first | P3-1 (Phase 1: one fixed tier per type, P1-4) | not checked |
| 8.6 | 8 | Every switch is shown; an upward switch whose estimated re-read passes a set size asks first | P1-6, P3-1 | not checked |
| 8.7 | 8 | The router never proposes a model outside the allowed-models setting | P1-4, P3-1 | not checked |
| 8.8 | 8 | Authentication, migrations, payments and infrastructure never route below the Expert tier | P1-4 | not checked |
| 8.9 | 8 | When one model family's limit is hit, the router moves to a tier in another family | P3-1 | not checked |
| 8.10 | 8 | Every run carries a budget cap through the headless budget flag | P1-3, P3-1 | not checked |
| 8.11 | 8 | Each turn's cache-read and cache-write tokens per model go into the decision log | P1-3, P1-6 | not checked |
| 8.12 | 8 | The router never passes an effort level the chosen model does not accept | P1-4 | not checked |
| 9.1 | 9 | Layout: Stage B folders in the project root beside the earlier work; Bun package named `wingman` | P0-1 | not checked |
| 9.2 | 9 | Bun's tests do not run `prompt-enhancer/tests/`, which still pass under `claude plugin test` | P0-1 | not checked |
| 9.3 | 9 | Earlier code is imported or ported as the reuse table says, and `prompt-enhancer/` and `tools/judge/` stay unchanged | P0-4, P1-1, P1-2, P1-3, P1-5 | not checked |
| 9.4 | 9 | Every `claude -p` runs with the `child_env()` environment and never sets `EVAL_PROMPT_ENHANCER_MODE`, so the installed plugin stays out | P0-4, P1-3, P1-5 | not checked |
| 9.5 | 9 | First turn without `--resume`, later turns with it; the result gives the answer, the session id and the total cost | P1-3 | not checked |
| 9.6 | 9 | `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE` are removed from every run's environment; `--bare` is never used | P1-3, P1-5, P0-4 | not checked |
| 9.7 | 9 | A denied tool call is shown, with an offer to run the turn again with that tool allowed | P1-3, P1-6 | not checked |
| 9.8 | 9 | Enhancer model calls: rules first, then Haiku through Claude Code with project settings and tools off (a local model is optional) | P1-5 | not checked |
| 9.9 | 9 | Data contracts: turn request, turn result, classifier result, route, ledger entry, decision log event, with the listed fields | P0-3 | not checked |
| 9.10 | 9 | `claude/agents/`: scout (Sonnet), builder (Sonnet), helper (Haiku), reviewer (Opus), added to the target project's `.claude/` | lead (files, 4 Dec 2026); P1-3 driver (copy into the target) | built, not checked |
| 9.11 | 9 | `claude/skills/interview/SKILL.md`: `/interview` asks questions, then writes a spec file | lead (file, 4 Dec 2026); P1-3 driver (copy into the target) | built, not checked |
| 9.12 | 9 | Hook config: SessionStart (compact), PreToolUse (Bash), SubagentStart, Stop (synchronous), PreCompact, PostCompact, each running `wingman hook ...`; no hook touches the prompt or the model | P2-1 | not checked |
| 9.13 | 9 | Commands: `wingman`, `--review`, `--auto`, `--raw`, `new`, `run` with `--max-budget-usd` and JSON out, `doctor`, `eval` | P1-6, P2-1 (doctor) | not checked |
| 9.14 | 9 | Pointers come from the local repo only; the brief never copies instructions from fetched pages or tool output | P1-2, P2-1 | not checked |
| 9.15 | 9 | The decision log keeps prompt text only on this machine, in a git-ignored path; `--no-text` leaves it out, and a prompt that looks like it holds a secret is never logged | P1-6 | not checked |
| 9.16 | 9 | Prompt text, transcripts, run output and ledgers live in git-ignored paths | P0-1, P0-4, P1-6, P2-1 | not checked |
| 9.17 | 9 | Off switch: the bypass prefix sends one prompt as typed; `--raw` turns rewriting and routing off for a session | P1-6 | not checked |
| 9.18 | 9 | Every run sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` after `child_env()`; the smoke test shows it works in `-p` and that the project's agents and hooks loaded | P1-3 | not checked |
| 10.1 | 10 | Measured per turn or task: verified success, correction turns, cost per completed task, characters added, enhancer latency p50 and p95, start-up time p50 and p95 (with and without MCP servers), pass-through and question rates, cache hit ratio, classifier accuracy | P0-4, P1-6, P1-7 | not checked |
| 10.2 | 10 | 60 to 100 real prompts from the developer's transcripts across the 20 types, scrubbed of secrets, labelled, skimmed by the developer, each with a snapshot and a pass or fail check | P0-4 | not checked |
| 10.3 | 10 | Three arms (plain on the default model, rewritten, rewritten with routing), each in its own Jarvis worktree, headless with JSON output, three runs each | P0-4, P1-7, P3-2 | not checked |
| 10.4 | 10 | Worktrees under `~/jarvis-worktrees/`, never a run in `~/jarvis`; runs stay silent despite Jarvis's voice setup, or the developer decides | P0-4 | not checked |
| 10.5 | 10 | The comparison reuses `fair.py`'s method, and the gate's numbers are written down before the replay runs | P0-4, P1-7 | not checked |
| 10.6 | 10 | Rollout stages: shadow (computed and logged, sent as typed), review, automatic per task type | P1-6, P1-7 | not checked |
| 10.7 | 10 | Lever settings live in `config/enhancer.toml` or a template in `frameworks/`; trigger words and points are in config, not code | P0-1, P1-1, P1-2, P1-4 | not checked |
| 11.1 | 11 | Phase 0 gate: two baseline passes agree (was three runs; changed 14 December 2026) | P0-4, P0-5 | not checked |
| 11.2 | 11 | Phase 1 gate: inside the latency and size budgets; rewritten beats plain on at least bug-fix and feature prompts | P1-7 | not checked |
| 11.3 | 11 | Phase 2 gate: sessions that compact keep their changed-file list and check commands; always-loaded context shrinks on Jarvis | P2-2 | not checked |
| 11.4 | 11 | Phase 3 gate: cost per completed task falls with no drop in verified success; predicted switch costs match measured ones | P3-2 | not checked |
| 11.5 | 11 | A wrapper skeleton that sends every prompt through headless mode unchanged and logs each turn's cost | P1-3, P1-6 | not checked |
| 11.6 | 11 | Phase 3 builds the switch-cost model from real cache data, boundary and stay-put rules, tier subagents, budget caps and effort tuning | P3-1 | not checked |
| 12.1 | 12 | Team plan sign-in, no API key | P1-3, P1-5 | not checked |
| 12.2 | 12 | Opus 5.5 is the default tier; the router moves down only for clearly routine work | P1-4 | not checked |
| 12.3 | 12 | Review by default; automatic mode (`--auto` or a key mid-session) prints one line: framework, model and what was added; the full rewrite stays in the log | P1-6 | not checked |
| 12.4 | 12 | TypeScript on Bun, compiled into a single binary | P0-1 | not checked |
| 12.5 | 12 | Prompt text stays on this machine, is deleted after 30 days, and `--no-text` turns it off | P1-6 | not checked |
| 12.6 | 12 | Plain `claude` stays usable on the same project | P2-1, reviewer | not checked |
| 12.7 | 12 | Pinned versions and contract tests on the driver | P1-3 | not checked |
