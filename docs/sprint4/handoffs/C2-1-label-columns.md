Task: classifier v2 step 1: add the v2 decision columns to the label skim, pre-filled for the developer to correct
Phase: 1, classifier v2 (ADR-0010)
Goal: The developer goes through the 65 eval prompts once, correcting the task type and the v2 decisions together. The developer chose (7 December 2026) "Yes, add them first".
Read first:
- docs/decisions/0010.md;
- docs/sprint4/classifier-v2-proposal.md, §3.2 (the output schema), §3.3 (the decision and the slots each workflow may ask) and §4 (labels: "Opus proposes and the developer confirms. 20% are labelled blind");
- the current evals/runs/labels-skim.md (your own file).
You own: evals/prompts.jsonl (git-ignored), evals/runs/labels-skim.md (git-ignored), and evals/replay.ts and evals/replay.test.ts only if `loadPrompts` needs to accept the new field. Touch nothing else.

What to add, per prompt
Put these in a new `v2` object on each row of evals/prompts.jsonl. Keep the existing fields unchanged.
- `workflow`: change, diagnose, question, decide_plan, review or write. Judge each prompt itself; the task type only suggests it (change covers quick_edit, feature, ui_change, api_integration, refactor, migration, tests, data_script and devops_config; diagnose covers bug_fix, debug, performance and security; question covers codebase_question and concept_question; decide_plan covers design_decision and planning; review is code_review; write covers writing and housekeeping).
- `ask`: null, or `{ "slot", "question" }`.
  - The slot must be one the workflow may ask (proposal §3.3):
    - change: value or target;
    - diagnose: symptom, repro or value;
    - question: target, only when two candidates are equally likely;
    - decide_plan: options or value;
    - review: target;
    - write: audience or value.
  - Never done_check or scope.
  - Propose one only when the developer alone knows a fact that would change the work and the repo at that commit can't answer it.
  - The question is at most 160 characters.
- `risk_high`: true or false (auth, payments, data deletion, migrations, production config).
- `second_job`: null, or `{ "task_type", "relation" }`, where relation is after_main, independent or same_brief.
- `continues_previous`: true or false. Decide it from the previous turn in the source session, read locally. Store at most 300 characters of the previous prompt as `previous_excerpt`, in the git-ignored file only.
- `blind`: true on 13 rows (20%), picked at random with a fixed seed and stratified so at least 4 of the 21 bug_fix and feature rows are included. On blind rows, leave every v2 field empty, so the developer fills it from scratch. Their answers measure how much the pre-fills sway the developer.

The skim (evals/runs/labels-skim.md)
- Regenerate it with the same per-row layout, plus one line per v2 field. For example: `v2: workflow diagnose · ask symptom: "<question>" · risk high · second job none · continues no (previous: "<excerpt>")`. On blind rows: `v2: BLIND, fill in workflow, ask, risk, second job, continues`.
- Rewrite the instructions at the top in plain words:
  - for each row, check the task type and the v2 line;
  - reply in chat with only the corrections, as `<id>: <field> = <value>` (fields: task_type, workflow, ask, risk, second_job, continues), or "all fine";
  - fill the blind rows fully;
  - give the allowed values for each field and the ask slots per workflow;
  - the 21 bug_fix and feature rows come first;
  - it takes about 30 minutes.
- Sort the rows: the 21 bug_fix and feature rows first, then the rest by repo.

Done when:
- All 65 rows have a `v2` object; 13 are blind and 52 are pre-filled.
- `loadPrompts` still loads the file.
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass.
- The skim has the new instructions and lines.
- Your reply gives counts only: per workflow; ask (none, then per slot); risk high; second job; continues; blind rows per task type.

Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No claude -p, Haiku or replay run; no worktree. Read transcripts under ~/.claude/projects only for the previous turns of the 65 source sessions, and write nothing there. No git stash. Do not commit. Prompt text and excerpts stay in git-ignored files only; never print or quote a prompt or an excerpt in your reply.

Reply in the reply format: Status, Built, Files changed, Proof (counts only), Not done, Questions, Outside my area.
