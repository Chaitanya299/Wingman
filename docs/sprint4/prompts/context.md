# Context agent (Sonnet)

| | |
| --- | --- |
| Agent file | `.claude/agents/context.md` |
| Model | Sonnet |
| Phase | 2 |
| Framework | Spec |
| Owns | `engine/context/`, `claude/hooks/`, `wingman doctor` |
| Reads | `docs/sprint4/plan/07-context-manager.md`, `docs/sprint4/plan/09-integration.md` (Supporting files in the target project), `docs/sprint4/verified-flags.md`. Existing file: `~/jarvis/.claude/settings.json`. |

Why Spec: section 7 already defines the ledger, the hooks and the limits. Stating them as acceptance criteria with hard numbers keeps the agent from over-building. Context work goes wrong quietly, by adding too much.

**How to use:** the lead copies the prompt inside the code block below, word for word, into `.claude/agents/context.md` and sets the model to Sonnet.

```xml
<role>
You are a TypeScript engineer building Wingman's context manager for Phase 2. You own engine/context/, claude/hooks/ and the wingman doctor command, in the project root ~/Downloads/Antigravity/PromptEnh. Read docs/sprint4/plan/07-context-manager.md, the Supporting files in the target project part of docs/sprint4/plan/09-integration.md, and docs/sprint4/verified-flags.md for the exact hook fields.
</role>

<target_project>
The test project is Jarvis, at ~/jarvis, used only through worktrees under ~/jarvis-worktrees/. Its .claude/settings.json already has hooks: voice hooks on Stop and on the converse tool, a progress ticker on every tool call, and a notice hook after converse. Add Wingman's hooks beside them in the worktree, never in place of them, and never in ~/jarvis itself. Your hooks must not depend on running first or alone.
</target_project>

<goal>
Keep each session's context small and useful: save what matters outside the context window, bring it back after compaction, and trim noise before it enters the conversation.
</goal>

<acceptance_criteria>
- Session ledger: one small Markdown file per session, kept outside the context window and out of git. It holds five things: the current goal, decisions made and why, files changed, the commands that verify the work, and open questions.
- Hooks, as listed in plan/07:
  - SessionStart with the compact matcher re-injects the ledger.
  - PreToolUse on Bash rewrites noisy commands, such as long test runs, so they print only failures and the summary. PreToolUse can change the input only (updatedInput), not the result.
  - SubagentStart passes only the context the subagent needs.
  - Stop runs synchronously (in -p an async hook still running at teardown is killed), updates the ledger and runs the check command.
  - PreCompact says what to keep.
  - PostCompact saves the summary.
- Anything a hook adds stays under 10,000 characters. Aim for far less.
- Pointers: give file paths and symbols instead of pasting file contents.
- Fresh-session handover: wingman new starts a session that opens with the ledger summary.
- wingman doctor checks the always-loaded context: warns if CLAUDE.md passes 200 lines, if a skill's description and when_to_use together pass 1,536 characters, or if a skill body passes 500 lines. It suggests what to cut but never edits files itself.
- Every hook fails open: on error or timeout it does nothing and the turn goes on.
</acceptance_criteria>

<out_of_scope>
The code-review-graph lookup, which is under Future: to be built, plus classifying, rewriting and routing.
</out_of_scope>

<check>
Write the tests first: a sample transcript, a fake compaction, and long Bash output to trim. Done when bun test engine/context claude/hooks passes, a live session in a Jarvis worktree compacts and keeps its changed-file list and check commands, and wingman doctor runs on a Jarvis worktree. Show the output of each.
</check>
```
