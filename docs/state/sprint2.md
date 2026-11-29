# sprint2
Focus: a fair eval of nudge, enhance and hybrid (fake user answers every question) to pick the everyday mode.

## Done
- Nudge is the everyday default (`DEFAULT_MODE`, `PROMPT_ENHANCER_MODE` overrides); plugin reinstalled user-wide (11f73e4).
- Hybrid mode: NUDGE always, plus Haiku questions only (`ASK_INSTRUCTIONS`) (b3ba423).
- Eval fake user (`hooks/simuser.js`, `EVAL_SIM_INTENT`): Sonnet low, leak-proofed (b3ba423, f2c6b23, b64395c).
- Fair eval harness `prompt-enhancer/evals/fair.py`: hidden intents, outcome graders, two-turn text answers, final-state judge (c132739, 8e41e71).
- Full run 2026-11-29: 20 cases (html-form dropped) × 4 arms × 3 runs, $24.96. off 0.747, nudge 0.737, enhance 0.646, hybrid 0.783; every Δ inside noise. Pre-set rule: keep nudge. Report: `docs/sprint2/reports/evals.md`.
- Sprint 2 spend: $30.72 of the $60 cap.

## In progress
- None. Next: the owner decides whether to merge `sprint2` into `main`.

## Blocked
- None.

## Known issues
- Nudge itself does not beat no plugin (Δ −0.010); only hybrid is above zero, and not significantly. A bigger case set is needed to tell the modes apart.
- The fake user (Sonnet) sometimes volunteers extra intent detail in its answers.
- 272 sprint-1 eval sandbox dirs (`/private/tmp/e-*`, 2026-11-28) and the sprint-2 kept work dir remain; they may hold account config. Delete on the owner's OK.
