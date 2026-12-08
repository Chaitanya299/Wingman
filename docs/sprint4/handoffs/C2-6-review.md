Task: review classifier v2 step 6, part A: the held-out sets as built, and the `--heldout` code
Phase: 1, classifier v2 (ADR-0010)
Goal: catch any flaw in how the 142 held-out rows were drawn, pre-filled or blinded while the developer labels them. Later, when `--heldout` runs once per release, it must score each launch target fairly.
Code: uncommitted, in five files, against HEAD `df5cdb8`:
- evals/classifier-eval.ts
- evals/classifier-eval.test.ts
- evals/CONTRACT.md
- evals/extract.ts
- evals/replay.test.ts

Data: git-ignored, in evals/set/heldout.jsonl, evals/set/heldout-context.jsonl, evals/runs/heldout-skim-*.md and the build scripts in evals/runs/heldout-build/. The tasks are handoffs/C2-6-label-sets.md and C2-6a-round2.md.

You own: nothing. Read-only: change no files.

The lead's decision on eval's last question: high-risk keeps all 22 rows, including two sessions that hold 5 and 4 rows. Labels cost the developer more to add later than to drop. The report gives high-risk recall over all 22, and also with at most 3 rows per session.

Check:
1. **The random 50.**
   - The draw is seeded (20261208), uniform over the pool, and made before any row was read.
   - The skip rule for untyped rows is applied in draw order, and the replacements are positions 51 to 54.
   - No dev row, near-duplicate or dev session is in any set.
2. **The targeted sets.**
   - Nothing was found with Wingman's classifier, the gate's rules or a model call.
   - `found_by` matches what the transcript shows, as far as you can check it from the build scripts and counts.
   - 18 of the 22 high-risk rows don't depend on the words.
   - The control set's near-misses are real tasks.
   - The 3-per-session cap holds where the handoff set it.
3. **Blind rows.** In each set, 20% of rows are blind, drawn with a fixed seed. A blind row carries no pre-filled value anywhere: not in heldout.jsonl, not in the skim, and not in any field the scorer reads.
4. **Context.** It is built as `--build-context` builds it, with the same caps, scrub and hashes, and `checkContext` refuses an edit.
5. **`--heldout`.**
   - It refuses while any row is unconfirmed.
   - The run log counts runs.
   - Control precision and recall count the right gate reasons.
   - The per-set lines read each launch target from its own set.
   - rules-only and v1 are shown as not scored.
   - Nothing in it can change the dev-set path: the free arms must stay byte-identical to step 4a's.
6. **Scrub and extraction.**
   - The URL-query rule catches the listed keys in any case and leaves ordinary query strings alone.
   - Interrupt markers are skipped.
   - No dev row's text or hash changed.
7. **Tests** fail when their piece is reverted.
8. **Privacy.**
   - The tracked files hold no prompt, context or question text and no new local path.
   - The skims and data are git-ignored.
   - Nothing writes outside evals/set/ and evals/runs/.

The lead's rerun (8 December 2026):
- `bun run test`: 462 pass, 0 fail.
- tsc: exit 0.
- `--heldout` exits 2, because no row is confirmed yet.
- The diff adds no local paths.

Done when: a verdict (pass or needs changes), then findings by severity, each with file, line and evidence. Mark anything that would make the developer's labels need redoing as **blocking**.

Run:
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `git diff --stat -- prompt-enhancer tools/judge .claude-plugin`

Limits:
- no `claude -p` or model call;
- no write into evals/, and work on copies in your scratchpad;
- no commit;
- keep prompt, context, transcript and question text out of your reply.

Reply: the verdict, the findings, then the commands you ran.
