Task: classifier v2 step 1, follow-up: pre-fill the 13 blind rows for the developer to confirm
Phase: 1, classifier v2 (ADR-0010)
Goal: Every eval prompt gets confirmed v2 labels before step 2 measures Haiku. On 7 December 2026 the developer replied "all fine" to the skim, so the 52 pre-filled rows and every task type are confirmed as they are. For the 13 blind rows the developer chose "Pre-fill them too", which drops the check of how much pre-fills sway the labels.
Read first:
- docs/sprint4/handoffs/C2-1-label-columns.md: the field rules, the allowed ask slots per workflow, and the 160-character limit for ask questions;
- your own evals/runs/labels-skim.md.
You own: evals/prompts.jsonl (git-ignored) and evals/runs/labels-skim.md (git-ignored). Touch nothing else.

What to do
- On the 13 rows with `v2.blind: true`, fill in workflow, ask, risk_high, second_job and continues_previous by the same rules as the other 52, then set `blind` to false. Keep `previous_excerpt` as it is.
- Leave the 52 confirmed rows and every task_type unchanged.
- Regenerate the skim:
  - put the 13 newly filled rows first, each marked `NEW`, followed by the 52 confirmed rows;
  - at the top, say in plain words: check only the 13 NEW rows (about 5 minutes); reply in chat with `<id>: <field> = <value>` corrections, or "all fine"; the other 52 are already confirmed;
  - keep the allowed values for each field and the ask slots per workflow.

Done when:
- All 65 rows are pre-filled and none is blind.
- The 52 confirmed rows are unchanged; compare against a copy taken before you start.
- `loadPrompts` still loads the file.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- The skim shows the 13 NEW rows first.
- Your reply gives counts for the 13 rows only: per workflow; ask (none, then per slot); risk high; second job; continues.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p, Haiku or replay run; no worktree. No git stash. Do not commit. Prompt text and excerpts stay in git-ignored files only; never print or quote a prompt or an excerpt in your reply.

Reply in the reply format: Status, Built, Files changed, Proof (counts only), Not done, Questions, Outside my area.
