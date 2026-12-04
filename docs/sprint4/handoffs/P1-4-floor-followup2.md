Task: P1-4 follow-up 2: document the question-plus-security lift, and name the gap in a mid-task E20 reason
Phase: 1, Stage B wrapper
Goal: Close the two items the floor-fix review left. The floor fix passed review and is committed; this is a small change on top.
You own: engine/router/ (index.ts, router.test.ts, README.md). Touch nothing else.
Shared types: unchanged.

Lead decisions
- R1: accept the behaviour; it costs more but errs on the safe side. A second type of security or migration means the classifier (rules or Haiku) read the prompt as also asking for that work, and the router cannot tell a real fix from a question about it. Write this in the README: E22 gets a note that it covers a question with no second type, and E38 gets a row "a codebase or concept question whose second type is security or migration: Opus, because of the second job; a Haiku pick can set that second type". Add one test for that row. No code change for R1.
- R2: take the reviewer's fix, so a forced mid-task switch that cannot reach the floor (R6) gives the R6 reason that names the gap, as E20 says. Add a test: allowed models haiku and sonnet only, a Haiku session, housekeeping plus migration: `ask` true and a reason that names the missing tier.

The reviewer's findings, word for word

**R1. Needs your decision (cost only, safe side): a question can now be lifted to Opus by its second type alone, which contradicts README E22.**
- Where: `index.ts:154` computes the second job's floor from `RULES.types[second].output`. For both security and migration that is `code_change`, so it never looks at what the prompt actually asks for.
- Evidence, from `p15r2/floor3.ts` and `e22mid.ts`:
  - A codebase or concept question with second type security on a first turn goes to Opus with "the security part stays on Opus or above". Without the second type it goes to Sonnet.
  - Mid-task on Sonnet, it switches to Opus. It asks only above `ask_above_tokens` (100,000); at 30k it switches without asking.
  - Afterwards the task stays on Opus: the next plain question is delegated to the scout from an Opus session.
- Rules alone did not trigger this on the eval set. A Haiku pick can, because its type list puts "auth, secrets, permissions" under security.
- Your options:
  - Accept it and say so in E22 and E38.
  - Or skip the second job's floor when the main job's output is `answer`. That would bring back the N1 case "codebase question plus a real security fix" on Sonnet.

**R2. Low, existed before this change: a mid-task E20 reason does not name the gap.**
- Evidence (`paths.ts`): allowed models haiku and sonnet only, Haiku session, housekeeping plus migration. The result is "Switch to Sonnet: the migration part stays on Opus or above; re-reads ~30k tokens", with `ask: true`.
- README E20 says the reason names the gap.
- Cause: the forced path at `index.ts:216` uses `p.floorWhy`, while `p.why` holds the R6 text. Main-job floors already worked this way; the diff only replaced the literal.
- Smallest fix: `rank(cur) < rank(p.floor) ? (p.ask ? p.why : p.floorWhy)`.

(The reviewer's probes are in the session scratchpad, p15r2/paths.ts, floor3.ts and e22mid.ts; you may read and run them.)

Done when: the R2 test shows the gap named; the R1 row and test are in; every earlier router test passes unchanged except any that asserted the old R2 reason text (name it in your reply). ~/.bun/bin/bun test engine/router passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git. Do not use git stash or any command that changes files outside engine/router/ (other agents' work is uncommitted in the tree). Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
