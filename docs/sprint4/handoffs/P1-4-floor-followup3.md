Task: P1-4 follow-up 2, round 2: one more forced-switch reason, and a duplicate E38
Phase: 1, Stage B wrapper
Goal: Close the review's R3 and the duplicate edge-case ID. Your follow-up 2 (handoffs/P1-4-floor-followup2.md) is uncommitted in the tree; this goes on top of it, and the lead commits both together after the review.
You own: engine/router/ (index.ts, router.test.ts, README.md). Touch nothing else.
Shared types: unchanged.

Lead decisions
- R3: take the reviewer's fix: when the session's own model is no longer allowed and the floor is out of reach, the reason keeps "{model} is no longer allowed" and adds the R6 text that names the gap. Add a test for the E21 shape with risky work (allowed models haiku and sonnet, an Opus session): `ask` true and both facts in the reason.
- The duplicate ID: renumber the second E38 row (the question with a security or migration second type) to E39, and update any test name or comment that refers to it.

The reviewer's finding, word for word

**R3 (low): one forced mid-task path still does not name the gap.**
- Where: `engine/router/index.ts:212`. When the session's own model has been removed from `allowed_models` (the E21 shape) and the floor is out of reach, the first branch wins with "{model} is no longer allowed".
- Evidence (`p12f2/rdiff.ts`): with risky work and allowed models haiku and sonnet, or sonnet only, an Opus, Fable or Haiku session gives "Switch to Sonnet: Opus is no longer allowed; re-reads ~30k tokens." with `ask: true`. 20 shapes × 3 context sizes = 60 decisions, and none says that Sonnet is below the risk floor.
- This was already so before this change. README E20 now says "also on a forced mid-task switch", and this is one.
- Smallest fix: ``!cfg.allowed_models.includes(cur) ? `${Name(cur)} is no longer allowed${p.ask ? `; ${p.why}` : ""}` : …``

**Note:** README now has two rows with the ID E38 (`engine/router/README.md`, the last two rows). Any reference to "E38" is now ambiguous.

(The reviewer's probe is in the session scratchpad at p12f2/rdiff.ts; you may read and run it.)

Done when: the R3 test passes and the reviewer's rdiff shapes all name the gap; one E38 and one E39 in the README; every earlier router test passes unchanged. ~/.bun/bin/bun test engine/router passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not use git stash or any command that changes files outside engine/router/. Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
