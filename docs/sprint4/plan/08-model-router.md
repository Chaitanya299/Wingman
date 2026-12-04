> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 8. Model router

The router sets the model and effort for every turn, and it treats a model switch as a purchase: it switches only when the expected gain is worth re-reading the conversation uncached. Inside a turn, Claude can still hand self-contained pieces to subagents on cheaper models.

### Tiers

| Tier | Model | Listed price per million tokens, input / output | Work it gets |
| --- | --- | --- | --- |
| Housekeeping | Haiku 5.5 | From $0.10 / $0.50 | The enhancer's own classification; commit messages, changelogs, formatting, log triage, simple lookups |
| Standard | Sonnet 5.5 | $2 / $10 | Well-specified implementation, test writing, codebase search and summaries, mechanical changes |
| Expert | Opus 5.5 | $4 / $20 | Architecture, subtle bugs, ambiguous requirements; the tier used when the classifier is unsure |
| Specialist | Fable 5.2 | $8 / $40 | Autonomous runs lasting hours; only on explicit request |

Opus 5.5 is the default tier because Claude Code's default model alias resolves to it on most accounts, and Anthropic's model guide says most workloads start there. Anthropic's cost page gives the other view: Sonnet handles most coding tasks well for less. The policy file sets which one a team starts from.

### What a switch costs

Each model keeps its own prompt cache. After a switch, the next request re-reads the whole conversation at the new model's full input price. Staying on the same model would have read it from the cache at a much lower rate.

| Switching to | Listed input price per million tokens | Re-reading a 150,000-token conversation costs at least |
| --- | --- | --- |
| Haiku 5.5 | From $0.10 | $0.02 |
| Sonnet 5.5 | $2 | $0.30 |
| Opus 5.5 | $4 | $0.60 |
| Fable 5.2 | $8 | $1.20 |

