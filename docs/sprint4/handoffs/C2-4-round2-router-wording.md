Task: fix the delegation wording in the router (comments and README only)
Phase: 1, Stage B wrapper, classifier v2 step 4
Goal: two places say delegation needs a brief. It actually needs a type and `words_only` false. The pipeline sets `words_only` from the policy ("pass", long prompts and "unknown"), not from whether a brief was built. Under "facts" or "brief", a prompt the rewriter sends as typed is still delegated, and that is intended.

The fixes-only re-review's finding, word for word:
> **Low, wording only, latent while `reliable_types` is empty.** Three places say delegation needs a brief:
> - `engine/router/README.md:50` (R10: "It needs a type and a brief");
> - `engine/router/index.ts:231`;
> - `engine/pipeline.ts:340` ("a delegate turn always has a brief").
>
> The flag tracks the policy, not whether a brief was actually built. Under "facts" or "brief", a prompt the rewriter sends without a brief is still delegated. That matches the existing UI test "a send without a brief names no framework, even with a routing line added", so the behaviour is intended and only the wording is wrong.
> **Fix:** say "needs a type and a policy other than pass (not a long prompt)" instead of "a brief".

The lead has fixed pipeline.ts. You own engine/router/.

Change:
- README.md, row R10: change "It needs a type and a brief" to say it needs a type and `words_only` false. The pipeline sets `words_only` for the "pass" policy, a long prompt and an "unknown" workflow.
- index.ts:231: same, in the comment.

Done when:
- only those two comment and README lines change, with no code change;
- `~/.bun/bin/bun test ./engine/router` still passes 109.

Limits:
- no other file;
- no commit;
- no `claude -p` run.

Reply: the two lines before and after, and the test count.
