Task: P1-4 follow-up: the risk floor must cover a second job too
Phase: 1, Stage B wrapper
Goal: A prompt whose second job is security or migration (or a high-risk change) can run below Opus today, against R5 and checklist 8.8. Fix it in the router so the floor considers both jobs. Also fix one stale README cell. P1-4 is committed (1b72e05); this is a small change on top.
You own: engine/router/ (index.ts, its tests, README.md). Touch nothing else.
Shared types: unchanged. Do not change engine/types.ts.

Context: the pipeline (P1-5, lead, now reviewed) appends one line per route. On a delegate turn with a second job and no side route it adds "Hand the <main type> part to the <agent> subagent." then "Do the <second type> part yourself.", so the main session does the second job. With no side route on any other mode, both jobs stay in one brief on `session_model`.

Lead decisions
- Take the reviewer's fix: in `pickTier`, the floor is the higher of the main job's floor and, when there is a second type, the second job's floor computed from that type and its own output kind (from rules.json, as the classifier uses it). The existing switch and new_session rules then lift the session to Opus, and the second job stays in one brief, as E27 already describes.
- Add an E-case (E38) for this shape: a low-tier main job (housekeeping or a codebase question) with a security or migration second job, on no session, a Haiku session and a Sonnet session. Expected: the session goes to Opus (new_session or switch, with `ask` when the re-read passes `ask_above_tokens`, as E8), no side route, one brief. Test every main type × {security, migration} × session {none, haiku, sonnet} as the reviewer did: none may leave session_model below Opus.
- A delegate route must not survive this lift: if the floor puts the session on Opus, the main job is not handed to the Haiku helper or Sonnet scout while the second job needs Opus. Confirm with a test that the result is not `delegate` in those 36 combinations, or explain in your reply why a delegate shape is still right.
- README line 32: the source of `session.context_tokens` is now "Pipeline, from the last main-session assistant event's usage (input + cache read + cache write); `model_usage` only as a fallback, an upper bound".

The reviewer's finding, word for word

**N1. Medium, router (P1-4), older than this round: a security or migration second job can run below Opus.** This goes against checklist 8.8 and README R5.

- **Where:**
  - `engine/router/index.ts:111-112`: `floorOf` is only applied to the main type and its `output_kind` (`:149`).
  - `splitSide` (`:245`) returns null when the side job's tier is at or above the session's tier. The second job then stays in one brief on the session's lower model. README E27 assumes the main job is already on Opus.
  - The pipeline's new line, "Do the {S} part yourself." (`pipeline.ts:265`), now tells the lower-tier main session to do it.
- **Evidence:** `p15r2/floor.ts` and `floor2.ts`, with my own prompt (a changelog job plus a permissions-check fix; risk=high):
  - housekeeping + security, first turn: `new_session`, session_model haiku, side none. The security part goes in one brief on Haiku.
  - The same on a Sonnet session: delegate to helper, then "Do the security part yourself." on Sonnet. Migration behaves the same.
  - Across all main types × {security, migration} × session {none, haiku, sonnet}, 36 combinations leave the session below Opus with no Opus side route. Examples: codebase_question + security on a Haiku session stays on Haiku; on no session it starts on Sonnet.
- **Smallest fix:** in `pickTier`, take the floor as `higher(floorOf(c, c.task_type, c.output_kind), c.second_type ? floorOf(c, c.second_type, RULES.types[c.second_type].output) : "haiku")`. The existing switch and new_session rules then lift the session to Opus, and the side stays in one brief, as in E27.
- **Also needed:** an E-case and a test for this shape.

**N4. Low, docs:** `engine/router/README.md:32` still gives the source of `session.context_tokens` as "Pipeline, from `model_usage`". It now comes from the last main-session assistant event, with model_usage only as the fallback. Fix: update that cell.

(The reviewer's probes are in the session scratchpad, p15r2/floor.ts and floor2.ts; you may read and run them. They call the pipeline with fakes only.)

Done when: the 36 combinations all give session_model opus (or the highest allowed model with `ask`, per R6) and no delegate of the main job below the floor; every earlier router test passes unchanged; E38 is in the README with its test; README line 32 is updated. ~/.bun/bin/bun test engine/router passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git (tests use made-up prompts). Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
