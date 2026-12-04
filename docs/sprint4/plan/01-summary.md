> Part of the Wingman plan. Index: [../plan.md](../plan.md). Section numbers match the index, so "Section 8" means `plan/08-model-router.md`.

## 1. Summary and recommendation

Build the enhancer as our own entry point to Claude Code, called `wingman` in this plan. Because `wingman` receives the prompt before Claude Code does, it can truly rewrite it and choose the model for every turn. It is built as a thin wrapper over headless mode (Stage B). A terminal app on the Agent SDK (Stage A) waits under Future: to be built, until Stage B is complete.

### Why an entry point and not hooks

Hooks were the first design, built as the plugin in `prompt-enhancer/`. Two documented limits rule out the standard hooks in settings files for what you want, and an entry point removes both.

| Requirement | Limit with hooks | How the entry point delivers it |
| --- | --- | --- |
| Rewrite the prompt before Claude sees it | A prompt-submit hook in settings can block a prompt or add context beside it. It [cannot replace the prompt](https://code.claude.com/docs/en/hooks); it only adds `additionalContext` beside it. The plugin in this folder is a mod, and its `prompt.submit` hook can replace the text: rewrite mode did so under ADR-0007 | `wingman` composes the message itself, so the rewritten prompt is what Claude receives |
| Choose the model per prompt | No settings hook can change the model. A mod's `prompt.submit` cannot either: its input and result have no `model` field. A mod's `turn.step` can send one request to another model, and `agent.spawn` can set a subagent's model | `wingman` passes `--model` on each turn |
| Pick a framework per task | Not a platform limit | One internal slot schema with eight frameworks: RTF, RISEN, CRISPE and CO-STAR, plus four of our own |

One cost survives the change. Each model has its own prompt cache, so after a switch the next request [recomputes the full conversation uncached](https://code.claude.com/docs/en/agent-sdk/configuration) at the new model's rates. The router therefore prices each switch before making it. Section 8 has the rule.

### The build stage

| Stage | What it is | How a turn runs | Size | What it adds |
| --- | --- | --- | --- | --- |
| B. Headless wrapper | A small command-line loop around `claude -p` | One headless run that resumes the session with the rewritten prompt, model and effort | Days | Proof of value; cost data for every turn |

The enhancer engine is kept separate from the driver that talks to Claude Code. A later driver, such as Stage A, can reuse everything built here.

### What gets built

| Part | Job | First version |
| --- | --- | --- |
| Entry point `wingman` | Read the prompt, show the rewrite and the model, run the turn, show the result | Stage B loop |
| Enhancer | Decide whether a prompt needs help, classify it, rewrite it or ask a question | Rules; a Haiku call only when rules are unsure |
| Context manager | Keep the always-loaded files lean, inject pointers instead of file contents, carry state across compaction | Lint command, session ledger file, compaction hooks |
| Model router | Choose model and effort for each turn, pricing every switch | Policy table plus a switch-cost check |
| Evaluation harness | Prove each feature beats the baseline before it is on by default | Replay of real prompts with and without the enhancer |

### Why this is worth building

Anthropic studied about 400,000 Claude Code sessions. People made about 70% of the planning decisions, and Claude made about 80% of the execution decisions. Sessions rated intermediate or expert reached verified success about twice as often as novice sessions, and that rating reflects how precisely people frame the task ([Anthropic research, June 2026](https://www.anthropic.com/research/claude-code-expertise)).

That is the gap the enhancer targets: the planning side of the prompt. It has a hard limit, though. It can organise what the developer knows, and it can look things up in the repository. It cannot supply knowledge that nobody gave it, so it must ask instead of guessing.

### What already exists in this folder

The hooks design was built first, as the Claude Code plugin in `prompt-enhancer/`, over sprints 1 to 3. It stays installed and in daily use, and Stage B is built beside it in the same repo.

| Existing work | Where | What it gives Stage B |
| --- | --- | --- |
| The plugin: gate, skip rules, word-keeping checks, a fake developer for evaluations | `prompt-enhancer/hooks/` | Code to import for the gate and the rewriter's checks |
| Its real-work evaluation, 31 sandbox cases | `prompt-enhancer/evals/fair.py` | The method for a fair comparison, a budget cap, judging against a hidden intent |
| No-key model calls through `claude -p`, and a pairwise judge | `tools/judge/judge.py` | The model call for the classifier's fallback, and the run environment that keeps the plugin out of Wingman's runs |
| Measured results and decisions | `docs/sprint2/`, `docs/sprint3/`, `docs/decisions/0001.md` to `0008.md` | Evidence on rewording versus asking. ADR-0009 records this Stage B plan |

Section 9 lists exactly what is reused and how.

### Assumptions

- **Versions.** Claude Code 2.1.332 on this machine on 4 December 2026, and the current models: Opus 5.5, Sonnet 5.5, Haiku 5.5 and Fable 5.2.
- **Authentication.** Your Claude plan sign-in, with no API key. Anthropic's [help page](https://support.claude.com/en/articles/15036540-use-claude-agent-sdk-with-your-claude-plan) says headless and SDK runs draw from plan limits when you are signed in with a plan. `wingman` never handles login; it uses the Claude Code sign-in already on the machine.
- **Screen.** Developers work in `wingman` instead of the stock Claude Code screen. Plain `claude` stays usable on the same project, with the installed plugin as before.

Section 12 lists what to confirm for your setup.
