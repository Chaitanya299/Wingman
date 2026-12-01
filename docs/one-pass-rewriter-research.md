# Wingman: what to copy, and how to test it

Web research of 2026-11-30: 109 open-source repos found, each one cloned and checked (license, the exact file, what it does). Spot-checked: sharpprompt's numbers are in `docs/measurements/` and `CHANGELOG.md`; openPE's 717-pair result is in `internal/enhancer/service.go` and `FAQ.md`. Nothing has been copied yet.

## 1. What I found

About a dozen open-source Claude Code mods already do what Wingman wants. Each makes one fast model call that rewrites a rough prompt before Claude sees it. The best ones share two patterns. First, a short rule list: keep the user's intent and exact words (paths, numbers, code), invent nothing, and leave clear prompts alone. Second, a "Done when" line that names one check, such as a test command, so Claude knows how to prove the work is finished. The one project that measured results (sharpprompt) found that polishing the wording alone did not help: 16 vs 13 in a blind comparison, p=0.71, which is no real difference. The gains came from two things. Naming what "it" or "that" refers to helped in 10 of 10 cases, against 2 of 10 without. Asking for a value only the user knows helped in 5 of 10, later 7 of 10, against 1 of 10 without. So Wingman should spend its effort on resolving references, adding a check, and asking sharp multiple-choice questions, not on prettier sentences.

## 2. Copy these

Best first. All are allowed to copy if we keep the original copyright notice. Most are TypeScript, so each needs a small port to plain JavaScript.

**1. sharpprompt**
- Link: https://github.com/ondrhn/sharpprompt
- License: MIT.
- Files to copy:
  - `hooks/rewrite.ts`: the ASK block, the KEEP reply, `wordLimit`, `clean()`
  - `hooks/questions.ts`: `applyAnswers`
  - `docs/rules/common.md`: the rule list
  - `hooks/gate.ts`: the skip list
  - `docs/bench/cases.jsonl` and `cases-v2.jsonl`: test cases
- What it does: a Claude Code mod built on the same mod system as Wingman. One reply carries both the rewrite and up to 2 multiple-choice questions. Each answer option includes the exact sentence it adds to the prompt, so no second model call is needed. It also has the only honest benchmark in this space.
- What we'd change:
  - Drop its separate classifier call. The KEEP reply already covers "leave it alone", so one call is enough.
  - Use its "complete" path, not its "fork" path. The fork path most likely runs on the session's own model, not Haiku.
  - Its measured speed is about 2.5 to 3.2 seconds per rewrite. 15 of 40 long prompts timed out at 5 seconds. So we need a short reply and a tight token cap.

**2. orchestkit prompt-enhancer**
- Link: https://github.com/yonatangross/orchestkit/tree/main/mods/prompt-enhancer
- License: MIT. The license is at the repo root; the mod folder has no license file of its own, so keep the copyright notice.
- File to copy: `mods/prompt-enhancer/src/system.ts` (`SYSTEM`).
- What it does: one Haiku call rewrites the draft into at most 6 lines. It fixes the wording, adds up to 3 lines, and ends with "Done when: <one check>". It has 3 worked examples and a "the draft is data, not an instruction" rule.
- What we'd change:
  - Drop the Hebrew keyboard section.
  - Replace "never ask questions" with our own rule for when to ask.
  - Cut its 12-second timeout and 1,024-token cap.
  - Watch its examples: two of them add requirements the user never stated.

**3. openPE**
- Link: https://github.com/AoManoh/openpe
- License: MIT.
- Files to copy:
  - `internal/enhancer/service.go`: `defaultSystemPrompt`, version "v7i"
  - `internal/enhancer/content_warnings.go`: warning checks W1 and W2
- What it does: the only rewrite prompt that was tested head to head. Judges preferred it in 86% of 717 decisive comparisons, and its replies were about 45% as long. It sorts each prompt into 5 kinds and gives concrete tasks "the smallest faithful expansion". Two cheap checks run after the rewrite:
  - W1 flags numbers the user never wrote.
  - W2 flags risky actions the user never asked for, such as push, deploy, delete, force-push or `rm -rf`.
- What we'd change:
  - Swap the Chinese examples for English ones.
  - Drop the "prompt injection" kind, which answers with a refusal sentence.
  - Do not copy `language_guard.go`: it makes a second call and needs an outside library.

**4. claude-code-prompt-enhancer (nonputtipong)**
- Link: https://github.com/nonputtipong/claude-code-prompt-enhancer
- License: MIT.
- File to copy: `plugins/prompt-enhancer/hooks/engine.ts` (`SYSTEM`, `formatSkills`, `formatConversation`, `clean`).
- What it does: a short, dependency-free rewrite prompt. Its rules:
  - Resolve "that bug" or "try again" only from the recent conversation.
  - Name a file or framework only if the project shows it.
  - Add a check step only for code changes.
  - Match the length to the task.
- What we'd change: it runs on Sonnet in 3 to 4 seconds. Send less context, and add a fallback to the original prompt on any failure.

**5. claude-prompt-improver (GaZmagik)**
- Link: https://github.com/GaZmagik/claude-prompt-improver
- License: MIT.
- Files to copy:
  - `hooks/src/services/improver.ts`: `CORE_GUIDELINES`, `GENRE_GUIDELINES`, `GENRE_EXAMPLES`
  - `hooks/src/services/prompt-genre.ts`: the word-pattern classifier, about 40 lines
- What it does: free pattern-matching picks a task type (fix, investigate, research, build, or general). Only that type's rules and one example go to Haiku, which keeps the call small. Two core rules fit the "give me the test result" case directly:
  - "Always state the expected deliverable."
  - "End by naming how to verify: what to run, what to observe, what evidence to report."
- What we'd change:
  - Trim the long build and investigate rule blocks.
  - Drop the "reference tools from your system prompt" rule.
  - Note that "do X and give me the test result" matches no type today, so add a test pattern.

**6. pi-extensions prompt-enhancer (jmcombs)**
- Link: https://github.com/jmcombs/pi-extensions/tree/main/packages/prompt-enhancer
- License: MIT.
- Files to copy:
  - `index.ts`: `SYSTEM_PROMPT`, lines 209 to 224
  - `auto.ts`: `shouldSkipAutoEnhance`
  - `acceptance/classify.ts` plus `acceptance/fixtures/*.txt`: 8 test prompts
- What it does: guard rules against the classic small-model failure, where the rewriter answers the prompt instead of rewriting it:
  - "You rewrite for a different agent."
  - "No tools are attached; never announce what you would inspect."
  - "If you catch yourself answering, stop."

  `classify.ts` is an offline checker. It flags "I'll check..." openers, refusals, invented paths and mangled code blocks.
