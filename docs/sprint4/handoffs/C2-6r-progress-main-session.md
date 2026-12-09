Task: never hand a `progress` job to a subagent (ADR-0012)
Phase: 1, classifier v2 (ADR-0010, ADR-0011, ADR-0012)
Goal: a status question stays in the main session, as the main job or as a second job. Read docs/decisions/0012.md first.

You own: engine/router/.

Why: the review of handoffs/C2-6q-progress-to-question.md (handoffs/C2-6q-review.md) passed, with this low finding, word for word:
> 1. **Low (only matters once `progress` is measured reliable): `progress` gets the scout's delegation, but the scout is built for code search.**
>    - Where: engine/router/index.ts:107 (`ONE_OFF`), :128 (an "answer" output goes to the scout), :232 (R10). The scout's file, claude/agents/scout.md:3-4, describes it as "Read-only codebase search" with tools Read, Grep, Glob.
>    - The problem: under R10, a mid-task status question ("where are we") goes to a fresh scout. The scout has none of the task's conversation, and with no Bash it can't run `git log` to read history. ADR-0011 says these answers "come from notes and history, not from reading code". The main session holds exactly that context.
>    - R11 sends a `progress` second job to the scout too, through `agentFor`, whether or not the type is in `ONE_OFF`.
>    - Today: no effect. `reliable_types = []` keeps `task_type` null, and R10 needs a type.

The developer chose to keep status questions in the main session ("ok keep it to main", 9 December 2026). That is recorded in ADR-0012.

Changes:
1. **Code:**
   - Take `"progress"` out of `ONE_OFF`, so R10 never delegates it.
   - Make R11 never send a `progress` second job to a subagent: it stays in one brief, the way an undelegable side job does today.
   - Put the R11 guard in the smallest correct place, such as `agentFor` returning null for `progress`. Say where you put it and why.
2. **Test:** keep "progress routes like codebase_question" over the same combinations, but every delegation must now differ in one way:
   - where `codebase_question` gets a `delegate_to` or a side route to a subagent, `progress` gets none and stays in the main session;
   - everything else (model, effort, floor, mode, reasons apart from the type name) stays equal.
   - Add a check that `progress` is never delegated as either job.
   - E38 stays at 756.
3. **README.md:**
   - In R10, take the status question back out of the one-off list.
   - Add one sentence to R10 and R11: "`progress` (a status question) is never delegated (ADR-0012)".
   - Change nothing else.

Done when:
- `bun test engine/router` passes, and `bunx tsc --noEmit -p .` is clean;
- removing either guard makes a test fail. Say which test;
- you report the diff against HEAD in lines per file.

Don't touch anything outside engine/router/. No paid or live call. Commit nothing.
