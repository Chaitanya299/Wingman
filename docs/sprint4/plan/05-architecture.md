> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 5. System architecture

The system is our own entry point, `wingman`, sitting in front of Claude Code's engine. `wingman` rewrites the prompt, picks the model and effort, and hands the turn to the engine, which does all the actual work.

```mermaid
flowchart TB
    subgraph W["wingman, our entry point (our code, runs locally)"]
        L["Terminal loop<br/>reads your text, shows rewrites"] --> C["Gate and classifier<br/>task type, size, risk, gaps"]
        C --> R["Rewriter<br/>fills the framework's slots or asks you"]
        R --> X["Context manager<br/>pointers, ledger"]
        X --> M["Model router<br/>model and effort per turn"]
    end
    subgraph CC["Claude Code engine (unchanged)"]
        H["Headless run<br/>one per turn"] --> A["Main agent loop<br/>on the chosen model"]
        A <--> S["Subagents<br/>own context, own model"]
        K["Lifecycle hooks<br/>trim output, guide compaction"]
    end
    subgraph F["Files on disk (state kept outside the context window)"]
        P["Project knowledge<br/>CLAUDE.md, rules, skills, subagents"]
        G["Session ledger<br/>goal, decisions, files, checks"]
        D["Decision log<br/>what changed, why, cost, latency"]
        E["Evaluation harness<br/>replays real prompts"]
    end
    M -- "rewritten prompt, model, effort" --> H
    A -- "result, cost, usage" --> L
    K <--> G
    D --> E
```

Read it top to bottom. The developer types into `wingman`, which rewrites the prompt and chooses the model. The Claude Code engine runs the turn and reports the result and its cost. Lifecycle hooks and `wingman` share state through files on disk.

### Components

| Component | Job | Runs | First implementation |
| --- | --- | --- | --- |
| Terminal loop | Read the prompt, show the rewrite and the chosen model, print the result | Every turn | Line-based terminal loop |
| Gate | Decide in milliseconds whether to do anything | Every prompt | Rules: bypass prefix, slash commands, short replies, secret patterns, already-specific prompts |
| Classifier | Label task type, size, risk and missing details | Prompts that pass the gate | Rules first; a Haiku 5.5 call with a JSON schema only when rules are unsure |
| Rewriter | Fill the missing slots, pick a framework, or produce questions for the developer | Classified prompts | Templates over one slot schema |
| Context manager | Add pointers, keep the session ledger, guide compaction, lint always-loaded files | Session start, each turn, tool calls, stop, compaction | Engine code, lifecycle hooks and a `doctor` command |
| Model router | Choose model and effort per turn; price each switch; decide inline or delegate | Every classified prompt | Policy table plus a switch-cost check |
| Session driver | Run the turn on the Claude Code engine; return result, cost and usage | Every turn | `claude -p` with resume, one run per turn |
| Decision log | Record what was changed, why, the cost and the latency | Every turn | One JSON line per event |
| Evaluation harness | Replay real prompts with and without the enhancer | Before any change ships | Script over `claude -p` with JSON output |

### How a Stage B turn works

| Part of a turn | How Stage B handles it |
| --- | --- |
| How a turn runs | A new `claude -p` process resumes the session |
| Rewriting | `wingman` passes the rewritten prompt as the run's prompt |
| Model per turn | `--model` on the resume |
| Effort per turn | `--effort` on the run: `low`, `medium`, `high`, `xhigh` or `max` (and `ultracode`). Available levels depend on the model, so the router checks the level against the model |
| Tool approvals | None live. A permission mode and an allow-list are set up front; anything else is denied |
| Claude's own questions | No one is there to answer |
| Output | Arrives when the run ends, or as a JSON event stream |
| Cost data | Total cost in the JSON result |
| Authentication | Your Claude plan sign-in |

Stage B exists to prove the value quickly and to gather cost data. Its limits, the start-up time on each turn and no live approvals, are what Stage A would fix later.

### One turn, end to end

```mermaid
sequenceDiagram
    autonumber
    actor Dev as Developer
    participant PE as wingman (our entry point)
    participant K as Haiku classifier
    participant CC as Claude Code engine
    participant S as Subagent
    Dev->>PE: types a prompt
    PE->>PE: gate: bypass, secrets, already clear?
    alt clear or bypassed
        PE->>PE: keep the prompt as typed
    else needs help
        PE->>PE: classify with rules
        opt rules unsure
            PE->>K: classify (JSON schema, hard timeout)
            K-->>PE: task type, size, risk, gaps
        end
        opt a needed fact is missing
            PE->>Dev: asks up to three questions
            Dev-->>PE: answers
        end
        PE->>PE: rewrite and add pointers
    end
    PE->>PE: router picks model and effort, prices any switch
    PE-->>Dev: shows rewrite and model (review mode waits)
    PE->>CC: run turn (prompt, model, effort, session)
    opt work is delegated
        CC->>S: Agent tool (scout, builder or helper)
        S-->>CC: short report
    end
    CC-->>PE: result, cost, usage per model
    PE->>PE: update ledger and decision log
    PE-->>Dev: result with evidence
```

Stage B rests on documented behaviour. [Headless mode](https://code.claude.com/docs/en/headless) takes a prompt, a session to resume and a model, and returns JSON that includes the total cost.

### Time and size budgets

These are design targets to validate in Stage B.

| Budget | Our target | Why |
| --- | --- | --- |
| Gate and rules | Under 50 ms | They run on every prompt |
| Classifier or rewrite call | Hard timeout of 4 s, then fall back to the rules result | The developer is waiting. 2 s until 5 December 2026: five live Haiku calls through `claude -p` took 2.4 to 3.3 s each, start-up included |
| Brief size | Usually under 1,200 characters; never over 4,000 | The brief stays in the conversation and is re-sent on every later turn |
| Review step | One keypress to accept, edit, or send as typed | A rewrite must never feel like a toll gate |

Our own plugin gives the closest reference point. In sprint 3's suite, its one Haiku call took 0.70 s of API time at the median and 1.17 s at the 95th percentile once it replied only keep or ask (r007; the numbers are in `docs/STATE.md`). That is API time alone. A `claude -p` call from `wingman` also pays the process start-up.

Two community tools give further reference points. One hook-based improver [reports about 189 tokens added per prompt](https://github.com/severity1/claude-code-prompt-improver). A Haiku-based rewriter [estimates 1 to 3 seconds per call through the API](https://github.com/AnotherSamWithADream/prompt-preflight).

### Why Stage B comes first

Stage B is a small program around one documented command, so it can be in developers' hands within days. It answers the two questions that decide everything else: do rewritten prompts succeed more often, and what does routing really cost. This order follows Anthropic's [agent-building guide](https://www.anthropic.com/engineering/building-effective-agents): find the simplest solution first, and add complexity only when it demonstrably improves results.

### Options not taken

| Option | Why not |
| --- | --- |
| Hooks only | A settings hook cannot replace the prompt or change the model. The plugin's mod hook can replace the text (Section 1), but `prompt.submit` cannot choose the model; a mod can only switch one request (`turn.step`) or a subagent (`agent.spawn`). Hooks stay in the design for context housekeeping only |
| A local proxy that edits API requests | Anthropic's [gateway page](https://code.claude.com/docs/en/llm-gateway) says it does not endorse, maintain or audit third-party gateways, and that features break when a gateway lags behind Claude Code. The screen would also show a model that is not the one answering |
| Slash commands, one per tier | Supported, but the developer does the routing by hand, and the rewriting is limited to fixed templates |
