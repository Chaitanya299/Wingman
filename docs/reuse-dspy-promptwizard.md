# What to reuse from dspy and PromptWizard

Survey of 2026-11-30. Sources: `stanfordnlp/dspy` and `microsoft/PromptWizard`, shallow clones of `main`. Both are MIT: any text we copy keeps its copyright line in a comment. This is a list to review. Nothing has been copied yet.

## The one constraint that shapes everything

Both projects are Python optimizers that make many model calls per candidate prompt. The enhancer is a JS hook with one Haiku call per prompt (p50 1.65 s, 10 s hook limit). So neither library can run inside the hook. The reusable parts fall into two groups:

- **Offline (most of the value):** a loop that proposes new versions of `INSTRUCTIONS`, `ASK_INSTRUCTIONS` and `NUDGE` in `prompt-enhancer/hooks/instructions.js` and scores them with the judges we already have.
- **Runtime:** a few prompt patterns that could go straight into `instructions.js`.

We already have the metric an optimizer needs. `tools/judge/judge.py` compares OLD and NEW instructions on 40 real prompts and returns a one-sentence `reason`. `prompt-enhancer/evals/fair.py` grades final work and returns `why`. Text feedback attached to each case is exactly the input that GEPA and PromptWizard's critique step take.

## Ranked list

| # | Piece | Where | Use here | Verdict |
|---|---|---|---|---|
| 1 | GEPA `ProposeInstruction` prompt | dspy `teleprompt/gepa/instruction_proposal.py` | Offline. Input: the current `INSTRUCTIONS` plus failing cases, each with the draft, the notes we produced and the judge's `reason`/`why`. Output: candidate v004. One strong-model call per candidate. | **Take.** Copy only the docstring prompt (about 8 lines) into a small stdlib script next to `judge.py`. No dspy dependency. |
| 2 | GEPA `CompressInstruction` prompt | same file | Offline. Shrink a candidate back under our budgets (60–200 words for notes, NUDGE ~110 tokens) without dropping rules. | **Take.** About 3 lines. |
| 3 | COPRO `GenerateInstructionGivenAttempts` (past versions sorted by score) | dspy `teleprompt/copro_optimizer.py`; the same idea is `MAX_INSTRUCT_IN_HISTORY` in `propose/grounded_proposer.py` | Offline. Pass v001–v003 and their eval scores into #1 so it doesn't repeat what already failed (for example, enhance scored below no plugin). | **Take** as an extra input to #1. |
| 4 | Rules induction (`CustomRulesInduction`) | dspy `teleprompt/infer_rules.py` | Offline. Pull N short rules out of `tools/judge/cases.jsonl` (draft → the user's real next message). Our `INSTRUCTIONS` is already a list of rules, so the output drops straight into its "Rules:" block. | **Take.** About 4 lines of prompt. |
| 5 | Critique → refine pair (`meta_critique_template`, `critique_refine_template`, `meta_positive_critique_template`) | PromptWizard `techniques/critique_n_refine/prompt_pool.yaml` | Offline. Two calls instead of #1's one: first critique the prompt on the cases it got wrong, then rewrite it. The "positive" variant critiques the cases it got right, which helps avoid regressions. | **Maybe.** It duplicates #1. Borrow only the positive-critique idea: show the proposer a few passing cases too. |
| 6 | Contrastive feedback (SIMBA `OfferFeedback`) | dspy `teleprompt/simba_utils.py` | Offline. Same case, better run vs worse run (for example hybrid vs enhance in `fair.py`) → advice on what the instruction should change. Use it when the judge's one sentence is too thin. | **Later**, only if #1's feedback proves too weak. |
| 7 | Candidate selection: Pareto front per case (GEPA) and early stop per candidate (PromptWizard `get_prompt_score`, `min_correct_count`) | dspy `gepa.py` (core is the separate `gepa` package); PromptWizard `core_logic.py` | Offline. Keep any candidate that wins at least one case instead of keeping only the best average. Stop scoring a candidate early once it is clearly losing, to save money. | **Take the idea**, about 20 lines in the script. No code to copy. |
| 8 | Thinking styles list | PromptWizard `prompt_pool.yaml` `thinking_styles` | Runtime, for the planned "goal + steps + references" mode in `docs/STATE.md`. Some styles map almost 1:1 onto note fields: "break down into smaller parts" → Steps, "key assumptions" → Assumptions, "how could I measure progress" → Done when. | **Read for the plan-mode ADR.** Don't paste it in; most of the 39 styles are generic. |
| 9 | Intent keywords (`intent_template`, 3–5 keywords) | PromptWizard `prompt_pool.yaml` | Runtime. Could become a `Keywords:` field in the notes. | **Skip unless an eval asks for it.** It adds tokens with no clear benefit for a coding agent. |

## Don't take

- **dspy Signatures, adapters, LM clients, `Predict`/`ChainOfThought`.** These are a Python framework. We already have `$.model.complete` and `parseReply`.
- **`BestOfN` / `Refine` at runtime.** They make several model calls per prompt, which doubles hook latency or worse.
- **MIPROv2.** It needs Optuna and does a Bayesian search over instruction × few-shot pairs, which takes too many trials at about $25 per fair eval.
- **PromptWizard expert persona (`expert_template`) and dspy `TIPS["persona"|"high_stakes"]`.** The agent is already Claude Code, and the architecture rules out routing or role advice.
- **PromptWizard synthetic examples and reasoning-chain generation.** Our cases are real prompts, and the notes have no reasoning chain.
- **PromptWizard's `system_prompt`.** It says "developed by OpenAI".
- **GRPO and finetuning optimizers.** We don't train models.

## Risk to settle before building anything

The fair eval had every Δ inside noise at 20 cases × 3 runs. An optimizer that picks the best of many candidates on those 20 cases will fit the noise. Two ways out:

1. Use `judge.py` (pairwise, 40 real prompts, roughly 4 calls per case, no agent runs) as the cheap inner score. Use `fair.py` only as the final gate, with its existing pre-set promote rule.
2. Hold out a split of `cases.jsonl` that the proposer never sees.

## Smallest useful build (if approved)

One stdlib script, `tools/judge/propose.py`, about 100 lines:

1. Read the last `judge.py` run.
2. Pick the cases where NEW lost, with their `reason`.
3. Call a strong model once with #1, plus #3's version history, to get a candidate.
4. Call #2 if the candidate runs over budget.
5. Write `NEW.js` for `judge.py gen`.

The person running it stays in the loop at `judge.py label`, as now. Any instruction change it produces still bumps `INSTRUCTIONS_VERSION` and goes through the existing promote rule.