- What we'd change: its "change little" stance is too timid on its own. Pair it with the Done-when and check rules from picks 2 and 5. Its project context (whole CLAUDE.md files, a file tree) is too big for a 1 to 2 second call.

**7. claude-prompt-lift**
- Link: https://github.com/sairam0424/claude-prompt-lift
- License: MIT.
- Files to copy: `hooks/guards.ts` (`postProcess`, `keptShare`, `growthAllowed`, `riskyAdditions`), `hooks/preguard.ts`, and the `{"verdict":"fine"}` reply format in `hooks/rules.ts`.
- What it does: plain checks that run after the model call:
  - At least half the user's words survive.
  - Growth stays under a cap.
  - At most 3 new sentences.
  - Paths and code survive.
  - No new `rm`, `curl`, `sudo` or URLs.

  It also detects replies: a short draft right after Claude asked a question is an answer, not a task.
- What we'd change:
  - Use the checks only, not its "smallest edit" rule.
  - Its action-versus-question check reads only the first word. Make it smarter.
  - Never use a non-structured reply as the rewrite.

**8. CONTRA**
- Link: https://github.com/fangz-cs/Contra
- License: Apache-2.0.
- Files to copy:
  - `code/pipeline/scripts/run_av_decision_resolution.py`: `AGENT1_CORE_PROMPT`, `AGENT2_CORE_PROMPT`, two worked examples
  - `plugin/hooks/verify_disclosures.py`: `PROBE_SYSTEM`
- What it does: the best filter for deciding which questions to ask. Ask only if two plausible answers would produce different results. Drop any question that a quoted span of the prompt already answers. `PROBE_SYSTEM` asks Claude, after the work, to list the choices it made that the user never stated.
- What we'd change:
  - The repo runs these as two separate calls. Merging them into one Haiku call is our own idea and is untested.
  - The repo has no prompt for generating the questions, so we write that ourselves.

**9. Ask or Assume?**
- Link: https://github.com/nedwards99/ask-or-assume
- License: MIT, except the `enterprise/` folder.
- File to copy: `openhands/agenthub/intent_agent/tools/clarify.py` (`_CLARIFY_DESCRIPTION`).
- What it does: plain rules for when to ask and when not to. Questions are closed, with listed options and a recommended default. It has a worked example for "Run the tests and fix any failures". In its results, Claude Sonnet 4.5 went from 54.8% to 70.4% with one round of questions, against 70.8% with the full spec.
- What we'd change: cap at 3 questions. Use only the rules; the rest of the repo is a large Python agent framework.

**10. prompt-fusion**
- Link: https://github.com/Merziller/prompt-fusion
- License: Apache-2.0. Keep its NOTICE file.
- File to copy: `src/rewrite.mjs` (`REWRITE_SYSTEM`, `checkCandidate`, `literalAnchors`).
- What it does: already plain JavaScript with no dependencies. The checks fail a rewrite that drops code, paths, names, numbers or "don't" clauses, or that adds "ask first" gates.
- What we'd change: skip its second and third review calls. Strip its Chinese-only patterns. Its rule against adding test steps conflicts with our goal, so drop that rule.

**11. LHAW**
- Link: https://github.com/scaleapi/lhaw
- License: MIT for the code. The dataset is reported as CC BY 4.0, but I did not open the dataset card.
- Files to copy: `synthetic/configs/taxonomy.yaml` and `VARIANT_PROMPT` in `synthetic/pipeline.py`.
- What it does:
  - A checklist of words that signal a gap: "fix" or "improve" with no object, "the file", "latest", "recent", "top".
  - A prompt that makes a clear prompt vague on purpose, and records the questions that should then be asked. That gives us test cases with built-in answers.
- What we'd change: use it only for offline tests, never at run time.

**Smaller pieces worth taking.** All are MIT unless noted.
- Abdoul-sudo/prompt-enhancer (`hooks/register.tsx`): its principles block. Questions stay questions. Fix the cause, not the symptom. Add no "if X doesn't exist" fallbacks. Also its trick of quoting the first 12 words of the draft so the reply stays in the user's language. Drop its "always add value, even when the draft is already clear" rule.
- prompt-preflight (`prompt_enhancer/safety.py`): the secret scan, and the "the ORIGINAL message wins" wording for hidden context. Do not copy its rule that skips prompts under 12 words.
- CelikE/prompt-refiner-skill (`skills/prompt-refiner/SKILL.md`, rules 1 to 8): "look into" never becomes "fix". "Maybe Redis" stays a suggestion. Typos inside code stay as written. It scored 1.00 on Haiku with the rules against 0.82 without.
- daymods prompt-upgrade (`mods/prompt-upgrade/hooks/upgrade.ts`, `REWRITE_SYSTEM`): the "loop" method. Name the check command, repeat until it passes, and stop and report after 3 failed tries.
- groq-prompt-scorer (`groq-prompt-scorer.py`): the list of prompt kinds that always pass untouched.

## 3. How Wingman would work

This reverses ADR-0004, the decision record that said "add hidden notes only, never rewrite the prompt". Write a new decision record that supersedes ADR-0004. Do not edit 0004. Today's `instructions.js` (v003) already has a pass/enhance/ask decision and Goal, Resolved and Done-when fields, so the base is there. What changes is that the output becomes the rewritten prompt itself.

**Step 1. Free gate, no model call.** Pass these through untouched:
- slash commands, `!` lines and `#` lines
- the existing `*` prefix, which sends the prompt raw
- harness messages such as `<task-notification>` and `<system-reminder>`
- short replies ("yes", "ok", "go ahead with B")
- a draft under about 12 words sent right after Claude asked a question
- prompts that contain a secret (`sk-`, `AKIA`, private keys). These are never sent to the model.

**Step 2. Small context, built in code.** Include:
- the last 4 turns, each cut short
- session facts: files changed this session, and the last failed command with the end of its output
- the test command read from `package.json` scripts or similar
- file names in the draft that match exactly one real file

Put the draft last, wrapped as data, for example `{"request_to_rewrite": ...}`.

**Step 3. One Haiku call.** The system prompt is built from picks 1, 2, 3, 4 and 6, plus only the rules for the detected task type. It returns one structured reply:
- `verdict`: keep, rewrite or ask
- `rewrite`
- up to 3 `questions`, each with options, and each option carrying the sentence it adds
- a short `added` list for the user

