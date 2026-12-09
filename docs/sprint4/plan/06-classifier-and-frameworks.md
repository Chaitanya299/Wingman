> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 6. Classifier and framework selector

The classifier sorts each prompt into one of 20 task types, and each type maps to one of eight frameworks that fills only the slots that task needs. (ADR-0011, 9 December 2026, adds a 21st, `progress`, for where the work stands; ADR-0012 puts it under question, routed like `codebase_question` but never handed to the scout. This section's tables predate both.) Your original idea of RTF for quick work and CRISPE for exploratory work survives here, as frameworks over one shared schema.

### The gate: when to do nothing

The gate is easy on rewriting and strict about skipping it. Every prompt is rewritten unless it is a control message or passes all five clarity checks. Each skip shows on screen as "sent as written: already clear", so the developer always sees which way it went.

**Always sent as written (control messages):**

- The prompt starts with `/`, or with the bypass prefix (`*` by default).
- The prompt is a short reply to Claude, such as "yes", "continue" or "use option 2".
- The line is a command to `wingman` itself, such as starting a new session or changing a setting.
- The prompt contains something that looks like a key or token. It is sent with a warning and never reaches the classifier.

The plugin in `prompt-enhancer/hooks/` already detects most of these. `gate()` in `lib.js` catches slash commands, `!` commands, harness tags, the `*` bypass, images and short replies. `hasSecret()` and `rewriteSkip()` in `rewrite.js` catch secrets, pastes, over-long drafts and replies to Claude's own question. `engine/gate.ts` imports them (Section 9). The clarity test below is new.

**The clarity test (one point each):**

| Check | Passes when the prompt has | Example that passes |
| --- | --- | --- |
| One action | A single clear verb, not two jobs joined by "and also" | "Rename" |
| A named target | A file, function, command or error message | "`getUser` in `api/users.ts`" |
| A done-check | A test, command or expected output that proves success | "`npm test users` passes" |
| Clear scope | Limits stated, or obvious because it is one small spot | "only this function" |
| No vague words | None of "better", "clean up", "improve", "somehow", "etc.", or an "it" with no clear meaning | — |

| Score | What `wingman` does |
| --- | --- |
| 5 of 5 | Sends it as written |
| 3 or 4 | Light rewrite: adds only the missing pieces and keeps the developer's wording |
| 0 to 2 | Full rewrite with the chosen framework; one question if a key fact is missing |

Why this way: a skipped rewrite that needed one costs a wasted Opus turn, while a rewrite that wasn't needed costs a few seconds of review. So the tie goes to rewriting.

### The slot schema

Every framework in Section 2 reduces to these slots. The rewriter fills a slot only when the prompt left it empty and the task type needs it.

| Slot | Holds | Comes from |
| --- | --- | --- |
| Goal | The outcome, phrased as an action | The prompt |
| Scope | Files, modules or scenario in play | The prompt, then the pointer index |
| Pointers | Paths, commands, a pattern file to imitate | Pointer index, git, ledger |
| Constraints | Rules, each with its reason | The prompt, CLAUDE.md |
| Done when | A check Claude can run and show | Project test commands, the prompt |
| Out of scope | What not to touch | Task-type default, the prompt |
| Output | Format, audience and tone | The prompt; writing tasks only |
| Role | One sentence of expertise | Task-type default; often omitted |
| Options | How many alternatives to compare | Design tasks only |
| Gap | The missing fact to ask about | Classifier |

### Task types and frameworks

The classifier labels each prompt on seven axes, not one. The task type picks the base framework. The other six add or remove pieces of the brief and steer the router.

| Axis | Values | What it changes |
| --- | --- | --- |
| Task type | 20 types, table below | Base framework and workflow |
| Size | tiny · small · medium · large | Large adds a plan step and subagents |
| Risk | low · medium · high (auth, payments, data deletion, migrations, production config) | High adds guardrails, plan mode and a reviewer pass |
| Ambiguity | clear · partly clear · vague | Vague triggers one question, or an interview for large work |
| Context need | none · named files · whole repo · outside docs | Repo-wide sends a scout first; outside docs adds a lookup step |
| Output kind | code change · answer · plan · document · command | Sets the output format block |
| Domain | frontend · backend · data · infra · security · docs · tooling | Sets the role line and which project rules to point at |

**Split jobs.** One prompt can hold two jobs, such as "migrate this Python file to TypeScript and write a commit message". Wingman splits them when the second job is a different tier and can run on its own. The main job runs in the main session on its tier. The side job goes to a subagent on its own tier, which is a separate short session with a fresh context.

| Case | Example | What Wingman does |
| --- | --- | --- |
| Side job on a lower tier, needs only the result | Migration + commit message | Main job on Opus. When it finishes, the helper subagent on Haiku gets the diff and writes the message. |
| Side job on a lower tier, independent | Feature + summarise yesterday's logs | Both start together: main job on Opus, helper on Haiku |
| Second job needs the main job's full context | Fix + add a test for it | Kept together in one brief, in the main session. The test writer needs the reasoning behind the fix. |
| Both jobs on the same tier | Two small edits | Kept together in one brief |

Why a subagent and not a model switch: switching the main session to Haiku for a commit message would throw away Opus's cache, and the next Opus turn would re-read the whole conversation. A subagent leaves the main session's model and cache alone. It only receives what it needs, such as the diff, so it costs very little.

The review screen shows each job with its model, for example "1. Migrate `utils.py` to TypeScript: Opus · 2. Commit message: Haiku (after 1)". The developer can merge them back into one job with a single key.

**Framework library.** Four public frameworks plus four of our own, each built for a kind of coding work:

| Framework | Slots it fills | Best for |
| --- | --- | --- |
| Minimal (RTF) | Role, task, format | Small, clear jobs that need one or two missing facts |
| RISEN | Role, instructions, steps, end goal, narrowing | Building and changing code with a known shape |
| CRISPE | Capacity, request, insight, statement, personality, experiments | Open questions with several possible answers |
| CO-STAR | Context, objective, style, tone, audience, response | Writing meant for people |
| Investigate (ours) | Symptom, how to reproduce, hypotheses, evidence to gather, fix, proof | Bugs whose cause is unknown |
| Spec (ours) | Goal, acceptance criteria, pattern to copy, out of scope, check | New features and API work |
| Teach (ours) | What to explain, what the developer already knows, an analogy, a small example | Learning a concept or a part of the codebase |
| Plan (ours) | Goal, constraints, steps, order and dependencies, risks | Breaking big work into steps before any code |

**Task types.** Rules score signals for each type. The top score wins when it leads by a clear margin. Otherwise one Haiku call decides.

| Task type | Typical signals | Framework | Tier hint |
| --- | --- | --- | --- |
| Quick edit | Rename, typo, one line, a named file | Minimal | Sonnet |
| Bug fix (cause known) | "fix", error text with a file and line | RISEN | Sonnet |
| Debug (cause unknown) | "sometimes", "randomly", "no idea why", stack trace without a clear spot | Investigate | Opus |
| Performance | "slow", "memory", "timeout", "optimise" | Investigate, measure first | Opus |
| Security | "vulnerability", "auth", "injection", "secrets", "permissions" | Investigate + guardrails | Opus |
| Feature | "add", "implement", "support", several files | Spec | Opus, Sonnet if small |
| UI change | "button", "page", "layout", "CSS", component names | Spec with a visual check | Sonnet |
| API or integration | "endpoint", "webhook", "SDK", a service name | Spec + outside docs | Opus |
| Refactor | "refactor", "split", "extract", "tidy" | RISEN, behaviour must not change | Sonnet, Opus if large |
| Migration or upgrade | "migrate", "upgrade", version numbers | Plan, then RISEN per step | Opus |
| Tests | "add tests", "cover", "flaky" | RISEN with a test to copy | Sonnet |
| Codebase question | "how does", "where is", "what calls" | Minimal, answer with file references | Sonnet via scout (the built-in Explore would use the main model) |
| Concept question | "explain", "what is", "why do we" | Teach | Sonnet |
| Design decision | "should we", "best way", "architecture", "vs" | CRISPE | Opus |
| Planning | "plan", "break down", "roadmap", "steps to" | Plan | Opus |
| Code review | "review", "check this", a diff or PR link | Minimal, with review criteria: report only real problems | Opus reviewer |
| Writing | README, PR description, docs, release notes | CO-STAR | Sonnet |
| Data or scripts | "SQL", "query", "script", "CSV", "parse" | Minimal + sample input and output | Sonnet |
| DevOps or config | "CI", "Docker", "deploy", "env", YAML files | RISEN + guardrails | Sonnet, Opus if high risk |
| Housekeeping | Commit message, changelog, formatting, summarise logs | Minimal | Haiku |

**How the axes change the brief.** These rules run after the framework is chosen, in this order:

1. **Ambiguity vague:** ask one question before rewriting, or start an interview for large work.
2. **Risk high:** add "do not touch" limits, ask for a plan before edits, and add a reviewer pass at the end.
3. **Size large:** add a plan step and split the work across subagents.
4. **Context need repo-wide:** send the scout first and put its summary in the brief.
5. **A matching file exists:** add it as an example to copy (few-shot).
6. **Hard reasoning:** for debug, design and security, ask Claude to list hypotheses before acting.
7. **Domain:** set the role line, for example "senior backend engineer working in this repo".

Why seven axes instead of one label: the task type alone can't tell a one-line config fix from a production database migration. Risk and size catch that difference, and the router uses the same labels, so the model choice and the brief always agree.

A prompt that is too vague to classify is not forced into a type. The entry point then asks the developer itself, with at most three questions, before the turn starts. For large features it suggests the interview pattern from Anthropic's best practices: Claude interviews the developer, writes a spec file, and a fresh session implements it.

### Classifier output

The classifier returns one small JSON object. Rules and the Haiku call produce the same shape, so the rest of the engine does not care which one ran.

```json
{
  "prompt": "fix the login",
  "clarity_score": 1,
  "gate": "full_rewrite",
  "task_type": "bug_fix",
  "second_type": null,
  "framework": "RISEN",
  "size": "medium",
  "risk": "high",
  "ambiguity": "vague",
  "context_need": "named_files",
  "output_kind": "code_change",
  "domain": "backend",
  "confidence": 0.82,
  "decided_by": "rules",
  "missing": ["symptom", "done_check"],
  "mentions": { "files": [], "symbols": ["login"], "has_check": false },
  "modifiers": ["ask_one_question", "guardrails", "plan_before_edit", "reviewer_pass"],
  "tier_hint": "opus",
  "topic_shift": false
}
```

How `wingman` uses each field:

- `clarity_score` and `gate` come from the gate: 5 sends as written, 3 or 4 means a light rewrite, 0 to 2 a full rewrite.
- `task_type`, `second_type` and `framework` choose the template.
- `size`, `risk`, `ambiguity` and `context_need` add the `modifiers`. Here, login counts as auth, so risk is high, which adds guardrails, a plan and a reviewer. No symptom was given, so `wingman` asks one question first.
- `output_kind` and `domain` set the format block and the role line.
- `confidence` and `decided_by` show whether the rules decided or a Haiku call was needed. A Haiku call is made when confidence is below 0.7 or the top two types are close.
- `missing` feeds the rewriter. `tier_hint` and `risk` feed the router. `topic_shift` feeds the context manager.

### Where each technique lives in Claude Code

Most techniques from Section 2 are already built into Claude Code. The enhancer's job is to trigger the right one, not to re-implement it in prompt text.

| Technique | How it is applied here |
| --- | --- |
| Zero-shot | Default. Most briefs carry no examples |
| Few-shot | A pointer to an existing file to imitate; inline examples only for output formats |
| Role | One line in the brief, or the system prompt of a subagent |
| Delimiters | The fixed tags of the brief |
| Chain of thought | Effort level. Not a "think step by step" line |
| Prompt chaining | Explore, plan, implement, verify as separate steps; a spec file between sessions |
| Self-critique | A stop-time check, or a reviewer subagent with a fresh context |
| Tree of thoughts | The CRISPE framework's options slot, run in plan mode |
| Self-consistency | Off by default. Optional parallel reviewers for high-stakes changes |
| ReAct | Claude Code's own loop |
| RAG | Just-in-time reading through pointers; MCP servers for external data |
| Structured output | A JSON schema in scripted runs |
| Meta-prompting | The enhancer itself, plus offline tuning of its templates |
| DSPy | Later phase: tune the classifier prompt and templates against the evaluation set |
