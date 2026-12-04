> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 3. What Anthropic recommends

Anthropic's guidance for current Claude models favours plain, specific instructions and tight context over elaborate prompt templates. This section covers the five sources that shape the design, and ends with where the four write-ups are out of date.

### 3.1 Prompting current Claude models

Source: [Prompting best practices](https://platform.claude.com/docs/en/build-with-claude/prompt-engineering/be-clear-and-direct), the reference for Fable 5.2, Opus 5.5, Sonnet 5.5 and Haiku 5.5.

| Guidance | What it means for the enhancer |
| --- | --- |
| Be clear and direct. If a colleague with little context would be confused, Claude will be too | Check each prompt for what, where, and what done looks like |
| Explain why a rule exists; the reason helps Claude generalise | Keep the user's reason. Write constraints with their reason attached |
| Use 3 to 5 varied examples, wrapped in tags | Add examples only when format matters. In code tasks, point to an existing file as the example |
| Separate instructions, context and input with XML tags | The brief uses a small set of fixed tags |
| Put long documents first and the question last; up to 30% better in their tests | Never paste documents into the brief. Inject pointers and let Claude read |
| One sentence of role is enough | The role slot is one line, not a persona paragraph |
| A general instruction to think carefully often beats a hand-written step plan | Do not inject step-by-step scripts by default. Raise effort instead |
| Capitalised warnings such as CRITICAL or MUST now cause over-reaction | Briefs use normal sentences |
| Newer models follow instructions literally | Phrase the goal as an action, and never add an instruction we are unsure about |
| Models tend to add unrequested files and abstractions | Each build brief states what is out of scope |

### 3.2 Claude Code best practices

Source: [Best practices for Claude Code](https://code.claude.com/docs/en/best-practices). The page states that most of its advice follows from one constraint: the context window fills quickly, and output quality drops as it fills.

The page names four ways to make a prompt specific. These become the core of the brief:

- **Scope the task:** which file, which scenario, which testing preference.
- **Point to sources:** name the place that can answer the question, such as git history.
- **Reference existing patterns:** name a file in the codebase to imitate.
- **Describe the symptom:** what the user sees, the likely location, and what fixed looks like.

The other practices that matter here:

- **Give Claude a check it can run.** A test, a build or a screenshot comparison lets Claude iterate without the developer acting as the checker.
- **Explore, then plan, then code.** Skip the plan when the change could be described in one sentence.
- **Clear context between unrelated tasks.** After two failed corrections on the same issue, start a fresh session with a better prompt.
- **Use subagents for investigation.** They read in a separate window and return a summary.
- **Keep CLAUDE.md short.** The docs set a target of under 200 lines and say an over-long file causes rules to be ignored.
- **Vague prompts are sometimes right.** When exploring, an open question can surface things the developer did not think to ask.

### 3.3 How Anthropic's teams and users work

The [June 2026 research report](https://www.anthropic.com/research/claude-code-expertise) covers about 400,000 sessions from about 235,000 people. Novice sessions reached verified success 15% of the time. Intermediate and expert sessions reached 28 to 33%. The expertise rating draws on how precisely users frame directions, what they ask Claude to verify, and whether they correct it.

An earlier article, [How Anthropic teams use Claude Code](https://claude.com/blog/how-anthropic-teams-use-claude-code) (July 2025), reports the same habits in practice. Teams feed in stack traces, documentation and screenshots. They consolidate knowledge in CLAUDE.md files. They treat the tool as a collaborator and adjust the prompt when a result falls short.

### 3.4 Context engineering

Source: [Effective context engineering for AI agents](https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents) (September 2025). The article treats context as a limited attention budget and aims for "the smallest set of high-signal tokens" that gets the result.

- **Just-in-time retrieval:** keep lightweight identifiers such as file paths, and load content through tools only when needed.
- **Claude Code's hybrid:** CLAUDE.md loads up front; everything else is found with search tools at run time. This avoids stale indexes.
- **Compaction:** summarise a long conversation and continue from the summary.
- **Structured notes:** the agent writes progress to a file outside the window and reads it back later.
- **Subagents:** a worker may use tens of thousands of tokens and return a summary of about 1,000 to 2,000.

### 3.5 Models and effort

Sources: [Choosing the right model](https://platform.claude.com/docs/en/about-claude/models/choosing-a-model), the [models overview](https://platform.claude.com/docs/en/models/overview), and [Choosing a model and effort level in Claude Code](https://claude.com/blog/claude-model-and-effort-level-in-claude-code) (July 2026).

| Model | Anthropic's positioning | Listed price per million tokens, input / output |
| --- | --- | --- |
| Haiku 5.5 | Lowest latency and price; classification, extraction, routing, subagent tasks | From $0.10 / $0.50 |
| Sonnet 5.5 | Everyday coding and agent work; precisely described edits and mechanical changes | $2 / $10 |
| Opus 5.5 | Long-running agentic coding; subtle bugs, unfamiliar domains, architecture decisions | $4 / $20 |
| Fable 5.2 | Highest capability; agent sessions that run for hours | $8 / $40 |

Four points from these sources drive the router:

- **Effort is often the better lever.** The model guide says tuning effort frequently beats switching models, and the blog advises using the default effort for most tasks.
- **Diagnose before escalating.** If Claude had the right context, tried properly and was still wrong, use a stronger model. If it skipped files or tests, raise effort. If the prompt was vague, fix the context first.
- **Delegation has measured results.** On an Anthropic defect-search benchmark, Opus 5.5 with Sonnet 5.5 subagents matched Opus 5.5 alone at medium effort for 31% less cost. With Haiku 5.5 subagents the score fell from 0.827 to 0.677 ([cost and intelligence guide](https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence)).
- **Tune one model first.** The same guide says to add a second model only if the pairing beats the single model across its whole effort range on your own workload.

### 3.6 Where the write-ups are out of date

| Claim in the write-ups | Current Anthropic guidance |
| --- | --- |
| Ask for step-by-step reasoning; it dramatically improves accuracy | Current models reason adaptively by default. A general instruction works better than scripted steps, and effort controls depth |
| Give the model a detailed persona | One sentence of role helps; the rest of the effort belongs in context |
| Prefill the start of the response to force a format | Prefilled responses are not supported from Claude 4.6 models onward and return an error |
| Use self-consistency or tree of thoughts for hard problems | No Claude Code guidance recommends them. The closest built-in equivalents are plan mode and a review by a fresh-context subagent |
| ReAct must be set up for agents | Claude Code already runs a reason, act, observe loop. There is nothing to add |
