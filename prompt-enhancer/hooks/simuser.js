// The eval's fake user: answers a question the way the owner would, from the case's hidden intent.
// Plain ES module, no `$`: the mod (forced eval runs with EVAL_SIM_INTENT) and the eval harness both import it.

export const SIM_USER_SYSTEM = `You play a developer who gave a coding agent a request and is now answering one of its questions. <intent> says what you really meant; the agent never sees it.

Reply with only your answer, typed the way a busy developer would:
- If one of the options matches your intent, reply with that option's text exactly.
- Otherwise answer in your own words, at most one short sentence.
- Answer only what was asked. Never reveal other parts of your intent, never explain, never add requirements.
- If your intent doesn't settle it, pick the first option, or reply "your call" when there are no options.`

/** The fake user's prompt for one question; `options` may be empty (a plain-text question from the agent). */
export function simUserPrompt(intent, question, options = []) {
  const opts = options.length ? `\n<options>\n${options.map((o) => `- ${o}`).join('\n')}\n</options>` : ''
  return `<intent>\n${intent}\n</intent>\n<question>\n${question}\n</question>${opts}`
}