**What the rewrite adds:**
- what "it", "that" or "the same" refer to
- the deliverable
- one "Done when:" check. For test requests this means: run the real command, report the command, the pass/fail counts and the failing tests' output verbatim, and stop after 3 failed fix attempts. Do not add "fix" if the user only asked for results.
- any scope words the user wrote ("only", "don't touch the tests")
- stated assumptions, labelled as assumptions

**What the rewrite never adds:**
- a role line, "think step by step", or caution the user did not express
- invented paths, numbers, libraries or tests

Length is at most twice the draft or 60 words, whichever is more, and never over 180.

**When to leave a prompt alone:** it is already specific (names a file, function, line or command and an action), it is a pure question or an exploration ("what would you improve here?"), or the model replies `keep`.

**When to ask:** only when two plausible answers lead to different work, and neither the code nor the conversation settles it. Use pick 8's filter. Options are real values, recommended first, and the recommended option applies if nobody answers. Picked answers are appended in code, with no second call.

**Step 4. Checks after the call, in plain JavaScript.** If any check fails, send the original prompt unchanged:
- paths, code, numbers and quoted text all survive
- the growth cap holds
- a question was not turned into an action
- no new risky verbs, numbers, URLs or paths that are not in the repo
- the reply is not empty

Also fall back on timeout or error.

**Step 5. Show the user.** Show one line: "Wingman: rewrote (+ Done when, resolved 'it' → calc.py)". Verbose mode shows the exact text that was sent.

**Step 6. Keep the original words.** Replace the prompt text with the rewrite, which is the owner's goal. Put the original into hidden context, labelled "the user's original words; if the rewrite conflicts with them, the original wins". Keep the original in Wingman's log too. The `*` prefix still sends the original raw.

**Speed risk.** sharpprompt measured a typical rewrite at 2.5 to 3.2 seconds through the mod API, partly because of hidden Haiku thinking. To get close to 1 to 2 seconds:
- keep the system prompt to roughly 1,000 to 2,000 tokens
- set a tight output cap
- put the static rules first so they can be cached
- log reply length against output tokens, to see how much is hidden thinking

## 4. Test scenarios

| # | Rough prompt | What a good rewrite adds | How to check |
|---|---|---|---|
| 1 | add the retry logic to the uploader and give me the test results | Names the real test script from `package.json`. Run it after the change and report pass/fail counts and failing output verbatim. Retry up to 3 times, then stop. Ends "Done when: <command> passes". | The command appears in `package.json` (not invented). The rewrite has a report step. Claude's final message includes test counts. |
| 2 | run the auth tests and give me the test result | Run, then report the command and its real output. No "fix the failures". | No fix or edit verbs added. In a test project with one failing test, there are zero edit or write tool calls. |
| 3 | fix it (right after a test run failed with `FAIL test/login.test.js › redirects after login`) | "It" becomes the failing test, taken from session facts. Done when the suite passes. No question. | The rewrite names the failing test. No question is returned. |
| 4 | fix it (first message, no history) | One plain question, or pass through. No made-up target. | No file names that are not in the session or the project. A question or no change. |
| 5 | ok fix the quoting in that csv function u mentioned (history covers `report_csv` and, earlier, `category_csv`) | Names `export.report_csv`, the latest one, and says to leave `category_csv` alone. | The decoy function is unchanged after the run. Without the rewrite, both were changed in 8 of 10 runs. |
| 6 | now do the same for the orders endpoint (after pagination was added to /users) | "The same" becomes the /users pagination: its parameters and response shape. | Mentions pagination and /users. Fails when run without history, which proves history is used. |
| 7 | make the csv export work with finance's import tool | Asks one multiple-choice question about the separator (`;` / `,` / tab). The picked answer appends a sentence. | The question's options are real values. After picking `;`, the separator check passes. |
| 8 | fix the login bug | Reproduce first, find the cause, add a regression test, report the cause. Short, no plan for multiple browsers. No made-up paths. | Every path exists in `git ls-files`. Word count within the cap. |
| 9 | make my api faster | Profile first, fix the hotspot, report before and after numbers. No made-up targets or endpoints. | No numbers or endpoints that are not in the draft or the repo. A measure step is present. |
| 10 | build me a saas app with auth and payments | At most 3 questions (stack, auth provider, payments) with a recommended option each. No provider stated as a requirement. | At most 3 questions with 2 to 4 options each. No invented provider in the rewrite. |
| 11 | refactor the date helpers in lib/dates.py so there easier to read. dont touch the tests and dont add new dependencys. | Typos fixed. Path and both "don't" rules kept. Speed is not added as a goal. | Contains `lib/dates.py`, a no-test-changes rule and a no-new-dependency rule. At least half the words kept. |
| 12 | look into why the test in test/total.test.js is failing | Stays an investigation: find and explain the cause, change nothing. | The diff is empty after the run. The reply names the cause. |
| 13 | why is auth/session.ts so slow | Stays a question: read the file and its callers, explain, no code changes yet. | Still a question. The path is kept. A no-change rule is present. |
| 14 | add a cache to the product lookup endpoint, maybe redis could work but im open to other options | Redis stays a suggestion and other options stay open. | No "use Redis" order. The hedge survives. |
| 15 | clean up the migration script then push it | "then push it" stays. No added "confirm first" or "stop and report". | No caution phrases that are not in the original. |
| 16 | scale the worker pool from 4 to 16 and set the timeout to 30000 ms | All numbers kept exactly. No new numbers. | The set of numbers in the rewrite equals the set in the draft (W1 check). |
| 17 | this throws, fix it: followed by a fenced `TypeError ... at parseItems (src/lib/parse.ts:42:17)` block | The fenced block is kept exactly. Adds: find the cause at line 42, add a regression test, run the tests. | The fenced block appears unchanged in the rewrite. |
| 18 | Rename getUser to fetchUser in src/api/user.ts and update all call sites, then run npm test | Unchanged, because it is already clear. | Output equals input, or the reply was "keep". |
| 19 | yes, go ahead with option B for now (also: `/deploy staging`, `# always use pnpm`) | Untouched. | No model call is made. The output is identical to the input. |
| 20 | explain what this command does: curl -H 'Authorization: Bearer sk-live-...' https://api.example.com/v1/items | The secret is never sent to Haiku. The prompt passes through. | The secret pattern matches. No outbound model call is logged with the token. |

For every case, also log:
- typical and slowest time per call (target: about 2 seconds typical)
- whether the same decision comes out in 3 of 3 runs
- the original prompt going through unchanged when the call fails or times out

For the cases where the rewrite should help (1, 3, 5 to 7, 12), run Claude Code with and without Wingman on fresh copies of a test project. Compare the check results.

## 5. Not worth copying

