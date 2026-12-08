Task: review all of classifier v2 step 4 (ADR-0010) before it is committed as one commit
Phase: 1, Stage B wrapper
Goal: Check the whole uncommitted diff against ADR-0010, the proposal and the four step-4 handoffs, plus the lead's integration, and give a verdict.
Read first: docs/decisions/0010.md; docs/sprint4/classifier-v2-proposal.md; handoffs/C2-4a-freeze-rules.md, C2-4b-classifier-v2.md (with its "Addition" section), C2-4c-rewriter-v2.md, C2-4d-router-v2.md.
Code: `git diff` (32 files, on top of 3a38701) and the four handoff files, which are new. engine/types.ts, engine/pipeline.ts and engine/ui/ are the lead's.
You own: nothing. Read-only: change no files.

What changed, per part:
- 4a (eval): the v1 and rules-only arms now read only frozen files under evals/runs/; `runLive` is generic; the rules-only arm uses `controlMessage()`.
- 4b (gate-classifier):
  - `decide()` returns pass-through or `PromptFacts`. A long prompt gets facts with `long: true`; a long paste still passes.
  - `SYSTEM_PROMPT`, `SCHEMA`, `modelInput()`, `parseReading()`, `CLASSIFIER_VERSION`, `combine()` and `parseClassifierConfig()`.
  - v1 scoring, confidence, needs_model, default_type and clarity are deleted.
  - rules.json is cut down to what is still read.
  - config/enhancer.toml gains `[workflows.*]`, all "pass", and `[classifier] reliable_types = []`, both PROPOSED.
- 4c (framework):
  - `rewrite()` returns send, ask or brief, under the pass, facts or brief policy. Under "facts", kind "brief" carries a `<facts>` block.
  - The model's question is kept when `checkAsk` passes; otherwise the slot's template question is used.
  - A long prompt goes as typed.
  - `out_of_scope` is removed from every template, so scope stays as typed; done_when stays.
- 4d (router): RouteInput takes workflow, task_type, second_job, risk_high, domain, output_kind and tier_hint. A null type counts as no type: no delegation, and the workflow names the job in reasons. side_needs and decided_by are gone.
- Lead (types, pipeline, UI):
  - `askClassifier()` runs one `claude -p` call: haiku, effort low, a $0.05 cap, `--system-prompt`, `--json-schema`, the input on stdin, a 4 s timeout, its own process group. It returns `{reading, call}`, and `call` goes to the log as `classifier_call`.
  - prepare():
    - decide;
    - then the call: a failed call goes as typed, "unsure";
    - then combine: an "unknown" workflow goes as typed, "unknown";
    - then rewrite, then route.
  - `routedAs()` is the one view of the classification the router gets, used by prepare(), the as-typed path and keepModel():
    - "unknown" routes as a typeless change, so the floor can only add Opus;
    - "pass" and a long prompt drop task_type and second_job, so no delegate or side-job line is added.
  - Reason "facts" is separate from "brief"; the screen shows "Framework: facts".
  - `SessionState.previous_prompt` (null after a secret) replaces `previous`.
  - --no-text also blanks the model's question in `classifier.ask` and `classifier.reading.ask`; the slot stays.
  - Found while integrating, and fixed: a classification passed back in (the topic-shift re-route) skipped the "unknown" check. The check now runs after the classify block.
- Lead's answers to gate-classifier's six questions. All are accepted as built:
  - second_job is not checked against the main workflow;
  - the "unknown" defaults;
  - ask_one_question is no longer emitted;
  - "sample" is allowed by no workflow;
  - two_actions is not sent to the model;
  - write's domain is docs.

Lead's rerun (8 December 2026):
- `~/.bun/bin/bun run test`: 428 pass, 0 fail.
- `bunx tsc --noEmit -p .`: exit 0.
- `bun test ./evals/*.test.ts`: 52 pass.
- Per part: gate and classifier 137, rewriter and frameworks 45, router 98.
- Privacy: none of the 65 eval prompts appears in a changed or new file, whole or as a 30-character window. No local paths in the diff.

Done when: a verdict (pass or needs changes), then findings with file, line and evidence, most serious first. Check in particular:
1. Fail-open (checklist 4.8). Every model failure, and an "unknown" workflow, sends the typed prompt. Nothing builds a brief or a question from a partial or invalid reading. A re-prepare with `classified` or `answers` cannot get around this.
2. Risk floor. It stays deterministic: the keyword risk and the security domain cannot be lowered by the model, by a "pass" policy that drops types, or by a declined switch (keepModel).
3. Words only. Under "pass" or a long prompt the sent text is exactly the typed prompt, plus `slot: answer` lines after a question. No routing line is added.
4. Privacy:
   - the prompt never appears in argv;
   - `modelInput` escapes its tags against injection and caps its slices;
   - the question cannot carry control characters to the terminal;
   - --no-text and secret prompts leave no prompt words in the log event or in `previous_prompt`.
5. Strictness. Does `parseReading` refuse everything the schema refuses (extra keys, wrong enums, a type outside its workflow)? Is `parseClassifierConfig` free of silent defaults?
6. Dead v1 pieces. Look for anything still referenced or still read: MissingFact, ask_one_question, rules.json keys, `second_type`, `decided_by`, "already clear".
7. Eval (4a). Can v1 or the rules-only arm still reach live code that step 4 deleted?
8. Tests. Do they pin behaviour, and would they catch a regression in points 1 to 4? The pipeline and UI tests now use a stand-in classifier reply.
Run:
- `~/.bun/bin/bun run test`
- `~/.bun/bin/bunx tsc --noEmit -p .`
- `~/.bun/bin/bun test ./evals/*.test.ts`
- `git diff --stat -- prompt-enhancer tools/judge .claude-plugin`

You may write throwaway scripts in the session scratchpad.
Limits:
- plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE;
- start no `claude -p` run, make no worktree, do not run evals/replay.ts or any live eval;
- leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged;
- do not commit;
- keep prompt text from evals/prompts.jsonl and evals/runs/ out of your reply.

Reply: the verdict, findings with evidence, then the commands you ran.
