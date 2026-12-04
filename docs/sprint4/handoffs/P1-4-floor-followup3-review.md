Task: re-review P1-4 follow-up 2 (round 2): R3 and the duplicate E38
Phase: 1, Stage B wrapper
Goal: Check the router agent's round-2 change against handoffs/P1-4-floor-followup3.md (your R3 and note word for word, the lead's decisions), and give a verdict for follow-up 2 as a whole.
Code: `git diff -- engine/router/` on top of 647feb5 (follow-up 2 and this round together; both uncommitted).
You own: nothing. Read-only: change no files.

What changed this round, per the router agent:
- R3: when the session's own model is no longer allowed and the floor is out of reach, the reason keeps "{model} is no longer allowed" and adds the R6 text naming the gap (your one-liner). Example: "Switch to Sonnet: Opus is no longer allowed; no allowed model at Opus or above; re-reads ~30k tokens." with `ask: true`. README E21 says the reason gives both facts. New test row for the E21 shape with risky work.
- The second E38 row is now E39; E22's pointer and the test name follow.
- Your rdiff.ts, rerun by the agent: no below-floor decision without the gap named; against the committed router, reason text changes only.

Lead's rerun (5 December 2026): `bun test engine/router` 81 pass; full suite 371 pass; tsc clean; README has one E38 and one E39 row ID.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence.
Run: ~/.bun/bin/bun test engine/router; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; your p12f2/rdiff.ts.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run, make no worktree, do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.
