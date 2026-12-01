// Rewrite mode's pure parts (ADR-0007): no `$`, so tests and tools/judge import them directly.
// What goes to the model (buildRewriteInput), what is never sent to it (rewriteSkip), and what is
// accepted back (parseRewrite). The checks on an accepted rewrite live in checks.js.
import { ANSWERED_RE, TAG_RE, clip, stripInjected, typedText } from './lib.js'

export const MAX_DRAFT_CHARS = 1800 // longer drafts are sent as typed (sharpprompt gate.ts clips; ours never clips a draft)
export const MAX_DRAFT_LINES = 40
export const TAIL_TURN_CHARS = 600 // each conversation turn, head and tail kept (sharpprompt rewrite.ts completePrompt)
export const TAIL_BUDGET_CHARS = 8000 // the whole conversation block
const MAX_WORDS = 180
const MIN_ROOM = 60
const LONG_WORDS = 60
const REPLY_WORDS = 12

export const wordCount = (s) => String(s ?? '').trim().split(/\s+/).filter(Boolean).length

/** How long a rewrite of this draft may be: twice the draft or 60 words, whichever is more, never past 180;
 *  a draft of 60+ words keeps its own length. Adapted from sharpprompt hooks/rewrite.ts wordLimit (MIT). */
export function wordLimit(draft) {
  const n = wordCount(draft)
  if (n >= LONG_WORDS) return n
  return Math.min(Math.max(2 * n, MIN_ROOM), MAX_WORDS)
}

/** The model input: the conversation (text turns, newest kept first, each clipped, within a budget, sent oldest
 *  first), the draft, and the per-draft limit line with a language anchor (Abdoul-sudo prompt-enhancer, MIT). */
export function buildRewriteInput(messages, draft) {
  const typed = typedText(draft).trim()
  const texts = (Array.isArray(messages) ? messages : [])
    .filter((m) => m.role === 'user' || m.role === 'assistant')
    .map((m) => [m.role, stripInjected(m.text ?? '')])
    .filter(([r, t]) => t && !(r === 'user' && TAG_RE.test(t)))
  const kept = []
  let used = 0
  for (let i = texts.length - 1; i >= 0; i--) {
    const [r, t] = texts[i]
    const line = `${r}: ${clip(t, TAIL_TURN_CHARS)}`
    if (used + line.length + 1 > TAIL_BUDGET_CHARS) break
    kept.unshift(line)
    used += line.length + 1
  }
  const anchor = typed.split(/\s+/).slice(0, 12).join(' ')
  // The draft can't close its own block early.
  const body = typed.replace(/<\/?draft>/gi, '')
  return [
    `<conversation>\n${kept.length ? kept.join('\n') : 'none'}\n</conversation>`,
    `<draft>\n${body}\n</draft>`,
    `Rewrite the draft in at most ${wordLimit(typed)} words, in the draft's language (it begins: "${anchor}"), or reply ACTION: keep.`,
  ].join('\n')
}

