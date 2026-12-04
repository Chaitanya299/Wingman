Task: P1-1 and P1-2 review: gate, classifier, frameworks and rewriter
Phase: 1, Stage B wrapper
Goal: Check the gate and rule classifier (P1-1) and the frameworks and rewriter (P1-2) against their prompts and the plan, and check that the two fit together.
Read first: docs/sprint4/prompts/gate-classifier.md and docs/sprint4/prompts/framework.md (acceptance criteria and checks); docs/sprint4/handoffs/P1-1.md and P1-2.md; plan/06-classifier-and-frameworks.md; plan/04-design-principles.md; engine/types.ts.
Code: engine/gate.ts, engine/gate.test.ts, engine/classifier/ (index.ts, rules.json, classifier.test.ts), frameworks/*.ts, engine/rewriter.ts, engine/rewriter.test.ts.
You own: nothing. Read-only: change no files.
Shared types: ClassifierResult, Gate, TaskType, Framework, Tier (unchanged since P0-3).
Done when: a verdict (pass or needs changes) with numbered findings, each with file, line and evidence, and each marked P1-1 or P1-2. Check in particular:
1. Each acceptance criterion in both prompts, one by one.
2. The two parts fit: every modifier name and every missing-fact name the classifier emits is one the rewriter reads, and the reverse. List any name only one side uses.
3. The plugin reuse: gate.ts imports prompt-enhancer/hooks/lib.js and rewrite.js rather than copying them; no file in prompt-enhancer/ changed.
4. Secrets never reach the classifier or the rewriter; the rewriter's guard (checkRewrite) sends the prompt as typed on failure; nothing a fetched page or tool output says becomes an instruction in the brief.
5. Tests test real behaviour, not only snapshots of themselves.
6. Plain bugs: regex edge cases, empty prompts, very long prompts, unicode, a prompt containing </original> or other tags.
Run: ~/.bun/bin/bun run test and ~/.bun/bin/bunx tsc --noEmit -p . from the project root; report the output.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Start no claude -p run. Leave prompt-enhancer/, tools/judge/ and ~/jarvis unchanged. Do not print prompt text from evals/ in your reply. Do not commit.
Reply: Verdict, then numbered findings with evidence, then the commands you ran.
