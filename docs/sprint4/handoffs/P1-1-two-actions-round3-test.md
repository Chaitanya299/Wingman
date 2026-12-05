Task: P1-1 round 3 follow-up: make the long-chain speed test reliable
Phase: 1, Stage B wrapper
Goal: The speed test in classifier.test.ts checks the job regex, not classify()'s older slowness, with wide headroom. Nothing else changes.
Read first: handoffs/P1-1-two-actions-round3-review.md.
You own: engine/classifier/classifier.test.ts only. No code change.
Why: round 3's fixes-only re-review passed; the reviewer's low finding B says the speed test is close to its limit. The lead takes it as a small leftover (the developer's standing "Fix small leftovers", 5 December 2026). The reviewer's finding A (a slash chain with a trailing slash still counts, same as HEAD) and note C (over about 4 MB, opensWithJob returns false) are left as known limits.

The reviewer's finding, word for word

4. **The speed test, as written: not worth keeping.**
   - It is at classifier.test.ts:358-364. Run alone it takes 778 ms against its 1,000 ms limit.
   - Almost all of that is the `classify` call at line 363 on a 5,000-link chain (35 KB), which takes about 680 ms by itself. The two `opensWithJob` calls on 100,000-link chains take 6.5 ms and 60 ms.
   - `classify` time grows with the square of the length, the same as before this change, and outside the job regex: 1,000 links 36 ms, 2,500 links 170 ms, 5,000 links 680 ms, 10,000 links 2.6 s.
   - So the 1 s limit mostly measures that older slowness, with about 1.3x headroom. A busy machine could fail it while the regex is fine.
   - Smallest fix: keep the two `opensWithJob` lines, which would catch a regex blow-up. Drop line 363 or cut it to about 500 links (about 10 ms). The test then runs in about 70 ms with more than 10x headroom.

B. **The speed test at classifier.test.ts:363-364 is close to its limit.** Evidence and fix are under check 4.

The lead's decision: the reviewer's smallest fix. Keep the two `opensWithJob` lines; cut the `classify` call to about 500 links (keep it, so a chain through classify() is still exercised).

Done when: `bun test engine/classifier -t "long slash chain"` runs well under the limit (report the time), `bun test engine/classifier engine/gate` and the full `bun run test` pass, `tsc` clean.
Run: ~/.bun/bin/bun test engine/classifier -t "long slash chain"; ~/.bun/bin/bun test engine/classifier engine/gate; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p or Haiku call, no worktree. Do not write to ~/.wingman. No git stash. Do not commit. Never print or quote a prompt from evals/prompts.jsonl.
Reply: the line you changed, the test time before and after, and the results.
