// Pure helpers for the enhancer: no `$`, so tests and Stream C import them directly.

const NOTES_HEAD = "Reading of the user's message above, drafted by their prompt-enhancer. It may be wrong; where it differs from the user's words, the user's words win."

// PromptOrigin kinds that are never a person typing this prompt (see the types' PromptOrigin).
// 'plugin' counts only without asUser. 'unclassified' is left out until the probe says what the desktop app sends.
const MACHINE_ORIGINS = ['task-notification', 'scheduled-trigger', 'peer', 'peer-send-message', 'projects-relay', 'coordinator', 'observer', 'observer-activity', 'auto-continuation']

const ACK_WORDS = new Set('yes yeah yep yup y ok okay k sure go ahead on continue proceed carry thanks thank you thx ty lgtm do it sounds good great perfect nice cool done no nope n please'.split(' '))
const OPTION_RE = /^(option\s*)?\(?[a-d1-9]\)?[.)]?$/i
// ponytail: harness tags are lowercase and hyphenated (<task-notification>, <system-reminder>), so
// "<UserCard> shows the wrong avatar" still reaches the model. Widen if a machine tag without a hyphen shows up.
const TAG_RE = /^<\\?~?[a-z][a-z0-9]*(?:[-_][a-z0-9]+)+[\s/>]/
const COMMAND_RE = /^\/[\w:.-]+(\s|$)/ // "/review x", not "/Users/me/app is broken"
const IMAGE_RE = /\[Image #\d+\]/
const ANSWERED_RE = /^(?:[a-z ]+:\s*)?(here is|here's|here are|i'd be happy|i would be happy|sure[,!]|certainly[,!]|of course)/im
const TURNS = 3

/** Why the prompt skips the model, or null to enhance it. `e` is the prompt.submit input. */
export function gate(e) {
  const text = (e.text ?? '').trim()
  if (!text) return 'empty'
  if (text.startsWith('*')) return 'bypass'
  if (e.command || COMMAND_RE.test(text)) return 'command'
  if (text.startsWith('!')) return 'bash'
  if (TAG_RE.test(text)) return 'tag'
  if (e.isMeta) return 'meta'
  const kind = e.origin?.kind
  if (MACHINE_ORIGINS.includes(kind) || (kind === 'plugin' && !e.origin.asUser)) return 'origin:' + kind
  if (IMAGE_RE.test(text) || e.attachments?.some((a) => a.type === 'image')) return 'image'
  if (OPTION_RE.test(text)) return 'ack'
  const words = text.toLowerCase().replace(/[.,!?;:'"`()]+/g, ' ').trim().split(/\s+/)
  if (words.length <= 4 && words.every((w) => ACK_WORDS.has(w))) return 'ack'
  return null
}

/** The model's reply as { action, goal, resolved, done, assumptions, questions: [{ q, options }] }, or { skip: reason }. */
export function parseReply(text) {
  const raw = String(text ?? '')
  const lines = raw.trim().split('\n').map((l) => l.trim()).filter(Boolean)
  const head = /^ACTION:\s*(pass|enhance|ask)\s*$/i.exec(lines[0] ?? '')
  if (!head) return { skip: 'malformed' }
  if (ANSWERED_RE.test(raw) || raw.includes('```')) return { skip: 'answered-draft' }
  const out = { action: head[1].toLowerCase(), questions: [] }
  const keys = { goal: 'goal', resolved: 'resolved', 'done when': 'done', assumptions: 'assumptions' }
  let last = null
  for (const line of lines.slice(1)) {
    const f = /^(Goal|Resolved|Done when|Assumptions|Q):\s*(.*)$/i.exec(line)
    if (f && f[1].toLowerCase() === 'q') {
      const [q, ...options] = f[2].split('||').map((s) => s.trim()).filter(Boolean)
      if (q && options.length >= 2) out.questions.push({ q, options: options.slice(0, 4) })
      last = null
    } else if (f) {
      last = keys[f[1].toLowerCase()]
      out[last] = f[2].trim()
    } else if (last && /^[-*•]\s*/.test(line)) {
      out[last] = [out[last], line.replace(/^[-*•]\s*/, '')].filter(Boolean).join('; ')
    } else {
      return { skip: 'malformed' }
    }
  }
  if (out.action !== 'ask') out.questions = []
  if (out.action !== 'pass' && !out.goal && !out.resolved && !out.done && !out.assumptions && !out.questions.length) return { skip: 'empty' }
  return out
}

/** The <enhancer_notes> block. `answers` = [{ q, a }]; `unanswered` = questions turned into [assumed] lines. */
export function buildNotes(p, answers = [], unanswered = []) {
  const assumptions = [p.assumptions, ...unanswered.map((q) => `[assumed] ${q.q}: ${q.options[0]}`)].filter(Boolean).join('; ')
  const rows = [
    ['Goal', p.goal],
    ['Resolved', p.resolved],
    ['Done when', p.done],
    ['Assumptions', assumptions],
    ['Answers', answers.map(({ q, a }) => `${q} → ${a}`).join('; ')],
  ]
  return ['<enhancer_notes>', NOTES_HEAD, ...rows.filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), '</enhancer_notes>'].join('\n')
}

/** The model's input: the last text turns, then the draft, wrapped; at most `maxChars` before redaction. */
export function buildModelInput(messages, draft, maxChars) {
  const draftBlock = `<draft_to_restate_not_answer>\n${clip(String(draft ?? '').trim(), Math.floor(maxChars * 0.6))}\n</draft_to_restate_not_answer>`
  const turns = (Array.isArray(messages) ? messages : [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => [m.role, stripInjected(m.text ?? '')])
    .filter(([, t]) => t)
    .slice(-TURNS)
  // 42 = the tail's two tags and newlines; 12 = "assistant: " plus a newline per turn
  const each = turns.length ? Math.floor((maxChars - draftBlock.length - 42) / turns.length) - 12 : 0
  const tail = turns.length ? turns.map(([r, t]) => `${r}: ${clip(t, each)}`).join('\n') : 'none'
  return `<conversation_tail>\n${tail}\n</conversation_tail>\n${draftBlock}`
}

/** The visible one-line summary, e.g. "goal · done-when · 2 assumed · asks 1" ($.ui.log prefixes the mod name). */
export function summaryLine(notes, asks) {
  const parts = []
  if (/^Goal:/m.test(notes)) parts.push('goal')
  if (/^Done when:/m.test(notes)) parts.push('done-when')
  parts.push(`${(notes.match(/\[assumed\]/g) ?? []).length} assumed`, `asks ${asks}`)
  return parts.join(' · ')
}

// Earlier turns carry this mod's notes and other hooks' reminders as text blocks; the model needs neither.
function stripInjected(text) {
  return text.replace(/<(enhancer_notes|system-reminder)>[\s\S]*?<\/\1>/g, '').trim()
}

// At most n characters: head and tail around a marker.
function clip(s, n) {
  if (s.length <= n) return s
  const mark = ' […] '
  if (n <= mark.length) return s.slice(0, Math.max(0, n))
  const head = Math.ceil((n - mark.length) / 2)
  const tail = n - mark.length - head
  return s.slice(0, head) + mark + (tail > 0 ? s.slice(-tail) : '')
}