The real figure is a little higher, because the re-read is also written to the new model's cache. Fable 5.2's [listed rates](https://platform.claude.com/docs/en/models/fable-5-2/whats-new-fable-5-2) show the size of the gap: $0.20 per million tokens to read from cache, $8 for plain input and $10 for a five-minute cache write.

On a Claude plan nothing is billed per token, so these dollar figures are not charges. They are still the best available yardstick for how heavy a switch is. Phase 1 should check them against the plan usage that `/usage` reports before and after a switch.

Three things follow from the numbers:

- **Early switches are nearly free.** At the start of a session or task there is little to re-read.
- **Switching down is cheap; switching up late is not.** A long conversation moved to Haiku costs cents. Moved to Opus or Fable, it costs real money on every switch.
- **Flip-flopping multiplies the cost.** Each change pays again. Whether a return to an earlier model finds its cache still warm is not documented, so Phase 1 must measure it.

A switch can also cost reasoning. Anthropic documents that thinking blocks are tied to the model that produced them, and that moving off Fable 5.2 loses its reasoning for those turns. The new model still sees the messages, the tool results and the code.

### Routing decision

```mermaid
flowchart TD
    A["Classified prompt"] --> B{"New session or new task?"}
    B -- Yes --> C["Pick the tier for this task, nothing to re-read"]
    B -- No --> D{"Tier differs from the current model?"}
    D -- No --> E["Stay, adjust effort if needed"]
    D -- Yes --> F{"Which direction?"}
    F -- Down --> G{"Several routine turns ahead?"}
    G -- Yes --> H["Switch down"]
    G -- No --> I["Stay, or delegate the piece to a subagent"]
    F -- Up --> J{"Model had context, tried, and failed?"}
    J -- Yes --> K["Switch up, show the re-read cost"]
    J -- No --> L["Raise effort or fix the brief first"]
```

The rules behind the diagram:

- **Choose freely at boundaries.** A new task gets the tier its classification calls for. Starting a fresh session per task is often the cheapest route, and it matches Anthropic's advice to clear context between unrelated tasks.
- **Stay put within a task.** After a switch, the router keeps the model until the task ends unless one of the next two rules fires.
- **Switch down for routine stretches.** Anthropic's model and effort guide suggests dropping to a smaller model once the work has been routine for a while.
- **Switch up on evidence.** The same guide gives the test: if Claude had the right context, tried properly and was still wrong, use a stronger model. If it skipped files or tests, raise effort. If the prompt was vague, fix the brief.
- **Delegate one-off pieces.** A single search or housekeeping step inside a hard task goes to a subagent with its own model. The main conversation's cache is untouched.
- **Reach for effort first.** On current models with an API key or a Claude plan, changing effort keeps the cache.

### What the evidence says to expect

Anthropic publishes measured results for these patterns, and they argue for a cautious router ([cost and intelligence guide](https://platform.claude.com/docs/en/about-claude/models/optimizing-for-cost-and-intelligence)).

| Pattern | Measured result | What we take from it |
| --- | --- | --- |
| Opus 5.5 orchestrating Sonnet 5.5 subagents, fan-out search task | Same score as Opus alone at medium effort, 31% lower cost | Sonnet is a sound tier for delegated search and specified builds |
| Opus 5.5 orchestrating Haiku 5.5 subagents, same task | Score 0.677 against 0.827 for Opus alone, at about a quarter of the cost | Haiku only for work whose output is cheap to check |
| Opus 5.5 with Haiku 5.5 subagents, coding benchmark | 32% lower cost, pass rate about 4 points lower | Delegating down is a trade, not a free saving |
| Opus 5.5 with a Fable 5.1 advisor, coding benchmark | 1.7 points higher at about 2.1 times the cost; in other tests the working model rarely consulted the advisor | Treat the advisor feature as an experiment, not a default |
| Delegation on a single dependent chain of work | The single model at lower effort did better | Do not delegate steps that depend on each other |

### Mechanisms and their cache cost

| Mechanism | Stage | Scope | Effect on the prompt cache |
| --- | --- | --- | --- |
| `--model` on a resumed headless run | B | From that turn on | Full re-read on the new model |
| `setModel()` between turns | A | From the next model call on | Full re-read on the new model |
| New session for a new task | B and A | The whole task | Nothing to re-read; project context is cached afresh |
| `--effort`, or a runtime effort setting | B and A | Turn or session | Kept on current models with an API key or a Claude plan |
| Subagent `model` field | B and A | One delegated piece | Parent cache untouched; the subagent builds its own |
| Mod `turn.step` or `agent.spawn` hook | A, or a plugin | One request, or one subagent | A switch like any other. Not used in Stage B |
| Fallback model option | A | When the main model is overloaded | A switch like any other |
| Advisor model | B and A | Decision points Claude chooses | Toggling keeps the cache; each consult re-reads the transcript uncached. Experimental |

### Guardrails

- **Show every switch.** `wingman` prints the model before each turn. It asks before an upward switch whose estimated re-read passes a set size.
- **Respect organisation limits.** The router reads the allowed-models setting and never proposes a model outside it.
- **Never route risky work down.** Changes to authentication, migrations, payments or infrastructure stay on the Expert tier or higher.
- **Fall back across model families.** When the plan's limit for one model family is reached, the router moves to a tier in another family. Anthropic's cost page says a switch outside the limited family keeps the developer working.
- **Cap each run.** Every run carries a budget limit, through the headless budget flag. On a plan the figure is a list-price estimate, used as a ceiling on how much one run may consume.
- **Check effort against the model.** Effort levels are `low`, `medium`, `high`, `xhigh` and `max` (`ultracode` also exists; Wingman does not pick it), and the levels a model accepts depend on the model, so the router never passes one the chosen model lacks.
- **Log the real numbers.** Each turn's cache-read and cache-write tokens per model go into the decision log, so the switch-cost estimate can be checked against what happened.
- **Re-check at each model release.** Anthropic notes that capability gaps and price ratios move with every release.
