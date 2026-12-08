Task: step 4 round 2, classifier part: cap each listed mention in the model's input
Phase: 1, Stage B wrapper
Goal: fix the whole-step review's finding 5 (handoffs/C2-4-review.md) in engine/classifier/.
Read first: handoffs/C2-4b-classifier-v2.md; `modelInput()` in engine/classifier/index.ts.
You own: engine/classifier/ only.

The reviewer's finding, word for word:

> **5. Low: `modelInput`'s caps can be bypassed through `<facts>`.**
> - `classifier/index.ts:298-302` caps the files and symbols lists at 20 items each, but not the length of each item.
> - A 20,020-character prompt with one backticked span gives a 26,182-character input. A 60,089-character prompt with 20 spans gives 66,269. The prompt itself is cut to 6,000 characters.
> - Fix: cut each listed item, for example `.map(s => s.slice(0, 120))`.

Lead's decision: take the reviewer's fix. Cut each listed file and symbol to 120 characters, as a named constant beside MAX_LISTED. The model input then has a fixed upper size, whatever the prompt.

Done when:
- each listed item is cut to 120 characters;
- a test builds a prompt of at least 60,000 characters with 20 long backticked spans and 20 long file names. It asserts:
  - the input stays under a bound you compute from the constants (prompt slices, previous prompt, reply tail, facts) plus the tag overhead;
  - the escaping still holds on a cut item;
- `~/.bun/bin/bun test engine/gate.test.ts engine/classifier` passes, and tsc shows no errors in engine/classifier/;
- SYSTEM_PROMPT and SCHEMA are unchanged, so CLASSIFIER_VERSION is unchanged. Say so if it is not.

Limits:
- start no `claude -p` run, make no worktree;
- leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged;
- do not commit;
- keep prompt text from evals/ out of code, tests and your reply.

Reply: status, what changed, proof (commands and counts), questions.
