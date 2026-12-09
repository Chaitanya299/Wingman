Task: update router test E38's case count for the `progress` type (ADR-0011)
Phase: 1, classifier v2 (ADR-0010, ADR-0011)
Goal: `bun test engine/` passes again with 21 task types. Read docs/decisions/0011.md first.

You own: engine/router/.

The gate-classifier agent's report, word for word:
> - engine/router/router.test.ts:359 ends with `expect(n).toBe(720)`, commented "(19 + 19 type pairs + 2 for no type) x 2 risks x 3 relations x 3 sessions".
> - The loop walks `RULES.types`, so with 21 types the count becomes (20 + 20 + 2) × 18 = **756**.
> - Every routing assertion inside that loop passes, `progress` included. Only the expected count needs updating: the comment's 19 becomes 20 and the 720 becomes 756.

Lead's decision: fix it as the report says: the count becomes 756 and the comment's 19 becomes 20. The lead checked the arithmetic: (20 + 1) mains for each of the two second jobs, × 2 risks × 3 relations × 3 sessions = 756.

Also check:
- engine/router/README.md and router.test.ts for any other place that counts or lists the task types. Change only what the new type makes wrong.
- `progress` routes like `planning` everywhere, since both read the same values from rules.json. A test that shows this is welcome, but not required.

Done when:
- `bun test engine/` passes;
- `bunx tsc --noEmit` is clean;
- you report the diff in lines per file.

Don't touch: anything outside engine/router/. No paid or live call.
