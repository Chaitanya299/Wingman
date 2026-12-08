Task: classifier v2 step 5, part A, round 2: the review's low findings, before the paid run
Phase: 1, classifier v2 (ADR-0010)
Goal: close the review's findings 1, 2, 3, 4 and 6, so the live run measures, labels and prints the right things.
The review (handoffs/C2-5-review.md) passed, with nothing blocking. Its findings follow word for word, with the repo's absolute path shortened to repo-relative.

You own: evals/classifier-eval.ts, evals/classifier-eval.test.ts and evals/CONTRACT.md. Touch nothing else.

> **1. An Ask's floor comes from a hand-copied `route()` call, and one of its arguments is not pinned by any test.**
> - **Where:** `evals/classifier-eval.ts:198` re-creates the route call that `prepare()` makes once a question is answered.
> - **Today it matches `prepare()`:** a first turn, `new_task` true, 0 context tokens, Haiku asked for.
> - **Test gap:** changing that copy to `requested: null` makes no test fail. The Ask test uses a risky change, which gets Opus either way.
> - **Fix:** don't copy the call. Re-run `prepare()` with the Ask's `classified` and `call` and an empty answer per slot, as `runOnce` now does, and take its decision. That makes no extra model call.
>
> **2. The summary does not say what v2's type is.** The fine type, second job and "continues" lines score the model's own reading. `combine()` keeps no type, so this is the right thing to score, and CONTRACT.md says so. But the generated summary and combined.md use the same "fine type" wording for every arm.
> - Fix: one line in the v2 section saying these three come from the model's reading.
>
> **3. The command-line output prints absolute local paths.**
> - **Where:** `classifier-eval.ts:482`, `:497` and `:501` (the "-> path" lines), and the refusals at `:478`, `:485` and `:489`.
> - **Evidence:** I ran `--v2` with a fake classifier into my scratchpad. The rows, calls, summary and combined.md files hold no prompt, transcript or reply text and no home path. The CLI output does hold a local path: its last line names the output folder. That line was also the only place where a 30-character run of any prompt or reply turned up, because one prompt and one reply quote that folder's path.
> - With the default `--out`, the line names the repo folder under the home folder.
> - Fix: print paths relative to the repo.
>
> **4. Test gaps.** I made 22 one-line reverts in a scratch copy, and 18 make an eval test fail. These four do not; the current code is correct for each:
> - the scrub on the previous typed prompt (`:143`). Only the reply's scrub is tested.
> - the sidechain skip (`:139`). The sidechain line in the test transcript is not the nearest reply, so keeping it changes nothing.
> - `requested: 'haiku'` in the Ask route copy (finding 1).
> - treating a summary or brief turn as the previous prompt.
>
> **5. Note: in principle, the gate in the arm sees a different last reply than in a live session.** [...] the question check and the gate's decision agree on all 65, full raw reply against stored tail. [...]
>
> **6. Note: `--context <path>` is not checked to be git-ignored.**
> - `--build-context` writes wherever `--context` points. Only the default path under evals/runs/ is ignored (`.gitignore:16`).
> - Fix: refuse a path that `git check-ignore` doesn't match.

Lead's decisions:
- **1:** fix as the reviewer says: re-run `prepare()` and copy nothing. Add a test where the answered Ask is *not* a risky change, so `requested` matters.
- **2:** fix: one line in v2's summary section.
- **3:** fix: paths relative to the repo, in every line the CLI prints, refusals included.
- **4:** add the four tests. Each must fail when its piece is reverted.
- **5:** accepted with no change. The dev set agrees on all 65. Add one sentence to CONTRACT.md's known limits.
- **6:** fix: `--build-context` and `--v2` refuse a `--context` path that `git check-ignore` does not match, with a test.

Done when:
- `~/.bun/bin/bun test ./evals/*.test.ts`, `~/.bun/bin/bun run test` and `~/.bun/bin/bunx tsc --noEmit -p .` pass;
- the free arms' summary is still byte-identical to step 4a's;
- no prompt or context text and no local path is in any tracked file.

Limits: as in handoffs/C2-5-v2-eval.md. No real claude call, and part B still waits for the lead's go. No commit.

Reply: the files changed, each finding's fix, the test counts, and which reverts now fail.
