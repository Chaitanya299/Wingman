> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 7. Context manager

The context manager keeps the main conversation small and accurate, because Claude Code's output gets worse as the window fills and every token in it is re-sent on each request. It works on five layers, from files that load every session to state that lives outside the window.

### The five layers

| Layer | What is in it | When it loads | What we control |
| --- | --- | --- | --- |
| 1. Always loaded | CLAUDE.md, unscoped rules, the first 200 lines or 25 KB of auto memory, skill descriptions, MCP tool names | Session start; every request pays for it | A lint command that flags length, duplication and content better moved to a skill or a path-scoped rule |
| 2. On demand | Path-scoped rules, nested CLAUDE.md files, skill bodies | When Claude touches matching files or a skill runs | Generating path-scoped rules; keeping key skill instructions at the top |
| 3. Per prompt | The task brief | Each enhanced prompt; stays until compaction | Size budget; pointers only; pass-through for clear prompts |
| 4. Conversation | File reads, tool output, Claude's replies | As Claude works | Trimming noisy tool output; delegating heavy reads; suggesting a clear or compact |
| 5. Outside the window | Session ledger, spec and plan files, the decision log | Read back only when needed | Writing and re-injecting it at the right moments |

The documented targets behind layer 1 and 2: CLAUDE.md under 200 lines, a skill's `description` and `when_to_use` together capped at 1,536 characters in the listing, and a skill body under 500 lines ([memory](https://code.claude.com/docs/en/memory), [skills](https://code.claude.com/docs/en/skills)).

### Lifecycle: which hook does what

```mermaid
flowchart LR
    SS["SessionStart hook<br/>re-inject ledger"] --> PE["wingman, each turn<br/>send rewritten prompt"]
    PE --> PT["PreToolUse hook<br/>trim noisy output"]
    PT --> SA["SubagentStart hook<br/>pass needed context"]
    SA --> ST["Stop hook<br/>update ledger, run check"]
    ST --> PE
    ST --> PC["PreCompact hook<br/>say what to keep"]
    PC --> PO["PostCompact hook<br/>save the summary"]
    PO --> SS
```

| Step | What the context manager does | Documented behaviour it relies on |
| --- | --- | --- |
| `wingman`, before each turn | Adds the brief with up to five pointers. Opens a fresh session with a ledger summary when a new task starts | The entry point composes the message and holds the session id |
| SessionStart hook | Re-injects the ledger essentials after a compaction | Its context is added to the session; it reports whether the session is new, resumed, cleared or compacted |
| PreToolUse hook on Bash | Rewrites test and log commands to keep only the useful tail | A hook may replace a tool's input; Anthropic's cost guide shows this exact pattern for test output |
| SubagentStart hook | Gives a subagent the goal and constraints it would otherwise lack | Subagents do not receive the conversation history |
| Stop hook | Appends decisions, changed files and check commands to the ledger; can require the check to pass | A stop hook may block the turn from ending |
| PreCompact hook | Prints what the summary must keep: changed files, check commands, open decisions | Its output is used as instructions for the compaction summary |
| PostCompact hook | Saves the generated summary into the ledger | The hook receives the summary text |

Documented limits: `additionalContext` over 10,000 characters is saved to a file and Claude sees only the path and a 2,000-character preview, so the ledger re-injection stays under 10,000 characters. PreCompact stdout is cut at 10,000 characters. PreToolUse can replace a tool's input, not its result. PostCompact receives `compact_summary` and has no decision control. SubagentStart can only add `additionalContext`.

Headless runs load a project's hooks unless bare mode is used, so these hooks work in Stage B as they are. In `-p`, an async hook still running when the run ends is killed (outcome `cancelled`), so the Stop hook writes the ledger synchronously; an append is fast. The same holds for the project's own hooks. Jarvis already runs voice hooks on Stop and a progress ticker on every tool call (Section 9). Wingman's hooks are added beside them, in a Jarvis worktree, and must not depend on running first or alone.

### The session ledger

The ledger is a small Markdown file per session, kept outside the context window and out of git, because it holds the developer's goals and decisions in their own words (Section 9, Safety details). It is Anthropic's structured-notes technique applied to Claude Code. It holds five things: the current goal, decisions made and why, files changed, the commands that verify the work, and open questions.

The ledger pays off in three situations. After compaction, it restores details the summary dropped. After a `/clear`, it lets the developer start fresh without re-explaining. After two failed corrections, it supplies what was learned for a better first prompt in a new session.

### Pointers, not an embedding index

Version 1 finds pointers with fast text search and git, not a vector database. For each prompt it looks up the named symbols and words, recent commits that touched matching files, and the project's test commands. It returns at most five paths.

This follows how Claude Code itself works. Anthropic's context engineering article explains that Claude Code loads CLAUDE.md up front and finds everything else at run time, which avoids stale indexes. An embedding index can be added later if the evaluation shows pointer misses.

### Context pressure rules

`wingman` holds the session, so it can act on most of these signals itself after a one-key confirmation. Starting fresh is simply a new session that opens with the ledger summary. Compaction stays with Claude Code, guided by the pre-compact hook.

| Signal | What the entry point offers | Reason |
| --- | --- | --- |
| New prompt is unrelated to the session so far | Clear and start a new session | Stale context costs tokens on every later message |
| Second correction on the same issue | Clear, then reuse the improved prompt the ledger suggests | Failed attempts clutter the context |
| Context is filling and the task just ended | Continue in a new session that opens with the ledger summary | A fresh session re-reads nothing and carries only what matters |
| Prompt asks to investigate broadly | Delegate the reading to a scout subagent (the built-in Explore is turned off, Section 9) | The file reads stay out of the main window |
| Large feature with open questions | Interview, write a spec file, implement in a fresh session | The new session starts with clean context and a written spec |

### Protecting the prompt cache

Claude Code caches the unchanged start of every request, and the cached part is billed at a lower rate. The entry point must never break that by accident. Section 8 covers the one deliberate exception, a priced model switch. These rules come from the [prompt caching page](https://code.claude.com/docs/en/prompt-caching).

| Safe mid-session | Breaks the cache mid-session |
| --- | --- |
| Adding context to a prompt | Switching the main model |
| Invoking a skill | A skill that sets a different model for its turn |
| Spawning a subagent | Entering or leaving plan mode under the `opusplan` setting |
| Changing effort on current models with an API key or subscription | Connecting an MCP server when tool search is off |
| Rewinding to an earlier turn | Compacting (expected, so do it at a task boundary) |

Stage B starts a new process for every turn, but the cache lives on Anthropic's servers, not in the process. A resumed session reads its unchanged prefix from the cache as long as the model is the same and the gap is inside the cache lifetime. On a Claude plan, within its included usage, that lifetime is one hour for the main conversation. An ordinary pause between turns does not lose the cache.
