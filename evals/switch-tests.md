# Switch tests (P0-5)

Two live runs on 13 December 2026 (UTC), on the Claude plan sign-in, with Claude Code 2.1.337.

| Run | Outcome | API-equivalent cost |
| --- | --- | --- |
| 1, 17:28 | Stopped on its second turn. (a) for Opus and the `/usage` finding come from this run. | $1.37 |
| 2, 20:10 | Completed all 7 turns, with no stop. (a) for all three models and (b) come from this run. | $2.63 |
| **Total** | | **$4.00** of the $10 cap |

**(c), whether reasoning carries over a switch, was dropped.** On run 1, Opus 5.5's safeguards refused its question as a request for internal reasoning, and the developer decided to drop the test.

## Method

- **Conversation:** made up for the test, and the same in both sessions.
  - A seeded logbook of a lighthouse keeper: 1,760 rows and 210,046 characters, about 100K tokens at the measured 2.1 characters per token. Run 1 used 2,513 rows.
  - A run number at the top makes each session's conversation new to every cache.
- **Turns:** every turn asks for a one-word reply about the logbook.
  - Session A: A1 Opus (first read); A2 Opus (stay, the control); A3 Sonnet; A4 Opus, 360 s after A2; A5 Haiku.
  - Session B: B1 Haiku (a second conversation of the same size); B2 Opus.
  - Each turn runs `claude -p` with `--resume`, `--model` and `stream-json`.
- **Isolation:**
  - A fresh Jarvis worktree at commit 7a86cd7, removed at the end.
  - Project settings only, no MCP servers, every built-in tool denied, auto memory off, plan sign-in only.
- **Stops that would have ended the run** (none fired on run 2):
  - the cap;
  - a turn answered by another model than asked (fallback);
  - no prompt tokens;
  - more than one request in a turn;
  - any tool listed.
- **Numbers:**
  - Each turn's delta in `modelUsage`, which counts the whole session on `--resume`.
  - Cost is Claude Code's API-equivalent figure.
  - Plan usage: `/usage` sent as a `-p` prompt before the run and after each turn, plus each turn's `rate_limit_event`.
- **Code and output:**
  - Harness: `evals/switch-tests.ts`.
  - Run 2's output: `evals/runs/switch-tests-2026-12-13T20-10-37-697Z/`, which is git-ignored.
  - The sessions are saved under `~/.claude/projects/`, in the folder named after the worktree path.

## Run 2, every turn

| Step | Model | Since last turn on this model | Prompt tokens | Cache read | Cache write (1 h) | Uncached (prompt minus cache read) | Cost |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A1 | claude-opus-5-5 | - | 117,167 | 649 | 116,516 | 116,518 | $0.9323 |
| A2 | claude-opus-5-5 | 2.8 s | 117,227 | 116,204 | 1,021 | 1,023 | $0.0316 |
| A3 | claude-sonnet-5-5 | - | 117,346 | 649 | 116,695 | 116,697 | $0.4669 |
| A4 | claude-opus-5-5 | 360 s | 117,456 | 117,193 | 261 | 263 | $0.0256 |
| A5 | claude-haiku-5-5 | - | 117,592 | 649 | 116,941 | 116,943 | $0.1170 |
| B1 | claude-haiku-5-5 | - | 117,927 | 649 | 117,276 | 117,278 | $0.1173 |
| B2 | claude-opus-5-5 | - | 118,039 | 649 | 117,388 | 117,390 | $0.9394 |

About each turn:

- Each turn was one request on the model asked for, with no fallback and no tools.
- Output was 4 to 8 tokens, with no thinking blocks.
- Every cache write used the one-hour TTL; nothing was written with the five-minute TTL.
- Every first turn on a model read 649 tokens from cache. That is a prefix of the system prompt shared across sessions; the conversation itself was never in another model's cache.

## (a) One uncached re-read

| Turn | Model | Uncached tokens | Cost | Per million uncached tokens |
| --- | --- | --- | --- | --- |
| Run 1, A1 | Opus | 162,950 | $1.3067 | $8.02 |
| Run 2, A1 | Opus | 116,518 | $0.9323 | $8.00 |
| Run 2, B2 | Opus | 117,390 | $0.9394 | $8.00 |
| Run 2, A3 | Sonnet | 116,697 | $0.4669 | $4.00 |
| Run 2, A5 | Haiku | 116,943 | $0.1170 | $1.00 |

**Re-reads cost twice the input price.**

- On the plan, Claude Code writes the whole uncached conversation to the one-hour cache, which is billed at twice the input price. That gives $8 per million tokens on Opus and $4 on Sonnet.
- **Haiku is $1, not $0.20.** Claude Code's cost figure puts Haiku 5.5's input at $0.50 per million, five times plan/08's "from $0.10". The estimate used plan/08's price, so it put each Haiku turn at $0.02 against the $0.12 measured.

