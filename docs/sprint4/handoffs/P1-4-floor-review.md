Task: review the P1-4 follow-up: the risk floor covers a second job
Phase: 1, Stage B wrapper
Goal: Check the router agent's fix for your round-2 N1 against handoffs/P1-4-floor-followup.md (the task, the lead's decisions and your finding word for word), and give a verdict.
Code: `git diff -- engine/router/` (on top of 1b72e05, reviewed).
You own: nothing. Read-only: change no files.

What changed, per the router agent:
- `pickTier` takes the higher of the main job's floor and the second job's (from its own type and output kind in `RULES.types`). The existing rules then lift the session: `new_session` on a first turn, `switch` mid-task (with `ask` above the re-read threshold, as E8). `splitSide` sees an Opus side job on an Opus session and returns null, so both jobs stay in one brief (E27).
- When the second job lifts the floor, the reason says so ("the security part stays on Opus or above"); mid-task switches and requests below the floor use the same wording.
- No delegate below the floor: on a first turn or a Haiku or Sonnet session the result is `new_session` or `switch`; on an Opus session the turn stays; on a Fable session the helper and scout pins do not match the Opus route, so it stays.
- E38 in the README (five rows: first turn; Haiku session switches without ask; long Sonnet session switches with ask; Opus session stays, no helper hand-off; no allowed model at Opus gives Sonnet with ask, R6). R5's text names both jobs. README line 32 (context_tokens source) updated.
- A combination test: every main type × {security, migration} × risk {low, high} × session {none, haiku, sonnet}, 228 cases: session_model opus, mode new_session or switch, no side route. Every earlier router test unchanged.
- Your probes p15r2/floor.ts and floor2.ts, rerun by the agent: 0 combinations below Opus.

Lead's rerun (5 December 2026): `bun test engine/router` 78 pass; full suite 365 pass, 0 fail; tsc clean.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence, most serious first. Check in particular:
1. Does the lift reach the floor from every path: a requested lower model (E14), allowed_models without Opus (R6, E19 and E20), a Fable session, a delegate-shaped main job, a question main job (E22: does a security second job that is itself only a question still get no floor)?
2. Does any earlier E-case change its result (E25 to E37 especially)?
3. Can the second job's floor lift a prompt whose second_type came from Haiku (decided_by "haiku") in a way the rules alone would not, and is that acceptable?
4. Does the pipeline's appended text stay right for the new shapes (run your f2.ts again)?
Run: ~/.bun/bin/bun test engine/router; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may write throwaway scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run, make no worktree, do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
