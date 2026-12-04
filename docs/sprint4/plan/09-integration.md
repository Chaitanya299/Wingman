> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 9. Claude Code integration

`wingman` is a small program of its own that drives Claude Code through headless runs. This section gives the layout, what it reuses from the earlier work in this folder, the driver, the data contracts and the supporting files.

### Project layout

Wingman is built in the project root: the folder that holds `docs/sprint4/`, `~/Downloads/Antigravity/PromptEnh`. It is one git repo, and its origin, `github.com/Chaitanya299/Wingman`, is public. Paths in this plan and in the build prompts are relative to this root unless they start with `~`.

The root already holds the earlier work. It stays where it is and keeps working. The new Stage B folders sit beside it.

```text
PromptEnh/                             project root, git repo
  docs/
    sprint4/                           this plan, the build prompts and the build records
    decisions/                         ADRs; 0009 records this Stage B entry point
    STATE.md, architecture.md          project state and module map
    state/                             one note per branch while it is open
    sprint2/, sprint3/                 earlier contracts and eval reports
  prompt-enhancer/                     existing: the Claude Code plugin from sprints 1 to 3 (the hooks design)
    .claude-plugin/plugin.json         plugin name prompt-enhancer
    hooks/                             lib.js, rewrite.js, checks.js, simuser.js, instructions.js, register.js
    tests/                             run with `claude plugin test`, not with Bun
    evals/                             fair.py and 31 sandbox cases: the plugin's real-work evaluation
  tools/judge/                         existing: judge.py (no-key model calls, pairwise judge) and its cases
  .claude-plugin/marketplace.json      existing: the local marketplace that installs prompt-enhancer
  .claude/agents/                      the build team's 11 subagents (git-ignored, like all of .claude/)
  .gitignore                           existing; new lines are added, never replaced

  New for Stage B:
  package.json, tsconfig.json          Bun TypeScript project, package name wingman
  bin/wingman.ts                       the entry point; builds to the wingman command
  engine/                              types.ts, pipeline.ts, gate.ts, classifier/, rewriter.ts, router/, context/, ui/
  drivers/
    headless.ts                        Stage B: one claude -p run per turn
  frameworks/                          rtf, risen, crispe, costar, investigate, spec, teach, plan
  config/enhancer.toml                 budgets, bypass prefix, routing policy, prices
  claude/                              copied into the target project's .claude/ folder, added beside what is there
    agents/                            scout (sonnet), builder (sonnet), helper (haiku), reviewer (opus)
    hooks/                             lifecycle hooks: ledger, compaction, output trimming
    skills/interview/SKILL.md          /interview: questions, then a spec file
  evals/                               evaluation set, replay harness, baseline, switch tests
  CHANGELOG.md
```

Three names are easy to mix up:

- `prompt-enhancer/` is the old plugin. The new Bun package is named `wingman`, so the two never share a name.
- `.claude/agents/` holds the 11 agents that build Wingman. `claude/agents/` (no dot) holds the four agents Wingman installs into the project it runs on. Both sets have a `helper` and a `reviewer`; they are different files with different jobs.
- `prompt-enhancer/evals/` is the old plugin's evaluation. `evals/` is Wingman's.

The sketches below use TypeScript, run on Bun. Bun 1.3.10 is installed at `~/.bun/bin/bun`. A plain `bun test` in the root would also find `prompt-enhancer/tests/*.test.ts`, which import `claude-code/testing` and run only under `claude plugin test`. Wingman's test script therefore runs Bun's tests on the Stage B folders only.

### What Stage B reuses

The earlier work already solves several Stage B problems. Stage B code imports it, or ports it with a comment naming the source file. The old files themselves are not changed: the plugin is installed and in daily use, and its tests and sprint 3 results depend on them. A change to them needs the developer's yes.

