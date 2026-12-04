Task: P1-2 follow-up 3: a role-only brief after size drops, and answers in the guard's fallback
Phase: 1, Stage B wrapper
Goal: Close the brief-cap review's low finding and make the two `send` fallbacks treat the developer's answers the same way. The brief cap passed review and is committed; this is a small change on top.
You own: frameworks/, engine/rewriter.ts, engine/rewriter.test.ts. Touch nothing else.
Shared types: unchanged.

Lead decisions
- Finding 1: take the reviewer's fix. After the size drops, a brief whose only piece left is the role is "nothing to add", the same as before the role goes in, so it falls back to the size `send` (prompt plus `<slot>: <answer>` lines; with no answers, the prompt as typed).
- Finding 2: the guard's fallback (`send(prompt, "guard: …")`) also keeps the developer's answers, in the same format as the size fallback: the prompt as typed, then one `<slot>: <answer>` line per non-empty answer. The answers are the developer's own words (the guard already counts them as typed), so they are not what the guard refused. Use one helper for both fallbacks so the format cannot drift. The guard's reason text stays as it is.

The reviewer's findings, word for word

1. **Low: a full rewrite can return a brief containing only the role line.**
   - The empty check after the drops is `!added.length` (`rewriter.ts:250`).
   - The existing rule treats "nothing but the role" as nothing to add: the role is put in only after the `!added.length → send(prompt, "nothing to add")` check (`:207-208`).
   - Evidence (scratch script): RISEN and Spec full rewrites with `scout_first`, no answers and a 4,550-character summary. Before the change the brief held `[scout_summary, role]`; after it, `[role]` only, 174 to 175 characters. The other six frameworks keep a template piece beside the role.
   - Smallest fix: `if (text.length > MAX_BRIEF_CHARS || !added.some((a) => a.tag !== "role"))`.

2. **Outside this change, for the lead:** the guard's fallback `send(prompt, "guard: …")` (`:216`, from 996dd5c) still sends the prompt without the developer's answers. The new size fallback includes them, so the two `send` paths now treat answers differently.

(The reviewer's role-only probe is in the session scratchpad at briefcap/role.ts; you may read and run it.)

Done when: tests show (1) RISEN and Spec full rewrites whose only other piece is dropped for size give `send`, not a role-only brief; (2) a guard failure with answers gives `send` whose text is the prompt then each answer line, with the guard's reason unchanged; a guard failure with no answers gives the prompt as typed, as now; (3) every earlier rewriter and framework test passes unchanged, except a guard-fallback test that asserted the bare prompt with answers present (name it in your reply if one exists). bun test frameworks engine/rewriter passes; ~/.bun/bin/bun run test passes; ~/.bun/bin/bunx tsc --noEmit -p . has no errors.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Keep prompt text out of git (tests use made-up prompts). Do not commit; the lead commits.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
