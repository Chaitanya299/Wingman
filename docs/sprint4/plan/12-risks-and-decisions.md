> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 12. Risks, trade-offs and open questions

The largest risk is a confident wrong rewrite, because current models follow instructions literally and the rewritten prompt is now what Claude receives. The second is cost and upkeep: every model switch has a price, and we now own a front end.

### Risks

| Risk | Why it matters | Mitigation |
| --- | --- | --- |
| Wrong assumptions in the rewrite | A vague prompt lets Claude explore; a wrong brief sends it the wrong way with authority. Sprint 3 measured this for the plugin: rewording without a question scored worse than the typed prompt | Ask instead of inventing; keep the original inside the message; verify every pointer exists; review mode; the Phase 1 gate |
| The test project's own setup | Jarvis's voice persona and hooks load in every headless run made in it | The baseline checks that runs stay silent; any change to Jarvis needs the developer's yes |
| Plan limits run out sooner | Everything, including the enhancer's own Haiku calls, draws on the same plan limits as normal Claude use | Rules first; rare model calls; routine work on cheaper tiers; fall back to another model family when one limit is hit |
| We own a front end | Claude Code's own screen gains features with every release, and developers will miss whatever ours lacks | Start with the thin Stage B loop, so tools, permissions, sessions and skills come from Claude Code itself; keep plain `claude` usable on the same project |
| Switch costs surprise people | A late upward switch re-reads the whole conversation uncached | Size each switch; switch at task boundaries; show the size before a heavy upward switch |
| Reasoning is lost across a switch | Thinking blocks are tied to the model that wrote them, so the next model may not see them | Switch at task boundaries; carry state in the ledger and the brief, not in hidden reasoning |
| No live approvals in Stage B | A needed tool call is denied instead of asked about | A sensible allow-list; show denials; one-key re-run |
| Delay on every prompt | A second of waiting on each message is felt all day | Gate first, rules before any model call, hard timeouts, fail open |
| Quality loss on cheaper models | Anthropic's benchmarks show real score drops with Haiku workers | Haiku only for checkable housekeeping; routes validated on the evaluation set |
| Platform changes | Command flags and model line-ups change between releases | Pin versions; contract tests on the driver |
| The tool hides a skills gap | Anthropic's study ties success to the user's own understanding of the problem | Show every rewrite so developers learn the pattern; ask questions that surface missing knowledge |

### Trade-offs we are accepting

| We gain | We give up |
| --- | --- |
| True rewriting of every prompt | The stock Claude Code screen for daily work |
| A real model choice on every turn | A free prompt cache; each switch is paid for |
| Cost and cache data for every turn | The simplicity of a plugin with no app to maintain |
| Fast, predictable classification from rules | Some accuracy on prompts the rules can't place; a Haiku fallback call covers those |
| Evidence before every default | A slower first month, spent on the evaluation set |

### Decisions settled on 4 December 2026

| Question | Decision | What it means for the build |
| --- | --- | --- |
| Which plan? | Team plan | `wingman` signs in with the Team seat, no API key. Fable use counts against the plan itself, with no extra usage credits (confirmed by the developer). |
| Who uses it? | Only the developer | No sharing or branding rules to clear. No multi-user config. |
| Switch cost | Measure it | Phase 0 records how much of the plan's limit one uncached re-read uses, on Opus, Sonnet and Haiku. The router's thresholds come from those numbers. |
| Default tier when unsure | Opus 5.5 | Expert stays the default. The router moves down only for clearly routine work. |
| Cache after switching back | Test it | Phase 0 test: Opus, then Sonnet, then Opus again within the one-hour cache lifetime. Record whether the second Opus turn reads from cache. |
| Reasoning across switches | Test it | Phase 0 test: ask a question that needs earlier thinking after each switch. Record whether the answer shows the earlier reasoning or only the visible text. |
| Review or automatic | Review by default; automatic when busy | Before sending, `wingman` shows the chosen framework, the rewritten prompt and what it added. One key sends it, one edits it, one sends the original. Automatic mode (wingman --auto, or a key to toggle mid-session) sends at once and prints one line: framework, model and what was added. The full rewrite stays in the log to read later. |
| Language | TypeScript on Bun | TypeScript also keeps Stage A open for later, since the Agent SDK has no Rust version. Bun compiles it into a single binary that starts in milliseconds. Rules run in-process, so most prompts get no model call. |
| Logging prompt text | Local only | The decision log keeps the framework, tier, tokens and cost for every turn. Prompt text stays on this machine only, is deleted after 30 days, and a `--no-text` flag turns it off. |
| Where the code lives | The project root, beside the earlier work | Stage B's folders and `package.json` go in the folder that holds `docs/sprint4/`. The Bun package is named `wingman`, because `prompt-enhancer` is already the plugin's name. Section 9 has the layout. |
| Earlier code | Reuse it | Stage B imports or ports the plugin's gate, skip rules and checks, and the no-key model call and evaluation method from `tools/judge/` and `prompt-enhancer/evals/`. The old files stay unchanged, and the plugin stays installed. Section 9 lists each piece. |
| Test project | Jarvis, at `~/jarvis` | Made a git repo on 4 December 2026 so worktrees can be made from it. Live tests run only in worktrees under `~/jarvis-worktrees/`. |
| Rewording risk | Build it anyway | Sprint 3 found that rewording without a question scored worse than the typed prompt (ADR-0008). The developer chose to build Stage B's framework rewrites regardless. The Phase 1 gate decides whether they stay on. |
| Architecture record | ADR-0009 | `docs/decisions/0009.md` records the Stage B entry point. It changes ADR-0008 only for prompts sent through `wingman`; the plugin keeps ADR-0008. |

Speed note: the slow parts are Claude Code starting each headless turn and the model's reply, not the language. Stage A, under Future: to be built, would remove the per-turn start-up, which is the biggest speed gain.
