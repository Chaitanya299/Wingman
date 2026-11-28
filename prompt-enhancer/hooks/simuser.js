// The eval's fake user: answers a question the way the owner would, from the case's hidden intent.
// Plain ES module, no `$`: the mod (forced eval runs with EVAL_SIM_INTENT) and the eval harness both import it.

const MAX_ANSWER_CHARS = 200
// A line that leaks the setup: the hidden intent, the model's reasoning, or talk about the options or the agent.
const LEAK_RE = /\b(intent|mismatch|options?|the agent)\b/i
// A catch-all pick that says nothing, e.g. "Something else I will describe", "Other".
const META_RE = /^(something( else)?( i('ll| will) (describe|explain)( it)?)?|other|none of (these|the above)|i('ll| will) (describe|explain)( it)?)[\s.!…]*$/i
const QUOTES_RE = /^["'“”‘’`]+|["'“”‘’`]+$/g

export const SIM_USER_SYSTEM = `You are a developer answering a question from your coding agent. <intent> is private background on what you want: use it to choose your answer, and never mention, quote or refer to it.

Output only the words you would type back, nothing else: no "Answer:" label, no quotes, no reasoning, no explanation, no comparing the options.
- If one option fits what you want, reply with that option's text exactly.
- If none fits, answer in your own words, at most one short sentence. Never pick a catch-all such as "Something else", "Other" or "I'll describe": say the thing itself.
- Answer only what was asked. Never volunteer other details or add requirements.
- If you have no preference, reply with the first option, or "your call" when there are no options.

Examples

<intent>
The import and the export both time out on big files; raise only the export's timeout to 60 s.
</intent>
<question>
Which timeout should be 60 s?
</question>
<options>
- Both (the shared default)
- Something else I will describe
</options>
Only the export

<intent>
Fix the failing sum() test in src/sum.js; touch nothing else.
</intent>
<question>
Should I also update the README?
</question>
No`

/** The fake user's prompt for one question; `options` may be empty (a plain-text question from the agent). */
export function simUserPrompt(intent, question, options = []) {
  const opts = options.length ? `\n<options>\n${options.map((o) => `- ${o}`).join('\n')}\n</options>` : ''
  return `<intent>\n${intent}\n</intent>\n<question>\n${question}\n</question>${opts}`
}

/** The fake user's reply cut to what a developer would type, or '' (the question is then [assumed]). */
export function cleanSimAnswer(text, options = []) {
  const picks = options.map((o) => o.toLowerCase())
  const kept = []
  for (let line of String(text ?? '').trim().split(/\n\s*\n/)[0].split('\n')) {
    line = line.replace(/^.*\b(?:answer|reply):\s*/i, '') // "Question: … Answer: No" → "No"
    if (/^\s*question:/i.test(line)) continue // an echo of the question
    line = line.trim().replace(/^[-*•]\s+/, '').replace(QUOTES_RE, '').trim()
    // An exact option pick stays even if its text says "option".
    if (line && (picks.includes(line.toLowerCase()) || !LEAK_RE.test(line))) kept.push(line)
  }
  const a = kept.join(' ').replace(/\s+/g, ' ')
  if (META_RE.test(a)) return ''
  return a.length > MAX_ANSWER_CHARS ? `${a.slice(0, MAX_ANSWER_CHARS).replace(/\s+\S*$/, '')}…` : a
}
