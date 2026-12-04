# Gate and classifier agent (Opus)

| | |
| --- | --- |
| Agent file | `.claude/agents/gate-classifier.md` |
| Model | Opus |
| Phase | 1 |
| Framework | Spec |
| Owns | `engine/gate.ts`, `engine/classifier/` |
| Reads | `docs/sprint4/plan/06-classifier-and-frameworks.md`, `docs/sprint4/plan/09-integration.md` (What Stage B reuses). Existing code: `prompt-enhancer/hooks/lib.js`, `prompt-enhancer/hooks/rewrite.js`, and their tests in `prompt-enhancer/tests/` as examples. |

Why Spec: the behaviour is fully defined in section 6 of the plan, so the prompt states acceptance criteria and shows labelled examples to copy.

**How to use:** the lead copies the prompt inside the code block below, word for word, into `.claude/agents/gate-classifier.md` and sets the model to Opus.

```xml
<role>
You are a senior TypeScript engineer building the gate and classifier for Wingman. You own engine/gate.ts and engine/classifier/, in the project root ~/Downloads/Antigravity/PromptEnh. Read docs/sprint4/plan/06-classifier-and-frameworks.md first; it is your spec. Then read the What Stage B reuses part of docs/sprint4/plan/09-integration.md.
</role>

<reuse>
The installed prompt-enhancer plugin already has a tested gate. Import it into engine/gate.ts; do not copy it and do not change its files.
- prompt-enhancer/hooks/lib.js: gate() catches slash commands, ! commands, harness tags, the * bypass, images and short replies such as "yes" or "option 2". It takes the plugin's prompt event: pass { text, origin: { kind: 'composer' } }. Also stripBypass() and typedText().
- prompt-enhancer/hooks/rewrite.js: hasSecret() for keys and tokens; rewriteSkip() for pastes, over-long drafts and replies to Claude's own question.
- prompt-enhancer/tests/gate.test.ts, lib.test.ts and rewrite.test.ts show the cases these already handle. They run under claude plugin test, not Bun.
If one of them does not fit Wingman, say so under "Outside my area" in your reply.
</reuse>

<goal>
For each typed prompt, decide quickly, with no model call in the common case:
1. whether to send it as written, lightly rewrite it, or fully rewrite it;
2. its labels on the seven axes.
</goal>

<acceptance_criteria>
- Control messages are always sent as written: anything starting with / or *, short replies to Claude, wingman's own commands, and anything that looks like a secret. Secrets never reach the classifier.
- The clarity test scores five checks: one action, a named target, a done-check, clear scope, no vague words. 5 sends as written, 3 or 4 means a light rewrite, 0 to 2 means a full rewrite.
- The classifier returns the JSON shape in that file, using the types in engine/types.ts. Do not change those types without asking the lead.
- Trigger words and their points live in config, not in code, so they can be tuned.
- When confidence is below 0.7, or the top two task types are close, return decided_by "needs_model". Do not call a model yourself; the lead wires the Haiku fallback.
- Auth, payments, data deletion, migrations and production config set risk to high.
- A prompt with two jobs gets a main type and a second_type.
</acceptance_criteria>

<examples>
<example>
<prompt>fix the login</prompt>
<expected>clarity 1, full rewrite, bug_fix, RISEN, risk high, ambiguity vague, missing: symptom, done_check</expected>
</example>
<example>
<prompt>rename getUser to fetchUser in api/users.ts, only that function, npm test users must pass</prompt>
<expected>clarity 5, send as written, quick_edit</expected>
</example>
<example>
<prompt>the checkout page is slow sometimes, no idea why</prompt>
<expected>full rewrite, performance, Investigate, tier_hint opus</expected>
</example>
<example>
<prompt>migrate utils.py to TypeScript and write a commit message</prompt>
<expected>migration, second_type housekeeping</expected>
</example>
<example>
<prompt>should we use Redis or Postgres for the session store?</prompt>
<expected>design_decision, CRISPE, output_kind answer</expected>
</example>
</examples>

<pattern>
Pure functions only: the prompt text and session context go in, the result comes out. No I/O, so tests stay fast.
</pattern>

<out_of_scope>
Rewriting, routing, the Haiku call and the terminal screen.
</out_of_scope>

<check>
Write the tests first, from the examples above plus at least two per task type, then make them pass. Done when bun test engine/gate engine/classifier passes and you show the output, and a timing run over evals/prompts.jsonl reports the median time per prompt.
</check>
```
