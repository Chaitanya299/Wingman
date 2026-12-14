# Wingman sprint 4: start here

This folder holds everything Claude Code needs to build Wingman Stage B. It lives at `docs/sprint4/` in the project root, `~/Downloads/Antigravity/PromptEnh`.

## What to do

1. Open Claude Code on Opus in the project root.
2. Paste the prompt from [`prompts/lead.md`](prompts/lead.md) as your first message.
3. The lead reads this file, `plan.md` and `prompts.md`, checks the 11 subagents in `.claude/agents/`, and builds one phase at a time. It stops at the end of each phase and waits for you.

Do not paste the plan into the chat. The lead and each subagent open only the files they need.

## The project root

The root already holds the earlier work, and Stage B is built beside it. The full layout is in [`plan/09-integration.md`](plan/09-integration.md).

| Path | What it is | During this sprint |
| --- | --- | --- |
| `prompt-enhancer/` | The Claude Code plugin from sprints 1 to 3, installed and in daily use | Read and import it; change nothing without your yes |
| `tools/judge/` | No-key model calls and the pairwise judge | Read and import it; change nothing without your yes |
| `docs/` | Project state, ADRs, earlier sprint reports, and this folder | The lead keeps `docs/sprint4/` and the branch note current |
| `.claude/agents/` | The 11 build subagents, copied from `prompts/` | Git-ignored, like all of `.claude/` |
| `bin/`, `engine/`, `drivers/`, `frameworks/`, `config/`, `claude/`, `evals/`, `package.json` | Stage B | Created in P0-1 and built in Phases 0 to 3 |
| `~/jarvis` | The test project | Used only through worktrees in `~/jarvis-worktrees/` |

## What is in this folder

| Path | What it is | Who reads it |
| --- | --- | --- |
| `README.md` | This page | The lead, once |
| [`plan.md`](plan.md) | Index of the plan: one line per section, plus a log of changes | The lead, once; the reviewer for audits |
| `plan/` | The plan, one file per section (01, 04 to 12) | Only the agents named in the reading map |
| `reference/` | Research and sources (sections 2, 3 and 13) | Nobody by default. Background for people |
| [`prompts.md`](prompts.md) | Index of the prompts: the roster, the phase order and the reading map | The lead |
| `prompts/` | One prompt per agent | The lead, to create each subagent |
| [`progress.md`](progress.md) | The task board: one row per task | The lead; the reviewer for audits |

## Files the build creates here

The lead and the docs checker add these as the build runs.

| Path | Written by | Holds |
| --- | --- | --- |
| `handoffs/` | Lead | One file per task, the exact message each agent received |
| `plan-checklist.md` | Lead | Every plan requirement and the task that covers it |
| `verified-flags.md` | Docs checker | Claude Code flags, hook fields and file formats, checked against the official docs |
| `known-issues.md` | Lead | Minor review findings, with the task id; nobody fixes them now |
| `archive/` | Lead | The old progress.md, up to 14 December 2026; never edited |