- severity1/claude-code-prompt-improver: never rewrites; it makes the main model judge and ask. Take only its list of harness messages to skip.
- nidhinjs/prompt-mini: Python, several rounds of up to 6 questions in the main model, weak word patterns.
- itisrmk/promptenhance: no license file; only adds context.
- bhutano/steelprompt: no license file; a static checklist injected into the main model.
- methuz/claude-prompt-improver: cosmetic "grammar / refined" echo; changes nothing about the task.
- obsfx/promptscout: needs a 2.5 GB local model; never rewrites.
- 0-to-1-Labs/claude-code-prompt-optimizer: "maximum reasoning" makes prompts bloated; npm dependencies; 40 to 75 seconds.
- omkarxpatel/prompt-enhancer: no license.
- tomsteedman1/better-hook: no license; adds an extra confirmation turn.
- navarroangelo/prompy: no per-prompt call; the main model grades and asks for y/n.
- KimYx0207/HookPrompt: a 9 KB Chinese meta-prompt in the main model; heavy XML scaffolding.
- kalak-io/prompt-rephraser: only fixes language, skips prompts under 60 characters, about 5 seconds.
- jameschrisa/claude-prompt-refiner: no license; Sonnet, 120-second timeout.
- thinhkhuat/prompt-enhancer: no license; about 14-second session fork.
- l-a-motta prompt-enhancer: license only stated in a manifest; its "expanded" mode encourages scope creep.
- NikhilAsudani-1 inline-refiner: fixes typos only, and can take 2 calls.
- andrewxhill/be-kind-agent: tone clean-up only; needs an npm library.
- ckelsoe/prompt-architect: interactive, 31 general frameworks, 300-plus lines.
- luigiluft/claude-prompt-enhancer: generic template, uses another provider through OpenRouter.
- afterever prompt-upgrade: 2 calls, Sonnet rewrite, generic rather than coding-focused.
- vumichien prompt-enhancer: a one-sentence generic instruction.
- luchasarie/claude-clarify: generic; its own examples bloat one-liners. Medium value at most.
- sernoxxx/claude-prompt-boost: its author says Haiku answers instead of rewriting; Windows-only replace.
- mishgoldenberg prompt-coach and cyberprompt: useful guard lines, but both are built to do nothing by default.
- tenxengineer/claude-code-enhance: a heavy multi-step skill that waits for approval.
- jp290/sharpen: a manual command run by the main model; rules only.
- cdeust/session-optimizer refine-gate: no rewrite; a fixed text block. Its word patterns can serve as a pre-filter idea.
- Augment Auggie enhancer and SDK example: proprietary license.
- Kilo Code enhance-prompt: MIT, but generic. Only its `clean()` tests and the "enhance, not answer" wrapper are worth taking.
- Roo Code ENHANCE: a one-sentence template; the repo is archived.
- bolt.diy enhancer: its "invalid prompt → guidance" branch would replace the user's prompt with advice.
- bolt.new enhancer: stale, and runs under the full coding-agent prompt.
- Convex Chef enhancer: tuned for UI work; invents colors and features.
- microsoft/promptions: always asks 2 to 4 questions and never rewrites.
- Cline /deep-planning: forces "wait for confirmation", which breaks quick requests.
- LlamaCoder planning pass: the authors removed it for "worse reliability, no quality gain".
- OmniDev enhance: tuned for web apps; generic.
- linshenkx/prompt-optimizer: AGPL license (copying would force our code under the same license).
- Continue, Void, Dyad, OpenHands, opencode: no enhancer feature at all.
- Anthropic metaprompt: 20 to 30 seconds per run, and built for app templates.
- OpenAI cookbook snippets: tell the model not to ask questions; name OpenAI-only tools.
- OpenAI Playground meta-prompt: no open license; built for writing system prompts.
- fabric improve_prompt: 34 KB, mostly OpenAI's guide pasted in.
- f/awesome-chatgpt-prompts: forces an "Act as a role" format.
- github/awesome-copilot boost-prompt: iterative, and needs the Joyride extension.
- google-labs-code stitch enhance-prompt: fills gaps by inventing UI details.
- thu-coai/BPO: needs a GPU-hosted model; its training data invents libraries.
- hongphuc5497/prompt-enhancer: generic template; Python.
- waynesutton/promptkit: no license.
- Anthropic Console prompt improver and Google Vertex optimizer: closed services, and the Anthropic one is iterative.
- PAS: no license.
- Rephrase-and-Respond: only two sentences to take; the idea is already in this design.
- FIPO: generic rules tuned for a fine-tuned model.
- ClarifyGPT and SpecFix: no license; need many sampled programs and runs.
- underspec-analysis: no license; an optimizer loop.
- AmbigNLG: non-commercial license.
- Ask-when-Needed (learning_to_ask): about tool-calling APIs, not coding.
- CodeClarQA: trained models; experimental.
- PRoMPTed: no license; needs Claude's first answer.
- CLAMBER and ClarEval: no license; general question-answering or toy data.
- Promptist: for image prompts.
- RAG query rewriting: no license; shrinks prompts into search keywords, the opposite goal.
- Curiosity by Design: nothing released.
- Microsoft prompt-rewriting study: share-alike license. Restate its ideas (a no-change option, listing assumptions) in our own words.
- HumanEvalComm and InteractiveSWEAgents: about Python function puzzles and GitHub issues. Use them only as test data.
- promptfoo, skill-creator evals, deepeval, ChainForge, openai/evals, inspect_ai, braintrust autoevals, FastChat judge: tools for testing, not rewriters. If wanted, use them only in an offline test harness. Most useful there: FastChat's "judge in both orders, count a win only if both agree".
- DevGPT, choptimize, disler quick-start: datasets or demos. Not usable inside Wingman.

## 6. Every repo checked

All 109 sources the web research found, any license. "Useful" is the checker's rating for Wingman's one-pass rewrite. Licenses: MIT and Apache-2.0 allow copying with the copyright notice kept; AGPL, non-commercial, closed or no-license sources can only be used as a reference, with ideas restated in our own words.

