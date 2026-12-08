Task: fixes-only re-review of classifier v2 step 4, round 2
Phase: 1, Stage B wrapper
Goal: check that round 2 fixes the whole-step review's findings (your report on handoffs/C2-4-review.md) as decided below, and that nothing else changed.
Code: still uncommitted. Compare the working tree with your round-1 scratch copy of engine/ (scratchpad c24/m/, which matched engine/ at your review).
Changed since then:
- engine/ui/session.ts and ui.test.ts;
- engine/pipeline.ts and pipeline.test.ts;
- engine/types.ts;
- engine/router/index.ts, README.md and router.test.ts (router agent, handoffs/C2-4-round2-router.md);
- engine/classifier/index.ts and classifier.test.ts (gate-classifier, handoffs/C2-4-round2-classifier.md).
You own: nothing. Read-only: change no files.

What each finding got:
1. **Skipped question sent raw.**
   - session.ts keeps an empty answer's key, so the rewriter does not ask again and drops the empty line. The turn is routed, floored and logged.
   - The fallback that re-prepared raw is gone. If an Ask still came back, which can't happen now, it says "not sent".
   - Test: a session on Sonnet, then a payments prompt whose question is skipped. It goes to Opus as typed, reason "as typed", with a call and a route.
2. **`wingman run` re-prepared raw.** runOnce now re-prepares with `classified`, `call` and an empty answer per question. Test: reason "as typed", unanswered listed, event with classifier_call ok and route Opus.
3. **"pass" dropped a risky type's floor.**
   - Not the fold the reviewer proposed. Folding into `risk_high` counts only where the main output is a change, so a question with a security or migration second job (E22, E38) would lose its floor.
   - Instead, the router has `RouteInput.words_only`: no R10 delegation and no R11 side route, with tiers and floors unchanged. It reports `words_only: false` identical to a missing flag over every row.
   - The pipeline's `routeView()` replaces `routedAs()`. It keeps both types and sets `words_only` for "pass", long prompts and "unknown". keepModel uses the same view.
   - Test: a prompt whose own words set the domain to frontend, so only the security type sets the floor. Under "pass" and "brief" it goes to Opus with Sonnet asked for, and keepModel(sonnet) is null. The lead checked that the test fails with the old type-dropping put back.
4. **Floor only for change outputs.** No change: it matches proposal §3.3 step 5 and E22. Noted for step 5's eval: score the floor that was applied, not only `risk_high`.
5. **modelInput's facts cap.**
   - gate-classifier cuts each file and symbol to `MAX_ITEM = 120`.
   - The tag escape's lookahead is now `(?![\w-])`, so an item cut right after `</facts` stays escaped.
   - Two tests. CLASSIFIER_VERSION is unchanged (4decad62dbc9).
   - Lead: the remaining worst case, about 17,500 characters from JSON escaping control characters, is a fixed ceiling and is accepted. Backticked symbols keep their control characters.
6. **Test gaps.**
   - M5: a security-domain prompt after a failed call, with Sonnet asked for, goes to Opus.
   - M36: a secret typed in an answer leaves no text in the log and no `previous_prompt`.
   - M11: a usable reading with `is_error` missing, or a non-success subtype, is "error".
   - M3: now covered by finding 3's test.
7. **Dead v1 pieces.** `ask_one_question` and `MissingFact` are removed from types.ts, and the `reason` doc lists today's reasons.
8. **Plan differences.**
   - The split gate: session.ts has `AUTO_SPLIT = false`, per ADR-0010 ("offered on the review screen; runs automatically only after the replay shows splitting helps"). Automatic mode and `wingman run` merge a second job with `mergeJobs()`; the review screen still shows and sends the split. Test covers all three.
   - New-task detection after a failed call is with the developer and not part of this re-review.
   - The CLI version in the log, test_command_known, and pointers and checks in Phase 1 are recorded with no change: the ADR's logging list governs; pointers arrive in P2-1.
9. **Commit.** Files are added by name; the .DS_Store files and docs/prompt-enhancer-plan.md stay untracked.

Lead's rerun (8 December 2026):
- `bun run test`: 445 pass, 0 fail.
- tsc: exit 0.
- Eval tests: 52 pass.
- Per part: gate and classifier 139, router 109, rewriter and frameworks 45.
- No eval prompt has a 30-character window in any changed or new file, and the diff has no local paths.

Done when: a verdict (pass or needs changes) per finding, then anything new with file, line and evidence. Check in particular:
- with `words_only` missing or false, routing is byte for byte round 1's;
- a merged split in automatic mode or `run` has the right lines, including "Do the X part yourself." after a delegate;
- an empty answer never adds a `slot:` line and never re-asks;
- the new escape lookahead lets no own tag through, opening or closing, at any case or cut point;
- the new tests fail with their fix reverted.

Run:
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `git diff --stat -- prompt-enhancer tools/judge .claude-plugin`

Limits:
- as in handoffs/C2-4-review.md: no `claude -p` run, no worktree, no replay or live eval, no commit;
- leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged;
- keep eval prompt text out of your reply.

Reply: the verdict per finding, anything new with evidence, then the commands you ran.
