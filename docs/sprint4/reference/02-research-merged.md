> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 2. Consolidated research from the four write-ups

The four write-ups name 14 frameworks and about 20 techniques, but they reduce to five shared slots and 16 techniques. The write-ups are AI-generated summaries, so this section treats them as leads. Section 3 checks the important claims against Anthropic's own documentation.

The write-ups are labelled as you labelled them, in attachment order: Gemini, ChatGPT, Grok, DeepMind.

### Frameworks, merged

| Framework | Parts | Best for | Named by |
| --- | --- | --- | --- |
| RTF | Role, Task, Format | Quick everyday prompts | Gemini, ChatGPT, Grok |
| CO-STAR | Context, Objective, Style, Tone, Audience, Response | Writing where reader and voice matter: docs, reports, tutorials | ChatGPT, Grok |
| RISEN | Role, Instructions, Steps, End goal, Narrowing | Multi-step work with limits: debugging, reviews, workflows | Gemini, ChatGPT, Grok |
| CRISPE | Capacity or role, Insight, Statement, Personality, Experiment | Brainstorming and exploring options | All four |
| CORE | Context, Objective, Role, Example | Short tasks where one or two examples set the style | Gemini |
| APE, TAG, RACE, CRAFT, CREATE | Variations of role, task, goal and format | Same jobs as RTF and CO-STAR | Gemini, Grok |
| CLEAR | Concise, Logical, Explicit, Adaptive, Reflective | A quality checklist for any prompt, not a template | DeepMind |
| UPAR | Understand, Plan, Act, Reflect | A reasoning sequence for the model to follow | DeepMind |
| DSPy | Task definition plus a metric; an optimizer searches for the best prompt and examples | Automated prompt tuning once you have test data | DeepMind |

Three things stand out once the duplicates are gone:

- **The frameworks are the same five slots.** Role, task, context, constraints and output format appear in every one. Examples are an optional sixth. Grok's write-up says this directly.
- **The write-ups disagree on CRISPE.** Three different letter expansions appear. The only stable part is the last slot, Experiment, which asks for several options. That slot is the useful part.
- **DSPy, CLEAR and UPAR are different kinds of thing.** DSPy is a tuning tool, CLEAR is a review checklist and UPAR is a reasoning order. None of them is a prompt template to select at runtime.

### Techniques, merged

| Technique | What it does | Use when | Cost |
| --- | --- | --- | --- |
| Clear, specific instructions | States what, for whom, in what format, within what limits | Always | None |
| Positive framing | Says what to do instead of what to avoid | Always | None |
| Zero-shot | Instruction with no examples | Simple, common tasks | None |
| Few-shot | Shows 1 to 5 input and output pairs | Format, tone or schema must be consistent | Longer prompt; the model may copy examples too closely |
| Role or persona | Assigns expertise and viewpoint | Domain tone or specialist judgement matters | None |
| Delimiters and tags | Separates instructions, context and input | Any prompt with pasted material | None |
| Structured output | Fixes the reply to JSON, a table or named sections | Another program or step reads the result | Less room for nuance |
| Chain of thought | Asks for step-by-step reasoning before the answer | Logic, maths, multi-part diagnosis | More tokens; partly redundant on reasoning models |
| Prompt chaining | Splits one job into stages; each output feeds the next | Research, plan, build, verify workflows | More calls, more latency |
| Self-critique | Model reviews and improves its own draft | Quality matters more than speed | A second pass |
| Self-consistency | Runs several reasoning attempts and takes the majority | High-stakes reasoning | Several times the cost |
| Tree of thoughts | Explores and compares several approaches | Architecture choices, open-ended planning | High token and time cost |
| ReAct | Loops reason, act with a tool, observe | Agents that use tools | Needs permission controls |
| RAG | Grounds the answer in retrieved documents | Private or current knowledge | Retrieval quality limits the answer |
| Context engineering | Chooses what information the model sees, and when | Coding agents and long sessions | Design effort |
| Meta-prompting | Uses a model to critique and rewrite a prompt | Iterating on prompts | An extra call |

Minor techniques named once each: least-to-most prompting, generated knowledge, directional stimulus, instruction hierarchy, and embedding a set of principles for the model to check itself against.

### Practices all four agree on

- Treat prompts as code: version them, test them, and be able to roll back.
- Test against a fixed set of real examples, including messy ones. One good result proves little.
- Avoid contradictions such as asking for both brief and exhaustive.
- Match the technique to the task and the model. Reasoning models need less step-by-step scaffolding.
- Tool-using agents need controls outside the prompt. A well-written prompt cannot stop an unauthorised action.

### What ChatGPT's write-up ranks first

For an engineer building on Claude Code, it puts context engineering, prompt chaining, few-shot examples and structured output ahead of every framework. Section 3 shows Anthropic's guidance points the same way.