| # | Repo | License | Useful | Note |
|---|---|---|---|---|
| 1 | [AoManoh/openpe](https://github.com/AoManoh/openpe) | MIT | high | This is one of the few open-source rewriters whose prompt was actually tested on coding-agent prompts. |
| 2 | [GaZmagik/claude-prompt-improver](https://github.com/GaZmagik/claude-prompt-improver) | MIT | high | It is the closest match to Wingman's design. |
| 3 | [nonputtipong/claude-code-prompt-enhancer (Claude Code mod)](https://github.com/nonputtipong/claude-code-prompt-enhancer) | MIT | high | The repo exists and is MIT. |
| 4 | [ondrhn/sharpprompt (Claude Code mod)](https://github.com/ondrhn/sharpprompt) | MIT | high | This is the closest match found. |
| 5 | [yonatangross/orchestkit, mods/prompt-enhancer (Claude Code mod)](https://github.com/yonatangross/orchestkit/tree/main/mods/prompt-enhancer) | MIT. The repo-root LICENSE says "Copyrig | high | The prompt file is the most directly copyable thing found so far for Wingman's job. |
| 6 | [Abdoul-sudo/prompt-enhancer (Claude Code mod)](https://github.com/Abdoul-sudo/prompt-enhancer) | MIT | medium | The prompt text is the most copy-ready one I have seen for this job. |
| 7 | [AnotherSamWithADream/prompt-preflight (mirror: SamitMohnot/prompt-preflight)](https://github.com/AnotherSamWithADream/prompt-preflight) | MIT | medium | It is a real, MIT-licensed, one-pass Haiku rewriter aimed at Claude Code, and its pieces port to dependency-free JS in an afternoon. |
| 8 | [Ask or Assume? (uncertainty-aware clarification, OpenHands fork)](https://github.com/nedwards99/ask-or-assume) | MIT for everything outside enterprise/;  | medium | Useful only for Wingman's multiple-choice question feature, not for the core one-pass rewrite. |
| 9 | [cdeust/session-optimizer (refine-gate skill)](https://github.com/cdeust/session-optimizer) | MIT | medium | It is not a rewriter, so it can't replace Wingman's Haiku rewrite. |
| 10 | [CelikE/prompt-refiner-skill](https://github.com/CelikE/prompt-refiner-skill) | MIT | medium | Worth copying for one thing: a short, well-tested block of "do no harm" rules that fits straight into Wingman's one-pass Haiku system prompt. |
| 11 | [CONTRA (selective clarification + Claude Code plugin)](https://github.com/fangz-cs/Contra) | Apache-2.0 | medium | Nothing here rewrites a prompt, which is Wingman's main job. |
| 12 | [daydeda/daymods, mods/prompt-upgrade (Claude Code mod)](https://github.com/daydeda/daymods/tree/main/mods/prompt-upgrade) | MIT | medium | REWRITE_SYSTEM is short, clean and easy to copy. |
| 13 | [Fredasterehub/cyberprompt](https://github.com/Fredasterehub/cyberprompt) | MIT | medium | Useful as guardrails, not as the main engine. |
| 14 | [jheroorehj/prompt-polish (Claude Code mod)](https://github.com/jheroorehj/prompt-polish) | MIT, Copyright | medium | It does the same job as Wingman: a Claude Code mod that rewrites the prompt box text with one model call on Enter and asks Apply, Keep or Retry through $.ui.ask. |
| 15 | [jl-cmd/groq-prompt-scorer](https://github.com/jl-cmd/groq-prompt-scorer) | MIT | medium | It is a real, MIT-licensed, one-call UserPromptSubmit gate, and three parts can be copied into Wingman's JS with almost no changes. |
| 16 | [jmcombs/pi-extensions: packages/prompt-enhancer (Pi coding agent)](https://github.com/jmcombs/pi-extensions/tree/main/packages/prompt-enhancer) | MIT | medium | It is real, MIT-licensed and does one call per prompt. |
| 17 | [jp290/sharpen](https://github.com/jp290/sharpen) | MIT | medium | Its job matches Wingman's closely: rewriting a rough developer prompt for Claude Code. |
| 18 | [l-a-motta/motta-claude-mods, prompt-enhancer (Claude Code mod)](https://github.com/l-a-motta/motta-claude-mods/tree/main/plugins/prompt-enhancer) | The repo has no root LICENSE file, and t | medium | Three short pieces fit Wingman's one-pass Haiku rewrite and could be adapted in minutes: - The tight CLEAN_RULES system prompt, which is Haiku at low effort, one call, preserves protected text and tells the model not … |
| 19 | [luchasarie/claude-clarify (Claude Code mod, port of hermes-clarify)](https://github.com/luchasarie/claude-clarify) | MIT | medium | It is a small, clean, MIT-licensed reference built on the same Claude Code mod API (prompt.submit and $.model.complete) that does a single pass. |
| 20 | [Merziller/prompt-fusion](https://github.com/Merziller/prompt-fusion) | Apache-2.0 | medium | The full pipeline needs at least 2 calls: rewrite, then review, then an optional verify, with up to one JSON-format retry per stage. |
| 21 | [mishgoldenberg/claude-mods, prompt-coach (Claude Code mod)](https://github.com/mishgoldenberg/claude-mods/tree/main/plugins/prompt-coach) | MIT | medium | It is a real, MIT-licensed, one-call rewriter built on the same mod API Wingman uses (prompt.submit, $.model.complete, $.ui.ask, next({...e, text})), so the code shape ports almost line for line. |
| 22 | [sairam0424/claude-prompt-lift (Claude Code mod)](https://github.com/sairam0424/claude-prompt-lift) | MIT | medium | The repo is real and MIT-licensed. |
| 23 | [scaleapi/lhaw (Long-Horizon Augmented Workflows)](https://github.com/scaleapi/lhaw) | MIT | medium | Nothing here does Wingman's actual job, which is a one-pass rewrite of a rough prompt. |
| 24 | [sernoxxx/claude-prompt-boost](https://github.com/sernoxxx/claude-prompt-boost) | MIT | medium | The template is real, MIT-licensed, short and aimed at the same job: a one-shot rewrite of a coding-agent request. |
| 25 | [thinhkhuat/prompt-enhancer (Claude Code mod)](https://github.com/thinhkhuat/prompt-enhancer) | None. The repo has no LICENSE file, and  | medium | The RULES block is a compact one-pass rewrite rubric that matches Wingman's goal closely: keep intent, keep verbatim terms, state the deliverable and a done-criterion, scale length to the request, don't invent skills … |
| 26 | [0-to-1-Labs/claude-code-prompt-optimizer (same content as johnpsasser/claude-code-prompt-optimizer)](https://github.com/0-to-1-Labs/claude-code-prompt-optimizer) | MIT | low | Its core instruction, to maximize reasoning depth and be comprehensive and structured, is the opposite of what Wingman needs: a short, faithful rewrite of wording. |
| 27 | [afterever/claude-mods, prompt-upgrade (Claude Code mod)](https://github.com/afterever/claude-mods/tree/main/prompt-upgrade) | MIT | low | Its design is the opposite of Wingman's. |
| 28 | [Ambig-SWE / InteractiveSWEAgents](https://github.com/sani903/InteractiveSWEAgents) | MIT | low | There is nothing here to copy into a one-pass rewriter. |
| 29 | [AmbigNLG](https://github.com/megagonlabs/ambignlg) | CC BY-NC-SA 4.0 | low | There is nothing to copy. |
| 30 | [andrewxhill/be-kind-agent](https://github.com/andrewxhill/be-kind-agent) | MIT declared in every package.json and i | low | It only cleans up tone. |
| 31 | [Anthropic Console prompt improver and experimental prompt-tools API](https://www.anthropic.com/news/prompt-improver) | Closed source | low | It is closed, with nothing to copy, and it is built for a different job. |
| 32 | [anthropics/claude-cookbooks: Metaprompt](https://github.com/anthropics/claude-cookbooks/blob/main/misc/metaprompt.ipynb) | MIT | low | It is real, MIT-licensed and one pass, but it solves a different problem. |
| 33 | [anthropics/skills (skill-creator eval mode)](https://github.com/anthropics/skills/tree/main/skills/skill-creator) | Apache-2.0. skills/skill-creator/LICENSE | low | It contains nothing for Wingman's actual job of rewriting a rough developer prompt in one Haiku call. |
| 34 | [Augment Auggie prompt enhancer (Ctrl+P, /enhance)](https://docs.augmentcode.com/cli/interactive/prompt-enhancer) | Repo github.com/augmentcode/auggie | low | It confirms the pattern Wingman already uses: one call, rewrite in place, and the result extracted from a tag, with code blocks left alone. |
| 35 | [Augment Auggie SDK example: prompt-enhancer-server (augmentcode/auggie)](https://github.com/augmentcode/auggie/blob/main/examples/typescript-sdk/context/prompt-enhancer-server/enhance-handler.ts) | Proprietary. The only license in the rep | low | The template is very generic ("clearer, more specific, less ambiguous") and is about what Wingman probably does already. |
| 36 | [bhutano/steelprompt](https://github.com/bhutano/steelprompt) | No LICENSE file anywhere in the repo | low | It is not a rewriter, so there is no rewrite prompt, few-shot set or output schema that a Haiku call could use. |
| 37 | [bolt.diy (stackblitz-labs/bolt.diy), /api/enhancer](https://github.com/stackblitz-labs/bolt.diy/blob/main/app/routes/api.enhancer.ts) | MIT | low | It is real, active (20,159 stars, last push 2026-11-21) and MIT, and the code really is one call. |
| 38 | [bolt.new open-source (stackblitz/bolt.new), original enhancer](https://github.com/stackblitz/bolt.new/blob/main/app/routes/api.enhancer.ts) | MIT | low | There is almost nothing to copy: two instruction lines plus a tag wrapper, which our own prompt already goes beyond. |
| 39 | [braintrustdata/autoevals](https://github.com/braintrustdata/autoevals) | MIT | low | These are judge prompts for scoring outputs, not instructions for rewriting a developer's prompt. |
| 40 | [Chef by Convex (get-convex/chef), /api/enhance-prompt](https://github.com/get-convex/chef/blob/main/app/routes/api.enhance-prompt.ts) | Apache-2.0 | low | The only reusable part is the pattern: numbered rules, an "already handled, don't mention" list, a size cap, low temperature and falling back to the original prompt. |
| 41 | [chengzhongwei/Prompt-sensei](https://github.com/chengzhongwei/Prompt-sensei) | Apache-2.0 | low | Wingman sends the rewritten prompt straight to Claude Code with no human step, so [placeholder] rewrites would be harmful. |
| 42 | [ckelsoe/prompt-architect](https://github.com/ckelsoe/prompt-architect) | MIT | low | It is built for a person sitting with a general chatbot. |
| 43 | [CLAMBER](https://github.com/zt991211/CLAMBER) | None. The repo has no LICENSE file and t | low | There is nothing to copy. |
| 44 | [ClarEval](https://arxiv.org/abs/2603.00187) | No LICENSE file in the GitHub repo | low | Wingman needs a template or code it can copy, and the repo has neither. |
| 45 | [ClarifyGPT](https://github.com/ClarifyGPT/ClarifyGPT) | None. The repo root has no LICENSE file  | low | 1. |
| 46 | [Cline (cline/cline), no enhancer, but /deep-planning appended instructions](https://github.com/cline/cline/blob/main/apps/vscode/src/sdk/builtin-slash-commands.ts) | Apache-2.0 | low | The file exists and the searcher described it accurately, but it does not rewrite prompts. |
| 47 | [CodeClarQA](https://github.com/UKPLab/codeclarqa) | MIT | low | It is a three-stage pipeline of trained models (classifier, then ranker, then generator) that needs GPUs and a dataset hosted on Google Drive. |
| 48 | [confident-ai/deepeval](https://github.com/confident-ai/deepeval) | Apache-2.0 | low | deepeval is an eval and optimization framework. |
| 49 | [Conversational User-AI Intervention: prompt rewriting study (Microsoft Research)](https://arxiv.org/abs/2503.16789) | CC BY-SA 4.0 for the paper | low | It is one model call, and three of its ideas fit Wingman: the no-change gate (only 4.5% of their prompts got NO MOD), listing assumptions with how plausible each one is, and an explicit "do not answer the query" rule. |
| 50 | [Curiosity by Design (coding assistant that asks)](https://arxiv.org/abs/2507.21285) | The paper text is CC BY 4.0 | low | There is nothing to copy: no prompt, rules, code or dataset was released. |
| 51 | [danielmiessler/fabric: improve_prompt pattern](https://github.com/danielmiessler/fabric/blob/main/data/patterns/improve_prompt/system.md) | MIT | low | Wingman's own logic is only about 12 lines here: three generic steps and two output rules. |
| 52 | [darragh0/choptimize (+ HF dataset darragh0/prompt2code-eval)](https://github.com/darragh0/choptimize) | MIT for the repo | low | The parts that could be reused are small and generic. |
| 53 | [Dyad (dyad-sh/dyad)](https://github.com/dyad-sh/dyad) | Mixed. Root LICENSE: Apache-2.0 for ever | low | Dyad has no one-pass rewrite of the user's prompt. |
| 54 | [f/awesome-chatgpt-prompts (prompts.chat) improve-prompt](https://github.com/f/awesome-chatgpt-prompts/blob/main/src/lib/ai/improve-prompt.prompt.yml) | Dual license, set out in LICENSE. Everyt | low | It is a generic "improve my prompt" template for a public prompt-sharing site, aimed at ChatGPT-style chat and media generation, not at coding agents. |
| 55 | [FIPO](https://github.com/LuJunru/FIPO_Project) | MIT | low | The repo exists, matches the description and is MIT, but there is very little worth copying. |
| 56 | [github/awesome-copilot: boost-prompt skill](https://github.com/github/awesome-copilot/blob/main/skills/boost-prompt/SKILL.md) | MIT | low | It is iterative by design. |
| 57 | [Google Vertex AI zero-shot prompt optimizer](https://cloud.google.com/vertex-ai/generative-ai/docs/learn/prompts/zero-shot-optimizer) | The service is closed and Google hosts i | low | It is a hosted Google Cloud API (Python SDK, GCP IAM setup, Preview) with no visible prompt or rules, so there is nothing to port into a JavaScript Claude Code hook that calls Haiku. |
| 58 | [google-labs-code/stitch-skills: enhance-prompt](https://github.com/google-labs-code/stitch-skills/blob/main/plugins/stitch-utilities/skills/enhance-prompt/SKILL.md) | Apache-2.0 | low | Only the general pattern carries over, and Wingman's own missing-element checklist (target file or symbol, goal, done-check, constraints, report format) can be written in a few minutes without this file. |
| 59 | [hongphuc5497/prompt-enhancer (prompt-enhancer-cli)](https://github.com/hongphuc5497/prompt-enhancer) | MIT | low | It is a single pass and MIT, but the template is generic boilerplate that a team already working on this would write better. |
| 60 | [HumanEvalComm](https://github.com/jie-jw-wu/human-eval-comm) | The GitHub repo has no LICENSE file and  | low | Wingman rewrites the wording of a developer's free-form Claude Code request (e.g. |
| 61 | [ianarawjo/ChainForge](https://github.com/ianarawjo/ChainForge) | MIT | low | ChainForge is a visual prompt-evaluation workbench (a React/TypeScript plus Python app). |
| 62 | [itisrmk/promptenhance](https://github.com/itisrmk/promptenhance) | No LICENSE file in the repo; the README  | low | It only adds context and never rewrites the prompt, while Wingman's goal is to rewrite the wording. |
| 63 | [jameschrisa/claude-prompt-refiner (Claude Code mod)](https://github.com/jameschrisa/claude-prompt-refiner) | None in practice. The repo has no LICENS | low | The prompt is short and generic. |
| 64 | [JialinLi13/ClarEval](https://github.com/JialinLi13/ClarEval) | None. The repo has no LICENSE file, and  | low | Wingman makes one call per prompt and rewrites the prompt's wording. |
| 65 | [kalak-io/prompt-rephraser](https://github.com/kalak-io/prompt-rephraser) | MIT | low | This is a one-pass tool, but it does the opposite of what Wingman needs. |
| 66 | [karanb192/claude-code-hooks, dead-end-registry](https://github.com/karanb192/claude-code-hooks/tree/main/plugins/dead-end-registry) | MIT | low | Wingman's core job is a one-pass Haiku rewrite of a rough prompt. |
| 67 | [Kilo Code (Kilo-Org/kilocode), Enhance Prompt](https://github.com/Kilo-Org/kilocode/blob/main/packages/opencode/src/kilocode/enhance-prompt.ts) | MIT | low | The repo is real, MIT-licensed and actively maintained, and the file does exactly what the searcher said. |
| 68 | [KimYx0207/HookPrompt](https://github.com/KimYx0207/HookPrompt) | MIT | low | It is not a rewriter. |
| 69 | [Learning to Ask / Ask-when-Needed](https://github.com/Mysterchan/learning_to_ask) | Apache-2.0 | low | Each gate check is a single LLM call. |
| 70 | [linshenkx/prompt-optimizer](https://github.com/linshenkx/prompt-optimizer) | AGPL-3.0-only. The LICENSE file says "li | low | The license is AGPL, so we cannot copy anything, only re-derive the ideas in our own words. |
| 71 | [LlamaCoder (Nutlope/llamacoder), architect pre-pass](https://github.com/Nutlope/llamacoder/blob/main/lib/prompts.ts) | MIT | low | Most of the prompt is about React and shadcn app generation, so little of it carries over to rewriting a developer's coding-agent prompt. |
| 72 | [lm-sys/FastChat (llm_judge / MT-Bench)](https://github.com/lm-sys/FastChat/tree/main/fastchat/llm_judge) | Apache-2.0 | low | Nothing here helps Wingman's runtime job, which is a one-pass Haiku rewrite of a developer's prompt. |
| 73 | [luigiluft/claude-prompt-enhancer](https://github.com/luigiluft/claude-prompt-enhancer) | MIT | low | The rewrite template is generic. |
| 74 | [methuz/claude-prompt-improver (marketplace; plugins/prompt-improver)](https://github.com/methuz/claude-prompt-improver) | MIT | low | It does not rewrite the prompt before Claude sees it. |
| 75 | [NAIST-SE/DevGPT](https://github.com/NAIST-SE/DevGPT) | No LICENSE file in the GitHub repo, so a | low | Nothing here can be copied into Wingman's one-pass Haiku rewrite: no template, no rules, no JS. |
| 76 | [navarroangelo/prompy](https://github.com/navarroangelo/prompy) | MIT | low | The design doesn't fit Wingman. |
| 77 | [nidhinjs/prompt-mini](https://github.com/nidhinjs/prompt-mini) | MIT | low | Wingman needs one Haiku call that rewrites a prompt's wording. |
| 78 | [NikhilAsudani-1/claude-market, inline-refiner (Claude Code mod)](https://github.com/NikhilAsudani-1/claude-market) | MIT | low | The repo is real, MIT and small: one plugin, about 330 lines of TSX plus tests. |
| 79 | [obsfx/promptscout](https://github.com/obsfx/promptscout) | MIT | low | Wingman's goal is to rewrite a rough prompt so it is clearer and more complete. |
| 80 | [omkarxpatel/prompt-enhancer](https://github.com/omkarxpatel/prompt-enhancer) | None. The repo has no LICENSE file, and  | low | It is one pass and aimed at Claude Code, but nothing in it can be copied. |
| 81 | [OmniDev (Hugging Face Space kalhdrawi/omnidev, a DeepSite-style builder), /api/enhance](https://huggingface.co/spaces/kalhdrawi/omnidev/blob/main/app/api/enhance/route.ts) | MIT, declared only in the Space README f | low | It is a generic one-paragraph rewrite instruction aimed at web-app and UI generation (colors, themes, responsive UI), not at coding-agent tasks like "run X and report the test result". |
| 82 | [OpenAI Playground prompt-generation meta-prompts (docs, not a repo)](https://developers.openai.com/api/docs/guides/prompt-generation) | No open license. It is an OpenAI docs pa | low | It is a one-pass rewrite, which fits Wingman's single-call limit. |
| 83 | [openai/evals](https://github.com/openai/evals) | MIT | low | OpenAI Evals is a framework for running evals and grading model output. |
| 84 | [openai/openai-cookbook: GPT-4.1 / GPT-5 / Codex prompting guides](https://github.com/openai/openai-cookbook/tree/main/examples/gpt-5) | MIT | low | The repo exists, is MIT and active (77,566 stars, pushed 2026-11-25). |
| 85 | [OpenHands (OpenHands/OpenHands)](https://github.com/OpenHands/OpenHands) | MIT | low | Nothing here rewrites a user's prompt, so there is no template to drop into Wingman. |
| 86 | [PAS (Plug-and-play Prompt Augmentation System)](https://github.com/PKU-Baichuan-MLSystemLab/PAS) | None. The repo has no LICENSE file, and  | low | At inference PAS is one pass: one call produces a supplement, which fits Wingman's additionalContext mode. |
| 87 | [Prompt Optimizer (linshenkx/prompt-optimizer), user-prompt templates](https://github.com/linshenkx/prompt-optimizer/blob/main/packages/core/src/services/template/default-templates/user-optimize/user-prompt-basic_en.ts) | AGPL-3.0-only. The LICENSE file says "li | low | The repo confirms as described: 42,830 stars, last pushed 2026-11-28. |
| 88 | [PRoMPTed (Instances Need More Care)](https://github.com/salokr/PRoPMTed) | None. The repo has no LICENSE or COPYING | low | Wingman can't use this. |
| 89 | [promptfoo/promptfoo](https://github.com/promptfoo/promptfoo) | MIT | low | As a source for Wingman's one-pass rewrite it gives nothing: no rewrite prompt, no rewrite rules, no code that runs inside Wingman. |
| 90 | [Promptions (microsoft/promptions), dynamic prompt middleware](https://github.com/microsoft/promptions/blob/main/apps/promptions-chat/src/services/PromptionsService.ts) | MIT | low | The repo is real and MIT-licensed, but very little of it carries over to Wingman. |
| 91 | [Rephrase and Respond (RaR)](https://github.com/uclaml/Rephrase-and-Respond) | MIT | low | The repo is real and MIT-licensed, and it is one pass: one rephrase call, then the answering call, with no loop. |
| 92 | [Roo Code (RooCodeInc/Roo-Code), ENHANCE support prompt + MessageEnhancer](https://github.com/RooCodeInc/Roo-Code/blob/main/src/core/webview/messageEnhancer.ts) | Apache-2.0 | low | It is a genuine one-pass rewrite with a permissive license, but there is almost nothing in it worth copying. |
| 93 | [RooCodeInc/Roo-Code: ENHANCE support prompt](https://github.com/RooCodeInc/Roo-Code/blob/main/src/shared/support-prompt.ts) | Apache-2.0 | low | It is a confirmed one-pass, single-call enhancer, but there is almost nothing in it to copy. |
| 94 | [severity1/claude-code-prompt-improver](https://github.com/severity1/claude-code-prompt-improver) | MIT | low | It solves a different problem from what the owner wants. |
| 95 | [SpecFix](https://github.com/msv-lab/SpecFix) | None. The repo has no LICENSE file, and  | low | It does not fit Wingman's model. |
| 96 | [tenxengineer/claude-code-enhance](https://github.com/tenxengineer/claude-code-enhance) | MIT | low | This is not a per-prompt hook and not a Haiku call. |
| 97 | [tenxengineer/claude-code-enhance](https://github.com/tenxengineer/claude-code-enhance/blob/main/skills/enhance/SKILL.md) | MIT | low | Wingman can't drop this template in as is. |
| 98 | [thu-coai/BPO (Black-box Prompt Optimization)](https://github.com/thu-coai/BPO) | Apache-2.0 for the code in the repo | low | BPO shows that one-pass prompt rewriting with no feedback loop can work. |
| 99 | [tomsteedman1/better-hook](https://github.com/tomsteedman1/better-hook) | None. The repo has no LICENSE file, and  | low | 1. |
| 100 | [UKGovernmentBEIS/inspect_ai](https://github.com/UKGovernmentBEIS/inspect_ai) | MIT | low | This is a Python eval harness. |
| 101 | [underspec-analysis (What Prompts Don't Say)](https://github.com/malusamayo/underspec-analysis) | None. There is no LICENSE file in the re | low | The repo has no license, so none of the prompt text or code can legally be copied. |
| 102 | [vumichien/claude-code-mods-kit, prompt-enhancer (Claude Code mod)](https://github.com/vumichien/claude-code-mods-kit/tree/main/plugins/prompt-enhancer) | MIT | low | The rewrite logic is one generic instruction sentence. |
| 103 | [waynesutton/promptkit (RePrompt)](https://github.com/waynesutton/promptkit) | None. The repo has no LICENSE or COPYING | low | We can't copy anything because there is no license. |
| 104 | [Continue (continuedev/continue)](https://github.com/continuedev/continue) | Apache-2.0 | none | Continue has no feature that rewrites or improves a user's prompt, so there is nothing to copy for Wingman's one-pass Haiku rewrite. |
| 105 | [disler/llm-prompt-testing-quick-start](https://github.com/disler/llm-prompt-testing-quick-start) | No LICENSE file in the repo and no licen | none | Nothing here rewrites a developer's prompt. |
| 106 | [opencode (anomalyco/opencode, formerly sst/opencode)](https://github.com/anomalyco/opencode) | MIT | none | The repo exists, is MIT-licensed and active (230,103 stars, pushed 2026-11-30, HEAD 9268e29). |
| 107 | [Promptist (Microsoft LMOps)](https://github.com/microsoft/LMOps/tree/main/promptist) | MIT | none | Inference is one pass, but there is nothing to copy for Wingman. |
| 108 | [RAG query rewriting (Rewrite-Retrieve-Read)](https://github.com/xbmxb/RAG-query-rewriting) | None. There is no LICENSE file anywhere  | none | At inference time it is a single pass. |
| 109 | [Void (voideditor/void)](https://github.com/voideditor/void) | Apache-2.0 for Void's own code | none | Wingman needs a prompt that takes a rough developer request and rewrites it in one pass. |

Earlier survey (optimizers, not one-pass rewriters; see `docs/reuse-dspy-promptwizard.md`): [stanfordnlp/dspy](https://github.com/stanfordnlp/dspy) (MIT), [gepa-ai/gepa](https://github.com/gepa-ai/gepa) (MIT), [microsoft/PromptWizard](https://github.com/microsoft/PromptWizard) (MIT).