| Need | Existing code | How Stage B uses it |
| --- | --- | --- |
| Control messages: slash commands, `!` commands, harness tags, the `*` bypass, short replies such as "yes" or "option 2" | `prompt-enhancer/hooks/lib.js`: `gate()`, `stripBypass()`, `typedText()` | `engine/gate.ts` imports them. `gate()` takes the plugin's prompt event; pass `{ text, origin: { kind: 'composer' } }` |
| Secrets, pastes, over-long drafts, replies to Claude's question | `prompt-enhancer/hooks/rewrite.js`: `hasSecret()`, `rewriteSkip()`, `endsWithQuestion()`, `lastAssistantText()` | `engine/gate.ts` imports them |
| Checking that a rewrite keeps the developer's words | `prompt-enhancer/hooks/checks.js`: `checkRewrite()`, `checkAsk()`, `checkOptions()`, `anchors()`, `lost()` | Optional guard in `engine/rewriter.ts` |
| A model call with no API key | `tools/judge/judge.py`: `child_env()`, `claude()`, `claude_timed()`, `ISOLATION` | Ported to TypeScript for the classifier's Haiku fallback and the driver's environment. See the next sections |
| A fake developer who answers questions in replays | `prompt-enhancer/hooks/simuser.js`: `SIM_USER_SYSTEM`, `simUserPrompt()`, `cleanSimAnswer()`; `fair.py`: `fake_answer()` | `evals/` reuses them when a replayed prompt makes Wingman ask |
| Comparing two arms fairly | `prompt-enhancer/evals/fair.py`: `paired()` (mean difference with a 95% range), the `--max-cost-usd` budget gate, `judge_run()` and `score()` (a judge call against the task's hidden intent), `intent_leak()`; `tools/judge/judge.py`: `wilson_lower()` | `evals/` reuses the method. Python helpers are imported from a small Python script in `evals/`, the way `fair.py` imports `judge.py`, or ported with a source comment |

The plugin's own 31 cases in `prompt-enhancer/evals/` are made-up sandbox projects. They stay with the plugin. Wingman's evaluation set is new: real prompts, replayed in worktrees of Jarvis (Section 10).

### The installed plugin and Wingman's runs

The plugin `prompt-enhancer@promptenh-local` is enabled for every project on this machine. `~/.claude/settings.json` sets `PROMPT_ENHANCER_MODE=rewrite`, so in an interactive session it may ask one question before a prompt is sent. The installed version is 0.4.0; 0.5.0 (r007, ask or keep) is merged but not yet installed.

The plugin skips headless runs on purpose (`isHeadless()` and `sessionSkip()` in `prompt-enhancer/hooks/register.js`), so it does not touch Wingman's turns. That holds only if the run's environment looks headless:

- Start every `claude -p` with the environment `child_env()` builds: no `ANTHROPIC_API_KEY`, and none of the `CLAUDE*` variables a desktop session passes down, except `CLAUDE_CODE_OAUTH_TOKEN`. A leftover `CLAUDE_CODE_ENTRYPOINT=claude-desktop` makes the plugin act on the run. The same rule drops `CLAUDE_CODE_SIMPLE`, which at `1` acts as bare mode and loses the plan sign-in (it is `0` on this machine). `child_env()` keeps `ANTHROPIC_AUTH_TOKEN` and `ANTHROPIC_PROFILE`, which outrank the sign-in; Wingman's port drops them too (neither is set here). The desktop-app variable names are observed locally, not documented.
- Set any variable Wingman needs on the child, such as `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1`, after `child_env()`, which would otherwise drop it.
- Never set `EVAL_PROMPT_ENHANCER_MODE`. It forces the plugin on, even in headless runs.

Plain `claude` keeps working as before, with the plugin.

### Stage B driver: one headless run per turn

```bash
# First turn of a task: no session yet. The prompt goes on stdin, so it never shows in `ps`.
printf '%s' "$REWRITTEN_PROMPT" | claude -p \
  --model sonnet --effort medium \
  --permission-mode acceptEdits \
  --allowedTools "Bash(npm test *)" \
  --max-budget-usd 2 \
  --output-format stream-json --verbose

# Later turns: resume the same session; --model applies from this turn on
printf '%s' "$REWRITTEN_PROMPT" | claude -p --resume "$SESSION_ID" \
  --model opus --effort high \
  --permission-mode acceptEdits \
  --max-budget-usd 2 \
  --output-format stream-json --verbose
```

The driver reads `stream-json` (which needs `--verbose`, verified-flags row 1) so the first event gives the start-up time; the last event is the same `result` object `--output-format json` prints. The result carries the answer, the session id for the next turn and the total cost. Field names are in `docs/sprint4/verified-flags.md` row 2: `usage` is snake_case (`cache_read_input_tokens`), `modelUsage[model]` is camelCase (`cacheReadInputTokens`, `costUSD`). On a resume `total_cost_usd` is the whole session's total, so a turn's cost is the new total minus the previous one. `modelUsage` counts subagents; `usage` does not. Five points shape the driver:

- **Signed in, no key.** Runs use the Claude Code sign-in already on the machine. `wingman` removes any `ANTHROPIC_API_KEY` from the environment of the runs it starts, because headless mode always uses a key when one is present. `--bare` would also ignore `CLAUDE_CODE_OAUTH_TOKEN`. On 4 December 2026 no key was set in the developer's shell. For a machine without a browser, `claude setup-token` creates a one-year token tied to the plan.
- **The plugin stays out.** The run's environment follows the `child_env()` rule above.
- **Never bare mode.** Bare mode skips the plan sign-in, and it also skips CLAUDE.md, skills, subagents and hooks. `wingman` needs all of them, so it never uses it. The docs say `--bare` will become the default for `-p` in a future release, so the driver's smoke test checks that the project's agents and hooks loaded.
- **Subagents share the run's mode.** Under `--permission-mode acceptEdits` every subagent runs in `acceptEdits` and ignores its own `permissionMode`, so no agent can be stricter than the run. The reviewer is read-only by instruction only.
- **No live approvals.** A headless run denies a tool call that needs approval and that nothing pre-approved. `wingman` sets a permission mode and a short allow-list up front, shows any denial, and offers to run the turn again with that tool allowed.
- **The cache outlives the process.** Section 7 explains why a resumed run still reads from the cache.

### The enhancer's own model calls

The classifier and the rewriter sometimes need a model. With no API key, that call also goes through Claude Code. Three backends sit behind one interface, tried in this order.

| Backend | How it runs | When it is used |
| --- | --- | --- |
| Rules | No model call | Always first |
| Haiku through Claude Code | A separate small session on Haiku, with project settings and tools switched off | When the rules are unsure |
| Local model | A small model running on the developer's own machine | Optional. It uses no plan allowance, and nothing leaves the machine |

`tools/judge/judge.py` already makes this kind of call. It runs `claude -p --model haiku --system-prompt <instructions>` with the prompt on standard input, the flags in its `ISOLATION` list (`--safe-mode --tools "" --disable-slash-commands --strict-mcp-config --no-session-persistence --output-format json`), and the `child_env()` environment. Stage B ports that call to TypeScript; P0-2 confirmed all six flags. One gap: the docs do not say whether `--system-prompt` still applies under `--safe-mode`. judge.py's runs show it does, but that is behaviour, not a documented guarantee.

The Haiku call counts against the plan's limits and starts more slowly than a direct API call. One community tool [estimates about 5 seconds through the command line](https://github.com/AnotherSamWithADream/prompt-preflight), against 1 to 3 through the API. `wingman` keeps the call rare.

### Data contracts

| Contract | Direction | Fields |
| --- | --- | --- |
| Turn request | `wingman` to driver | Rewritten prompt, session id, model, effort, permission settings, budget cap |
| Turn result | Driver to `wingman` | Result text, session id, total cost, usage per model with cache-read and cache-write tokens, permission denials |
| Classifier result | Inside the engine | `task_type`, `size`, `risk`, `confidence`, `missing`, `mentions`, `topic_shift` |
| Route | Inside the engine | `model`, `effort`, `mode` (stay, switch, delegate, new session), `switch_cost_estimate`, `reason` |
| Ledger entry | Engine and hooks to disk | `goal`, `decisions`, `files_changed`, `checks`, `open_questions`, timestamps |
| Decision log event | Engine to disk | Session and turn ids, classifier result, route, characters added, enhancer latency, pass-through flag, whether Wingman asked a question, actual cost, cache-read and cache-write tokens per model, start-up time; prompt and rewrite text unless `--no-text` or the prompt looks like it holds a secret |

### Supporting files in the target project

`wingman` runs in a target project: Jarvis during this build (Section 10). Subagents and lifecycle hooks live in that project's `.claude/` folder, where headless runs pick them up. Wingman keeps its copies in `claude/` and adds them there.

Jarvis's `.claude/` is not empty. It already has `settings.json` with its own hooks (voice hooks on `Stop` and on the `converse` tool, a progress ticker on every tool call, a notice hook after `converse`), plus `commands/` and `completions/`. Wingman's hooks and agents are added beside these, never in place of them, and only inside a Jarvis worktree.

Each subagent is a small file. The description tells Claude when to delegate, and the model field sets the tier.

```markdown
---
name: scout
description: Read-only codebase search. Use for questions that need many file reads. Returns findings with file references.
tools: Read, Grep, Glob
model: sonnet
---
Find what was asked. Report conclusions first, then the files and line references that support them.
Keep the report under 300 words. Do not propose changes.
```

The built-in Explore agent runs on the main session's model, Opus on most turns, so a codebase question could skip the Sonnet scout. The driver sets `CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS=1` on every run (v2.1.198+) and its smoke test checks that this works in `-p`. If it does not, Wingman adds an agent named `Explore` with `model: sonnet`, which overrides the built-in.

The hooks handle context housekeeping only. None of them touches the prompt or the model.

```json
{
  "hooks": {
    "SessionStart": [{ "matcher": "compact", "hooks": [{ "type": "command", "command": "wingman hook session-start" }] }],
    "PreToolUse": [{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "wingman hook trim-output" }] }],
    "SubagentStart": [{ "hooks": [{ "type": "command", "command": "wingman hook subagent-start" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "wingman hook stop" }] }],
    "PreCompact": [{ "hooks": [{ "type": "command", "command": "wingman hook pre-compact" }] }],
    "PostCompact": [{ "hooks": [{ "type": "command", "command": "wingman hook post-compact" }] }]
  }
}
```

The stop hook runs synchronously: in `-p`, an async hook still running at teardown is killed (outcome `cancelled`), which would lose the ledger write on every turn. It only appends to the ledger, so it stays fast. A team that wants the check enforced adds a second stop hook that blocks. `trim-output` rewrites the Bash command (`updatedInput`) so it prints only the useful tail; a PreToolUse hook cannot change a tool's result (that is PostToolUse `updatedToolOutput`).

### Commands

```bash
wingman                    # interactive loop: rewrite, route, run, repeat
wingman --review           # wait for approval of each rewrite and route
wingman --raw              # send prompts as typed, on the default model
wingman new                # start a fresh session that opens with the ledger summary
wingman run "update the changelog for v2.4" --max-budget-usd 1    # one scripted turn, JSON out
wingman doctor             # lint the always-loaded context
wingman eval               # replay the evaluation set
```

### Safety details

- **Secrets.** Prompts matching key or token patterns are never sent to the classifier.
- **Untrusted text.** Pointers come from the local repository only. The brief never copies instructions out of fetched web pages or tool output.
- **Permissions.** Stage B pre-approves a short allow-list and never bypasses permission checks.
- **Privacy.** Classifier calls go to the same Anthropic account as the session. The decision log keeps prompt text on this machine only, in a git-ignored path, deleted after 30 days; `--no-text` turns it off (Section 12, "Logging prompt text").
- **Public repo.** The repo's origin is public. Anything that holds prompt text or transcripts (the evaluation set, run output, the decision log, session ledgers) goes in a git-ignored path, added to `.gitignore` before the first write.
- **Off switch.** The bypass prefix sends one prompt as typed, and `wingman --raw` turns rewriting and routing off for a session.
