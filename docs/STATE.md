# STATE

## Current focus
Ship a Claude Code prompt-enhancer mod that turns rough prompts into short intent notes (goal, resolved references, done check, blocking questions) before the agent starts work.

## Shape
```mermaid
flowchart TD
  U[User types a prompt] --> M["prompt-enhancer mod (prompt.submit)"]
  M -->|"nudge (default): fixed note; skip or error: unchanged"| A[Claude Code agent]
  M -->|"enhance or hybrid"| H["Haiku 5.5 via $.model.complete"]
  I[(Instructions file)] --> H
  H -->|"enhance: notes as context"| A
  H -->|ask| Q["$.ui.ask: up to 3 questions"]
  Q -->|"answers, or [assumed] lines"| A
```

## Done
- Plan researched, fact-checked and reviewed by Codex (2026-11-28): `docs/prompt-enhancer-plan.md`, mirrored in the Claude Doc "Prompt Enhancer for Claude Code – Plan".
- Folder is a git repo. `main` holds the enhancer; `origin` (public `Chaitanya299/Wingman`) has `main` (first pushed 2026-11-29 after a personal-data scan; the one home path found was rewritten out of the unpushed commits first). Sprint 3 pushed 2026-12-03 after a clean scan; the merged `sprint3-ask-only` branch is deleted.
- Phase 0: `~/.claude/settings.json` backed up (`settings.json.bak-2026-11-28-prompt-enhancer`); every ruflo hook timeout converted from milliseconds to seconds (longest now 30 s); the iTerm hook has a 5 s timeout; the 3-line preference is in `~/.claude/CLAUDE.md`.
- Phase 1 probe (Stream A): `docs/sprint/reports/probe.md`. `e.origin.kind` tells typed turns (`composer` in the terminal and Desktop, `bridge` for Remote Control) from everything else; `sdk` is never a person (`-p`, or a Desktop host message); `'haiku'` → `claude-haiku-5-5`; `effort: 'low'` accepted; model call p50 1.65 s, p95 1.86 s. Owner checklist done: `$.ui.ask` works inside `prompt.submit` in an interactive terminal (answer after 14.7 s, Esc rejects); cron firings are `scheduled-trigger` with `isMeta`; `!` and `/cost` never fire it.
- Phase 2 enhancer v1 (Stream B): `prompt-enhancer/`, instructions v002, `claude plugin validate` passes. Live `-p` check: notes reach Claude as context, the hook adds 0.85–1.86 s (median 1.16 s) with the other prompt hooks on. Report: `docs/sprint/reports/enhancer.md`.
- Review fixes and question timeout (merged 2026-11-29, `f075db1`): 13 confirmed review findings fixed (7 in the plugin, 6 in the eval harness and judge); a scripted `claude -p` inside a session (`CLAUDE_CODE_CHILD_SESSION`) is headless; `ASK_TIMEOUT_MS = 120000` caps the wait for all of a prompt's questions, verified live not to trip the 10 s hook limit. 78 tests pass.
- Desktop app (2026-11-29, Stream A's live Desktop check with the owner): typed prompts arrive as `origin.kind: 'composer'` with `surfaces: ['desktop']`, and can start with host `<system-reminder>` blocks such as "Linked sessions now…"; host-injected messages are `sdk`. `$.ui.ask` draws its dialog in the Desktop Code tab. At `session.start` Desktop reports `isInteractive: false` with no surface yet, so neither is used.
- Desktop origin fix (merged 2026-11-29, `7f0e8af` + `e480cc2`): the gate and the Haiku draft use the typed text with leading host `<system-reminder>` blocks stripped (including ones whose opening tag has attributes); a prompt that is only host blocks is `tag`; `sdk` with a surface is skipped as `origin:sdk`, headless `sdk` is enhanced only when forced for evals; `isAskable` accepts `composer` and `bridge` only. 94 tests pass. Checked against every prompt the probe recorded on this machine (the probe clips text at 400 characters, so full-length notes were checked by constructed cases).
- Eval comparison (Stream C, assumption mode, 21 cases × 3 runs, ≈ $70): Δ vs no plugin: nudge +0.082, enhance (ours, v002) +0.008, enhance (ALT) −0.013; every 95% CI includes 0. Pre-set rule: SWITCH TO NUDGE. Ours vs ALT +0.021, within noise. Nudge's lead is only in the 11 gap cases, where asking in text scores as a pass and the enhancers cannot ask (`$.ui.ask` rejects in eval), so the enhancers' question dialog was not measured. Details and caveats: `docs/sprint/reports/evals.md`. Superseded by the sprint 2 fair eval.
- Sprint 2 plugin (merged 2026-11-29, `82400d0`): nudge is the everyday default (`PROMPT_ENHANCER_MODE` overrides), and the plugin is reinstalled user-wide with it. New `hybrid` mode: the nudge note plus Haiku questions only (`ASK_INSTRUCTIONS`). Eval-only fake user (`hooks/simuser.js`, Sonnet low, `EVAL_SIM_INTENT`). 120 tests pass.
- Sprint 2 fair eval (`prompt-enhancer/evals/fair.py`, $24.96): a fake user answers every question in every arm, pop-up or text, and only the final work is graded. 20 cases × 3 runs: off 0.747, nudge 0.737, enhance 0.646, hybrid 0.783; every Δ inside noise; pre-set rule keeps nudge. Sprint 2 spend $30.72 of the $60 cap. Report: `docs/sprint2/reports/evals.md`.
- Verbose mode (2026-11-29): `/wingman-verbose [on|off]` shows, as a dim line the model never reads, exactly what each prompt got (or `added nothing (reason)`). One flag in the shared store, so it applies to every session in every project; on by default (owner, 2026-11-29), `/wingman-verbose off` turns it off. Checked live under `claude -p` with a test copy; how the Desktop app draws the line is not yet seen. 127 tests pass.
- Hybrid is the everyday mode (owner, 2026-11-30): `PROMPT_ENHANCER_MODE=hybrid` in the `env` block of `~/.claude/settings.json` (backup `settings.json.bak-2026-11-30-hybrid`); the code default is still nudge. Owner's Desktop check: "make me a Facebook clone" got one generic question (which features to build).
- One-pass rewriter research (2026-11-30): `docs/one-pass-rewriter-research.md`. 109 open-source repos checked. The best ones to copy are sharpprompt, orchestkit's prompt-enhancer and openPE, all MIT. sharpprompt's measurements show that wording polish alone didn't help (16 vs 13, p = 0.71); the gains came from resolving "it"/"that" and asking for values only the user knows (13 → 25 of 30). Its 20 test scenarios are in the doc. Owner's direction: Wingman should rewrite the prompt, which reverses ADR-0004 and needs a new ADR first.
- Rewrite mode sprint (2026-12-01, plan `~/.claude/plans/now-from-the-very-peaceful-hummingbird.md`, ADR-0007 supersedes ADR-0004): new mode `rewrite`. One Haiku call (low, 1,200 tokens, 6 s, cached rules) rewrites the typed prompt; the typed words ride along in a hidden `<enhancer_notes>` block that wins; `*` still sends as typed.
  - Code: `hooks/rewrite.js` (input, skips, parser), `hooks/checks.js` (15 checks: lost anchors, one-way actions, shell, added-fix, added-report, flip, runner, number, path, ident, answer, command-start, redacted, caution, injection), `REWRITE_INSTRUCTIONS` r003 + 5 worked examples in `instructions.js`, `/wingman-try <prompt>` dry run (display only). Rules and checks copied from sharpprompt, orchestkit, openPE, CelikE, claude-prompt-lift, prompt-preflight, pi-extensions, cyberprompt, prompt-fusion (all MIT/Apache, source comment on each block).
  - Skips without a model call: secret, >1,800 chars, paste/code fence, `@file`, harness tag, short reply to Claude's question, not typed.
  - Tests: 394 pass (`claude plugin test`). Checks probed with 99 pairs: wrongly refused good rewrites 23 → 3, missed bad ones 21 → 2.
  - `python3 tools/judge/judge.py suite` (30 cases from sharpprompt ref-*, pi-extensions fixtures, research scenarios, hand rows; `tools/judge/cases-rewrite.jsonl`): r001 19/30 (63%) → r002 24/30 (80%) → r003 26.3/30 (88%), 3 runs per case, 99% verdict agreement, API latency p50 0.87 s / p95 2.1 s, $0.015 a run. Remote-reference rows 0/10 → 6.7/10; weakest: two look-alike functions in the chat (ref-empty-median 0/3).
  - Live: `/wingman-try` under `claude -p` rewrote 2 of 5 sample prompts and kept 3, 0.7–1.0 s, 1,409 tokens read from cache.
  - Installed copy refreshed 0.1.0 → 0.2.0 (`claude plugin update prompt-enhancer@promptenh-local`); the 0.1.0 cache had no `hybrid` in MODES. Everyday mode switched hybrid → rewrite (owner, 2026-12-01; backup `settings.json.bak-2026-12-01-rewrite`). Code default stays `nudge`.
- Rewrite mode Phase 6, one question (2026-12-01, plugin 0.3.0, prompt r005): for a value only the user knows (separator, threshold, currency, which of two things), the same Haiku call adds one `Q:` line with 2-3 options, each carrying the sentence it adds; the dialog reuses `askAll`, the picked sentence is appended in code (no second call), and nobody answering sends the prompt as typed. `checkAsk` lets options offer new values but not push/deploy, shell, caution or injected orders. Also fixed from live use: "Yes, build Phase 6" after a question is a reply again (sent as typed), and a new `added-report` check refuses a run-and-report step the draft never asked for.
  - Tests: 419 pass. Suite (43 rows, 3 runs each): 36.3/43 (84%); hidden-value rows 6.3/10 (sharpprompt measured 7/10), must-not-ask rows 3/3, remote-reference 8.7/10; API latency p50 1.05 s / p95 3.3 s; $0.016 a run. Live: "make the csv export work with finance's import tool" asks for the delimiter, "delete the old log files" asks how old, "add a README" is kept.
- Housekeeping (2026-12-01): deleted the 272 sprint-1 eval sandboxes (`/private/tmp/e-*`, all from 2026-11-28 20:17–20:19, 42 MB) and the sprint-2 kept work dir (147 MB; its histories held the notes each arm injected, so those were saved first: `prompt-enhancer/evals/results/s2-20261129T083741/notes.jsonl`, 186 runs: enhance 60, nudge 63, hybrid 63; the 66 runs without notes are the off arm and 3 enhance passes; the folder is git-ignored). `.gitignore` now also covers `.claude-flow/`, `.swarm/`, `.context/` and `.claude/settings.local.json`; the merged `rewrite-mode` branch is deleted. Left untracked for the owner to decide: `docs/prompt-enhancer-plan.md`. `CLAUDE.md`, `.claude/`, `alt/`, `probe/` and `docs/sprint/` are git-ignored (owner, 2026-12-03); `docs/sprint/reports/enhancer.md` was already committed and stays tracked. Not pushed.
- Reuse survey of dspy and PromptWizard (2026-11-30): `docs/reuse-dspy-promptwizard.md`. Neither can run in the hook. The useful part is an offline instruction proposer (GEPA's reflection prompt, fed by `judge.py`'s per-case `reason`). Nothing copied yet.
- Sprint 3, rewrite measured on real work (2026-12-02, contract `docs/sprint3/CONTRACT.md`, report `docs/sprint3/reports/evals.md`, $19.21; committed in `705d81b`, merged to `main` 2026-12-03).
  - **Result: NOT PROVEN** by the pre-set rule. Rewrite stays the everyday mode; the code default stays `nudge`.
    - All 29 cases: Δ +0.055 (95% CI −0.111 … +0.221);
    - 19 originals: −0.078, so the originals guard fails;
    - 10 new `rw-*` cases: +0.307 (+0.006 … +0.609, sign p 0.031).
  - **What helped and what hurt:**
    - Asking one question for a value only the user knows: 9 runs, about +0.90.
    - Rewording without a question, on the originals: 28 runs, about −0.19.
    - Kept as typed: about +0.03, which is the noise.
  - **Worst cases:**
    - cta-q3 (0/3): "it" pinned to the whole line, casual text quoted as exact;
    - followup-budget: added "keep the other options as they are";
    - followup-skipped-types: narrowed to "the same line".
  - **Built:**
    - `fair.py` rewrite arm (`--arms off,rewrite`, `decide_rewrite()`, sent prompts and rewrite meta saved, `summarize dir1 dir2`);
    - `judge.py gen --mode rewrite` (typed vs rewrite, frozen hooks, samples, free identical ties, rewrite rubric, cost caps, per-case Wilson);
    - 10 `prompt-enhancer/evals/rw-*` cases;
    - a rewrite + fake-user hook test.

    421 plugin tests pass; both `check` commands pass.
  - **Judge run** `tools/judge/runs/rw-20261202T101354` ($2.42, not yet trusted):
    - typed better 12 cases, rewrite better 2, tie 26;
    - its reasons match the fair.py losses (added constraints, settled ambiguity).

- Rewrite mode is ask-only (ADR-0008, 2026-12-03; plugin 0.4.0, installed 2026-12-03; committed in `705d81b`, merged to `main` 2026-12-03).
  - **Behaviour:** Haiku's rewording is never sent. A question adds the picked sentence after the typed words, and anything else sends the prompt as typed. The hidden original-words block, `originalBlock` and `keptShare` are gone. The new `checkOptions` checks the question alone. A typed answer no longer ends in "..".
  - **Tests:** 434 pass.
  - **Re-test** (`s2-20261203T005119`, $16.60; report section "Re-test: ask-only"). The pre-set rule says NOT PROVEN:
    - all cases +0.039;
    - originals +0.003 (was −0.130 with r006);
    - `rw-*` +0.108.
  - **Split by what the mod did:**
    - sent as typed: about 0 on the originals (noise);
    - asked: +0.72 a run on hidden-value cases;
    - one ask narrowed the request through its option sentence.
  - **Sprint 3 total spend:** $53.01.
- r006 re-test (2026-12-03, `prompt-enhancer/evals/results/s2-20261203T000359`, $16.95; report section "Re-test: r006").
  - **Result:** the pre-set rule says CLEARLY WORSE.
    - Originals: Δ −0.130 (−0.256 … −0.005).
    - All cases: −0.020. `rw-*` cases: +0.199.
  - **Why:**
    - Rewrite's own mean was unchanged (0.767 → 0.768), and the no-plugin arm rose 0.712 → 0.789 (day-to-day noise of up to ±0.67 per case).
    - On both days, rewording without a question cost about −0.2 a run on the originals, and asking gained about +0.9 a run.
  - **The 3 target cases:**
    - followup-budget 0.33 → 1.00 (`added-keep` fired);
    - followup-skipped-types 0.33 → 1.00;
    - cta-q3 0.00 → 0.67.
  - **New rewrite-caused loss:** years-parsing gained "Don't change anything yet." on a change request.
  - Rewrite stays the everyday mode (owner's decision), now on r006.
- r006 rewrite prompt (2026-12-02, plugin 0.3.1, installed 2026-12-03 with `claude plugin update`, which applies on restart; committed in `705d81b`): the fixes from the sprint-3 losses.
  - Instructions:
    - never widen or narrow what "it" covers;
    - text pasted in the draft is already resolved (new keep example);
    - invent no place (which line or section) and no shape (list or count);
    - never narrow the request;
    - add no limits ("keep the rest as it is", "leave X unchanged", "only change Y").
  - Code:
    - new `added-keep` check: a keep/leave/stay/don't-touch limit the draft never wrote sends the prompt as typed; "Don't change anything (yet)." stays allowed;
    - "go ahead and <task>" is a task, not a reply.
  - Checks:
    - 433 tests pass.
    - Suite 37.3/43 (87%) in two runs, vs r005's 36.3/43 (84%); hidden-value rows 6.3/10, unchanged.
    - Replies are about 11% longer (262 vs 236 output tokens), and the rules are still cached.
    - Latency is unsettled: one back-to-back test gave p50 1.55 s vs 0.98 s, a second gave 1.89 s vs 1.91 s. At most about +0.5 s on a rewritten prompt, far under the 6 s cap.
    - Checks cost about $0.10.
  - Haiku spot check on the losing cases (3 samples each, $0.02):
    - no "keep the other options" on followup-budget;
    - followup-skipped-types keeps "files with their types";
    - cta-q3 is kept as typed 2 of 3 times (r005 rewrote it 3 of 3 times in the eval; 1 of 3 here still rewrites the whole line).

- r007, ask or keep (2026-12-04, plugin 0.5.0; committed in `f3dc484`, fast-forwarded into `main` 2026-12-04; not installed, not pushed).
  - **Why:** the hook's delay was about 0.66 s plus about 4.6 ms per output token, and r006 wrote a full rewording that ask-only then threw away (58 of 90 calls in the sprint-3 re-test).
  - **Behaviour:** Haiku replies only `ACTION: keep`, or `ACTION: ask` plus one `Q:` line with options written as `label => sentence`. `REWRITE_INSTRUCTIONS` r007 is 3.4K characters (was 7.5K). Reply cap 1,200 → 600 tokens. A value the conversation shows is settled; of two look-alike targets the draft means the most recent one; no git questions.
  - **Suite** (43 rows × 3 runs, $0.07; r007 was tuned on these rows, so optimistic): r006 39.33/43 → r007 41.33/43; hidden-value rows 6.33 → 9.67/10; remote-reference rows 10/10 → 8.67/10 (asked "which of the two" 4 times in 30). API latency p50 / p95 1.22 s / 3.48 s → 0.70 s / 1.17 s; output tokens p50 133 → 9. Runs `tools/judge/runs/suite-20261204T072339Z` (r006) and `suite-20261204T072728Z` (r007).
  - **Real-work re-test** (`s2-20261204T130145`, $16.68; report section "Re-test: r007"): all +0.088, originals +0.016, `rw-*` +0.231. Rule: NOT PROVEN; the install rule says 0.5.0 replaces 0.4.0. Asked in 9 of 90 runs, all on the hidden-value cases (+0.85 a run).
  - **Checks:** 419 plugin tests pass; `judge.py check` and `fair.py check` pass. `judge.py suite` now scores as the ask-only hook behaves, for any `--hooks` dir and `--max-tokens`.

## In progress
- Sprint 4, Wingman Stage B (owner, 2026-12-04): a `wingman` entry point that runs Claude Code headless, built in this folder beside the plugin and reusing its code. Plan and build prompts in `docs/sprint4/` (not yet committed), rewritten on 2026-12-04 to match this folder. The test project `~/jarvis` became a git repo that day (`a17158a`). The 11 build subagents are in `.claude/agents/` (git-ignored). Waiting on the owner's go for P0-1; the build runs on a `sprint4-stage-b` branch.

## Next up
- Owner, optional since ADR-0008: label 30 judge pairs (about 15–20 min), then the report says whether Opus's verdicts can be trusted. The run judges r005's rewording, which is no longer sent, so the labels only calibrate the judge for later use:
  - `python3 tools/judge/judge.py label --run tools/judge/runs/rw-20261202T101354 --n 30`
  - `python3 tools/judge/judge.py report --run tools/judge/runs/rw-20261202T101354`
- Owner: install 0.5.0 (`claude plugin update prompt-enhancer@promptenh-local`, applies on restart), then the live `/wingman-try` check, and compare `latency_ms` in the store before and after. Open question: is about 0.7 s acceptable, or add a free pre-filter (no call on prompts that plainly need no question) and a 2 s timeout?
- Later:
  - check option sentences for narrowing;
  - more hidden-value cases if the code default is to move.
- Owner, in a new session (0.4.0 is installed):
  - `/wingman-try warn me earlier when my task list gets too long` should show a question;
  - `/wingman-try rename getUser to fetchUser in src/api/users.ts` should say "as typed";
  - then a few real prompts with `/wingman-verbose on`.
- Plan mode, "goal + steps + references" (owner's ask, 2026-11-30): for a broad request such as "make me a Facebook clone", the note gives the goal, the steps to take and references to follow, so the prompt is expanded, not just checked. This reverses the current rule in `INSTRUCTIONS` and `NUDGE` ("No steps, no plan", never add features), so record an ADR before building. Open: where references come from (repo files, docs, the web, model knowledge); which model and how long a note may be; every prompt or only broad ones; how it sits with the questions.
- Owner: `/insights` snapshot (the before-baseline).
- Phase 3 behaviour check: 10 real interactive prompts in a new Desktop session (5 with a gap, 5 clear); it also exercises the Desktop origin fix live.
- Phase 4: two weeks of normal use, then compare `/insights`.

## Blocked / needs research
- Nothing blocked. Untested: how VS Code extension prompts arrive; if they are `sdk`, the enhancer would skip them there.

## Known issues
- A question dialog that hits the 120 s timeout stays open (`$.ui.ask` can't be cancelled); a late answer is ignored.
- No API flag tells a background Desktop session apart; questions there wait up to 120 s.
- `$.session.redact` doesn't mask `AKIA…` AWS keys.
- Haiku at `effort: 'low'` can return `empty-reply` on hard prompts; the hook fails open (prompt unchanged).
- Nudge alone doesn't beat no plugin in the fair eval (Δ −0.010): the default rests on the pre-set rule, not a measured gain.
- The eval fake user sometimes volunteers extra intent detail in its answers.
- The installed plugin is a cache copy (`~/.claude/plugins/cache/promptenh-local/prompt-enhancer/<version>`): repo edits reach everyday sessions only after a version bump and `claude plugin update prompt-enhancer@promptenh-local`. The 0.1.0 copy lacked `hybrid`, yet the owner saw hybrid questions, so which copy each surface loads is not settled; `/wingman-try` exists only from 0.2.0 on.
- Rewrite mode: every typed prompt still pays one Haiku call. With 0.4.0 (installed) that is about 1–1.5 s, because it writes a rewording ask-only throws away; r007 (0.5.0, merged, not installed) replies keep or ask only, about 0.7 s at the median. On agent outcomes (sprint 3), rewording without a question lowered scores on the original cases (about −0.2 a run with r005 and r006), so since ADR-0008 it is never sent; questions raise scores. The judge suite still grades rewrite texts that are no longer sent.
- Rewrite r003 still names both look-alike functions in some remote-reference cases; checks.js refuses some of those (original sent), others pass through.
- Hybrid's questions are generic: `ASK_INSTRUCTIONS` allows only blocking-gap questions, so a broad build request gets one scope question.
- Hybrid asks unrelated questions on almost every turn (owner, 2026-11-30: "very annoying"). Not yet investigated; switch back with `PROMPT_ENHANCER_MODE` in `~/.claude/settings.json` if it gets in the way.
