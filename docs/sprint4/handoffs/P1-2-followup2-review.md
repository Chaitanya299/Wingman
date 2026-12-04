Task: review P1-2 follow-up 3: a role-only brief after size drops, and answers in the guard's fallback
Phase: 1, Stage B wrapper
Goal: Check the framework agent's change against handoffs/P1-2-followup2.md (the task, the lead's decisions and the brief-cap reviewer's two findings word for word), and give a verdict.
Code: `git diff -- engine/rewriter.ts engine/rewriter.test.ts` (on top of b15d92e, the reviewed brief cap). 6 lines added, 5 removed in rewriter.ts; two new tests.
You own: nothing. Read-only: change no files.

What changed, per the framework agent:
- One helper, `fallback(reason)`, inside `rewrite()`: `send` with the prompt as typed, then one `<slot>: <answer>` line per non-empty answer (trimmed); with no answers, the prompt alone. The guard fallback and the size fallback both use it.
- The guard fallback is `fallback(\`guard: ${bad}\`)`; the reason text is unchanged.
- After the size drops: `text.length > MAX_BRIEF_CHARS || !added.some((a) => a.tag !== "role")` gives `fallback(SIZE)`.
- "Nothing to add" before the role still returns the bare prompt; per the agent, it is reachable only with no answers.
- Tests: RISEN and Spec full rewrites left with only the role give exactly the size `send`; a guard failure with two answers gives the prompt then both answer lines with reason `guard: added-fix`, and with none the prompt as typed. Both fail against b15d92e (checked by the agent) and pass now. No earlier test changed.

Lead's rerun (5 December 2026): `bun test frameworks engine/rewriter` 75 pass; full suite 367 pass; tsc clean.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence. Check in particular:
1. Is "nothing to add" truly unreachable with answers present (an answer that becomes no piece, every answer dropped as empty)?
2. Can a guard failure be caused by an answer's own text, so that sending the answers repeats what the guard refused? If so, is that acceptable given the answers are the developer's own words?
3. Answer order and trimming: stable, and does a multi-line answer stay one entry?
4. The pipeline's mapping, now changed by the lead (your round-2 P2): `git diff -- engine/pipeline.ts engine/pipeline.test.ts` on top of a3d6250. `sendReason()` maps a rewriter `send` whose reason starts `size:` to "brief too long", `guard:` to "rewrite refused", anything else to "already clear"; `Ready.reason` gains "rewrite refused"; one test. Your P1 (the delegate and side lines can push the sent text a little over 4,000): the lead's decision is that the cap covers the rewriter's text and the routing lines add at most about 150 characters; recorded in a `ponytail:` comment, no code. Check that no other rewriter `send` reason is now mislabelled.
Run: ~/.bun/bin/bun test frameworks engine/rewriter; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; git diff --stat -- prompt-enhancer tools/judge. You may reuse your briefcap/ scripts in the session scratchpad.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run, make no worktree, do not run evals/replay.ts. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not commit. Do not use git stash or any command that changes the working tree (other agents' work is uncommitted there). Keep prompt text out of your reply.
Reply: the verdict, findings with evidence, then the commands you ran.

Also in this review: P1-4 follow-up 2 (the router agent; your round-2 R1 and R2)
Handoff: handoffs/P1-4-floor-followup2.md (the lead's decisions and your findings word for word). Code: `git diff -- engine/router/` on top of 647feb5.
- R1 accepted by the lead, no code: README E22 now covers a question with no second type; E38 gains a row for a codebase or concept question whose second type is security or migration (Opus, because of the second job; a Haiku pick can set it); one test (concept question + security, first turn: new_session on Opus, no side route).
- R2: your one-liner in the forced branch of `placeMain`, so a forced mid-task switch that cannot reach the floor gives the R6 reason naming the gap; README E20 says so; one test. No earlier test asserted the old text.
- Lead's rerun: `bun test engine/router` 80 pass; full suite 370 pass; tsc clean.
Check: the E20 reason on every forced path (first turn, mid-task, a request below the floor), and that no earlier E-case result changed.
Reply: a separate verdict for this part.
