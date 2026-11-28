# Sprint 2 contract: a fair test of nudge, enhance and hybrid

Started 2026-11-29. Read this first; it is read-only for agents (report problems instead of editing it).

## Why

Sprint 1's eval could not answer questions (eval runs are `claude -p`), so nudge got credit just for asking and the enhancers had to guess. The owner's decisions for sprint 2:
- **Mode on the owner's machine now:** nudge (done: `DEFAULT_MODE = 'nudge'`, plugin reinstalled, commit `11f73e4` on branch `sprint2`).
- **Fair test:** a **fake user** answers any question in every mode, from a hidden "what I really meant" note per case; the agent keeps working; the final work is graded.
- **Arms:** no plugin, nudge, enhance, and a new **hybrid** mode.
- **Budget:** $60 of plan usage for all sprint-2 model runs (evals, smokes, fake user).

Background: `docs/STATE.md`, `docs/prompt-enhancer-plan.md`, sprint 1 eval write-up `docs/sprint/reports/evals.md`, platform facts `docs/sprint/reports/probe.md`, official docs `docs/sprint/ref/` (types in `docs/sprint/ref/types/claude-code/index.d.ts` win over prose).

## Ground rules (every agent)

- Work in the repo root (branch `sprint2`, shared). Touch only your stream's paths. **Do not commit, branch, switch branches, or push**: the coordinator commits verified work.
- No global changes: nothing under `~/.claude/`, no `claude plugin install/enable/disable/init`. Load builds with `claude --plugin-dir`.
- The owner's `prompt-enhancer` is installed user-wide and reads `prompt-enhancer/` in place, so **your edits there go live in the owner's new sessions**. Keep `claude plugin test` green before telling the coordinator a feature is done.
- Clear Desktop variables in child `claude -p` runs you start (see `tools/judge/judge.py` `child_env()`), and stop cleanly if the plan's usage limit hits.
- **Report each feature** the moment it is done: `SendMessage` to the coordinator, `local_fe8293af-193b-44f1-9f61-42712ec6cc62`, with one short message: feature id, files changed, the exact check you ran and its result, anything left open. Also keep `docs/sprint2/reports/<stream>.md` current (under ~120 lines).
- Owner prefers minimal, correct code: no new dependencies, constants at the top, one runnable check per non-trivial branch.

## Streams

| Stream | Owns | Features, in order |
|---|---|---|
| **P: plugin** | `prompt-enhancer/hooks/**`, `prompt-enhancer/tests/**`, `docs/sprint2/reports/plugin.md` | P1 hybrid mode, P2 fake-user hook |
| **E: fair eval** | `prompt-enhancer/evals/**`, `tools/judge/**`, `docs/sprint2/reports/evals.md` | E1 hidden intents, E2 outcome rubrics, E3 two-turn fake user, E4 smoke then full run |
| Coordinator | everything else, commits, merges, owner contact | verifies each feature, then commits on `sprint2` |

E may read P's files (and import `hooks/*.js` with node), never edit them.

## Interface (P implements, E depends on it; don't rename)

- **Modes:** `MODES = ['enhance', 'nudge', 'hybrid', 'off']`. `EVAL_PROMPT_ENHANCER_MODE` forces one (evals); `PROMPT_ENHANCER_MODE` picks the everyday mode without overriding the headless skip; default `nudge`.
- **Hybrid (P1):** for a prompt that passes the gate and `sessionSkip`: always inject `NUDGE`. Also call Haiku with a new `ASK_INSTRUCTIONS` (exported from `hooks/instructions.js`, questions only: reply `ACTION: pass`, or `ACTION: ask` plus 1–3 `Q: question? || option || option` lines, no notes). If it asks, run the existing ask flow (`isAskable`, `$.ui.ask`, 120 s budget, `[assumed]` fallback) and inject one extra `<enhancer_notes>` block holding only the standard header line plus `Answers:` and/or `Assumptions:`. Any model failure: inject `NUDGE` alone. Summary line: `nudge · asks K` (or `nudge` when nothing was asked).
- **Fake user (P2):** new `hooks/simuser.js` (plain ES module, no `$`) exporting `SIM_USER_SYSTEM` (string) and `simUserPrompt(intent, question, options)` (returns the prompt string). When the mode is forced **and** `EVAL_SIM_INTENT` is non-empty, the enhance and hybrid ask flows answer each question with `$.model.complete({ model: 'haiku', effort: 'low', system: SIM_USER_SYSTEM, prompt: simUserPrompt(...), maxTokens: 200, timeoutMs: 4500 })` instead of `$.ui.ask`, ignoring `isAskable`. A failed fake answer becomes an `[assumed]` line. Outside evals nothing changes.
- **E3** uses the same `simuser.js` (`node --input-type=module -e "import(...)"`) and the same model for the agent's plain-text questions, so every mode's questions are answered the same way.

## Definition of done

- **P1, P2:** `claude plugin validate ./prompt-enhancer` and `claude plugin test` pass with tests for: hybrid ask, hybrid pass, hybrid model failure, fake-user answer, fake-user failure, unchanged behaviour when `EVAL_SIM_INTENT` is unset; one forced `claude -p --plugin-dir` smoke per mode showing the injected context.
- **E1–E3:** every case has a hidden intent the agent never sees; rubrics grade the final work against it (asking alone never passes); a text question in turn 1 gets one fake-user answer and the session continues; checked on 1 case per arm.
- **E4:** smoke first (1–2 cases × 4 arms × 1 run), report cost, then a full run sized to fit the $60 total (drop cases that score 0 in every arm, use 2–3 runs per case), hard caps on every invocation. Report the four-arm table, Δ vs no plugin with paired CIs, per-case wins/ties/losses, and the pre-set decision:
  - if no arm beats no plugin (Δ ≤ 0): disable;
  - else keep **nudge** unless enhance or hybrid beats nudge by ≥ 0.10 (paired Δ); then pick the higher of those two.