**Staying costs about 1/30 of switching.** A2 stayed on Opus and read 99.1% of the conversation from cache: $0.03, against $0.93 for an uncached turn.

## (b) Returning to a model

| Turn | Gap since Opus last answered | Cache read | Share of prompt | Cost | Result |
| --- | --- | --- | --- | --- | --- |
| A4 | 360 s, with a Sonnet turn between | 117,193 of 117,456 | 99.8% | $0.0256 | warm |

**A return to Opus within the one-hour TTL found its cache warm, even after a switch away.**

- A4 read almost everything up to A2 from Opus's cache: 117,193 tokens, against A2's prompt of 117,227. It wrote only the Sonnet turn and its own question: 261 tokens.
- A4's prompt was 229 tokens longer than A2's, so Claude Code did not rewrite the history in between.
- Not measured: a return after more than one hour, when the TTL should have run out.

**Caveat for future runs:** "cold" alone doesn't prove the TTL ran out. A cold or partial return can also come from Claude Code rewriting the history after the turn on the other model, for example by dropping thinking blocks. Read the return's cache read against the previous same-model turn's prompt size.

## Prompt growth on resumed turns (reviewer's check)

Each resumed turn's prompt tokens, compared with the previous turn's in the same session. A ratio above 1.5 would have been flagged.

| Turn | Against | Ratio | Tokens added |
| --- | --- | --- | --- |
| A2 | A1 | 1.0005 | 60 |
| A3 | A2 | 1.0010 | 119 |
| A4 | A3 | 1.0009 | 110 |
| A5 | A4 | 1.0012 | 136 |
| B2 | B1 | 1.0009 | 112 |

**None was flagged.** Each resumed turn added only the last reply and the new question. A switch of model did not change the history Claude Code sends.

## (c) Reasoning across a switch: dropped

On run 1, Opus 5.5's safeguards refused the (c) question as a request for its internal reasoning. The developer dropped the test rather than reword it.

Run 1 also showed that a headless stream carries no thinking text, even with `showThinkingSummaries` on. So (c) had no ground truth either.

## /usage in a headless run

`/usage` works as a `-p` prompt on Claude Code 2.1.337:

- It runs as a local command, makes no model call and costs $0.
- It prints the plan bars: current session (5-hour), current week for all models, and current week for Fable.
- The bars have 1% resolution.
- `rate_limit_event` reads one point lower than `/usage` at the same moment.

| Run | Window | `/usage` before | `/usage` after | `rate_limit_event`, first and last turn |
| --- | --- | --- | --- | --- |
| 1 (A1 only) | 5 hours | 51% | 51% | 0.50 then 0.51 |
| 1 (A1 only) | week | 16% | 16% | 0.15 then 0.16 |
| 2 (all 7 turns) | 5 hours | 35% | 36% | 0.35 then 0.36 |
| 2 (all 7 turns) | week | 22% | 22% | 0.21 then 0.21 |

**All of run 2 moved plan usage by about one point of the 5-hour window, and by nothing visible on the week.** Run 2 sent 586,112 uncached tokens, at $2.63 API-equivalent: five uncached reads of about 117K tokens each (two first reads and three re-reads after a switch). Other sessions on the plan were active at the same time, so even that point is not the run's alone.

## What this means for the router (plan/08)

- **Price an uncached re-read at twice the listed input price:** Opus $8, Sonnet $4, Haiku $1 per million tokens.
  - plan/08's "at least" column is half the real figure for Opus and Sonnet, and a tenth of it for Haiku.
  - plan/08's Haiku price ("from $0.10") does not match what Claude Code charges, which is $0.50 input. Update it, and update the estimate in `evals/switch-tests.ts`, which uses the same price.
- **Switching away is the cost; returning within an hour is almost free.**
  - A return to Opus 6 minutes later, after a Sonnet turn, cost 3% of an uncached turn.
  - So flip-flopping within an hour pays once for each new model visited, not again for each return. The "flip-flopping multiplies the cost" warning applies to models not used in the last hour.
- **Staying is about 30 times cheaper than switching** on a long conversation: $0.03 against $0.93 at 117K tokens.
- **Early switches are nearly free.** The cost scales with conversation length: $8 per million tokens on Opus.
- **`/usage` cannot calibrate a switch.** A whole run of five uncached 117K-token reads moved the 5-hour window by about one point. Thresholds should use token deltas and API-equivalent cost.

## What could not be measured

- (c): dropped (see above).
- A return to a model after more than one hour, when the one-hour TTL runs out.
- Fable: not in the test.
- Plan usage for a single switch: below the 1% resolution of `/usage`.
- Where Haiku's $0.50 input price comes from: it is Claude Code's figure and was not checked against Anthropic's price list.