// Credential shapes, from prompt-preflight prompt_enhancer/safety.py (MIT, AnotherSamWithADream/prompt-preflight).
const SECRET_RES = [
  /\bsk-ant-[A-Za-z0-9_-]{16,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/,
  /\bAIza[A-Za-z0-9_-]{20,}/,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/,
  /\bBearer\s+[A-Za-z0-9._-]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{6,}/,
]
export const hasSecret = (text) => SECRET_RES.some((re) => re.test(text))

const HARNESS_TAG = /<(task-notification|system-reminder|command-[a-z-]+|local-command-[a-z-]+)[\s>]/ // sharpprompt hooks/gate.ts (MIT)
const MENTION_RE = /(^|\s)@[\w./~-]/
const PATH_RE = /[\w.-]*\/[\w./-]+|\b[\w-]+\.(?:py|ts|tsx|js|mjs|jsx|json|md|go|rs|rb|java|css|html|yml|yaml|toml|sh)\b/
const REPLY_START = /^(yes|yeah|yep|no|nope|ok|okay|sure|go ahead|proceed|continue|do it|option\s+\w)\b/i
// A short draft that gives a task ("ok fix the quoting in that function") is a new request, not an answer,
// even right after a question ("Anything else?"): it gets rewritten. Picks like "keep it for now" don't match.
const TASK_START = /^(?:(?:ok|okay|yes|yeah|sure|alright|cool|great|thanks|now|then|so|and|also|please)[,!.]?\s+)*(?:add|fix|make|change|remove|run|create|update|rename|delete|implement|write|build|refactor|move|show|explain|test|install|migrate|convert|replace|split|merge|optimi[sz]e|debug|investigate|look|check|find|list|print|set|bump|clean|speed|handle|support|wire|hook)\b/i
const ACK_EXTRA = new Set('approved agreed ship it makes sense lets lets go sounds good works for me fine all good correct right exactly yes yeah yep ok okay sure go ahead do it thanks'.split(' '))

/** Did Claude's reply end on a question? A trailing code block doesn't count (sharpprompt hooks/gate.ts endsWithQuestion, MIT). */
export function endsWithQuestion(reply) {
  let text = String(reply ?? '').trimEnd()
  while (text.endsWith('```')) {
    const open = text.lastIndexOf('```', text.length - 4)
    if (open < 0) break
    text = text.slice(0, open).trimEnd()
  }
  const tail = text.replace(/[*_`)\]"'”’»\s]+$/u, '')
  return tail.endsWith('?') || tail.endsWith('？')
}

/** The last assistant text turn in the session rows, or ''. */
export function lastAssistantText(messages) {
  const rows = Array.isArray(messages) ? messages : []
  for (let i = rows.length - 1; i >= 0; i--) {
    const m = rows[i]
    if (m.role === 'assistant' && String(m.text ?? '').trim()) return String(m.text)
    if (m.role === 'user' && String(m.text ?? '').trim() && !TAG_RE.test(String(m.text).trim())) return ''
  }
  return ''
}

/** Why rewrite mode sends this prompt as typed without a model call, or null. Runs after gate() and sessionSkip().
 *  `forced` = an eval run (EVAL_PROMPT_ENHANCER_MODE), which may come from any origin. */
export function rewriteSkip(e, messages, { forced = false } = {}) {
  const typed = typedText(e.text).trim()
  if (hasSecret(typed)) return 'secret'
  if (typed.length > MAX_DRAFT_CHARS) return 'too-long'
  if (typed.includes('```') || typed.split('\n').length > MAX_DRAFT_LINES) return 'paste'
  if (HARNESS_TAG.test(typed)) return 'tag'
  if (MENTION_RE.test(typed)) return 'mention'
  if (!forced && !['composer', 'bridge'].includes(e.origin?.kind)) return 'not-typed'
  const n = wordCount(typed)
  const short = n < REPLY_WORDS && !PATH_RE.test(typed)
  const ack = REPLY_START.test(typed)
  const task = TASK_START.test(typed)
  // Right after Claude's question a short draft is the answer ("Yes, build Phase 6", "keep it for now"),
  // unless it gives a fresh task with no yes/ok in front ("add the separators to that output").
  if (short && endsWithQuestion(lastAssistantText(messages)) && (ack || !task)) return 'reply'
  // Elsewhere a yes/ok draft is a reply unless a task follows it ("ok fix the quoting in that function").
  if (short && ack && !task) return 'reply'
  const words = typed.toLowerCase().replace(/[.,!?;:'"`()]+/g, ' ').trim().split(/\s+/)
  if (words.length <= 4 && words.every((w) => ACK_EXTRA.has(w))) return 'reply'
  return null
}

const ACTION_RE = /^\**\s*ACTION:\s*(keep|rewrite)\s*\**\s*\.?$/i
const BARE_KEEP_RE = /^[*`"']*keep[*`"'.]*$/i
const LABEL_RE = /^(?:rewritten prompt|rewrite|prompt|enhanced prompt)\s*:\s*/i

const norm = (s) => s.toLowerCase().replace(/\bplease\b/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export const MAX_OPTIONS = 3
export const MAX_ADDS_CHARS = 160
export const MAX_LABEL_CHARS = 60
const RECOMMENDED = /\s*\((?:recommended|default)\)\s*$/i

/** The Q line between the ACTION line and the prompt block: "Q: question? || label => sentence || label => sentence".
 *  One question, 2-3 options, each with the sentence it adds to the prompt if picked (sharpprompt hooks/questions.ts, MIT).
 *  Returns [] for no Q line, or null for a malformed one (the whole rewrite is then dropped: its gap was left out). */
export function parseQuestions(head) {
  const lines = head.split('\n').map((l) => l.trim()).filter((l) => /^\**\s*Q\s*\**\s*:/i.test(l))
  if (!lines.length) return []
  if (lines.length > 1) return null
  const [q, ...parts] = lines[0].replace(/^\**\s*Q\s*\**\s*:\s*\**\s*/i, '').split('||').map((s) => s.trim())
  if (!q || !q.endsWith('?') || parts.length < 2 || parts.length > MAX_OPTIONS) return null
  const options = []
  for (const part of parts) {
    const m = /^(.+?)\s*=>\s*(.+)$/.exec(part)
    if (!m) return null
    const label = m[1].replace(RECOMMENDED, '').replace(/^["'`]|["'`]$/g, '').trim()
    const adds = m[2].trim()
    if (!label || label.length > MAX_LABEL_CHARS || !adds || adds.length > MAX_ADDS_CHARS || /^(?:other|something else)\b/i.test(label)) return null
    if (options.some((o) => o.label.toLowerCase() === label.toLowerCase())) return null
    options.push({ label, adds })
  }
  return [{ q, options }]
}

/** The prompt with the picked option's sentence added; a typed answer (not one of the labels) adds "question: answer." */
export function applyAnswer(text, question, answer) {
  const a = String(answer ?? '').replace(RECOMMENDED, '').trim()
  const pick = question.options.find((o) => o.label.toLowerCase() === a.toLowerCase())
  const add = pick ? pick.adds : `${question.q.replace(/\?\s*$/, '')}: ${a}.`
  return `${text}\n${add}`
}

/** The model's reply as { action: 'keep' } | { action: 'rewrite', text } | { skip: reason }.
 *  `limit` = wordLimit(draft); `outputTokens`/`maxTokens` detect a reply cut off at the cap. */
export function parseRewrite(reply, draft, { limit = wordLimit(draft), outputTokens = 0, maxTokens = Infinity } = {}) {
  let raw = String(reply ?? '').trim()
  // A whole reply wrapped in one fence.
  const fenced = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(raw)
  if (fenced) raw = fenced[1].trim()
  const first = raw.split('\n')[0]?.trim() ?? ''
  if (BARE_KEEP_RE.test(first) && raw.split('\n').length === 1) return { action: 'keep' }
  const head = ACTION_RE.exec(first)
  if (!head) return { skip: 'malformed' }
  if (head[1].toLowerCase() === 'keep') return { action: 'keep' }
  if (outputTokens && outputTokens >= maxTokens - 8) return { skip: 'truncated' }
  const m = /<prompt>([\s\S]*?)<\/prompt>/i.exec(raw)
  if (!m) return { skip: /<prompt>/i.test(raw) ? 'truncated' : 'malformed' }
  const questions = parseQuestions(raw.slice(0, m.index))
  if (!questions) return { skip: 'bad-question' }
  let text = m[1].trim().replace(LABEL_RE, '')
  const inner = /^```[\w-]*\n([\s\S]*?)\n```$/.exec(text)
  if (inner) text = inner[1].trim()
  const q = text[0]
  if ((q === '"' || q === '“') && text.length > 1 && text.split(q === '"' ? '"' : /[“”]/).length === 3 && /["”]$/.test(text)) text = text.slice(1, -1).trim()
  if (!text) return { skip: 'empty' }
  if (ANSWERED_RE.test(text)) return { skip: 'answered-draft' }
  if (wordCount(text) > limit + 15) return { skip: 'too-long' }
  if (!questions.length && norm(text) === norm(typedText(draft))) return { action: 'keep' }
  return questions.length ? { action: 'rewrite', text, questions } : { action: 'rewrite', text }
}

/** The hidden block that carries the user's own words next to the rewrite; same tag as the notes, so
 *  stripInjected removes it from later conversation tails and a draft can't close it early. */
export function originalBlock(typed) {
  const clean = String(typed).replace(/<\/?enhancer_notes>/gi, '')
  return `<enhancer_notes>\nThe user's exact words before their prompt-enhancer reworded the message above. Where the two differ, these words win:\n${clean}\n</enhancer_notes>`
}
