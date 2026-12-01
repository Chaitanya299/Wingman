// prompt-enhancer (Wingman): before a rough prompt is sent, either add hidden notes for Claude
// (nudge, hybrid, enhance) or, in rewrite mode (ADR-0007), replace the prompt with a clearer rewrite
// from one Haiku call while the user's own words ride along in a hidden block and win.
// Only rewrite mode changes the text (besides stripping the "*" bypass); any failure sends the prompt unchanged.
import { checkAsk, checkRewrite, keptShare } from './checks.js'
import { ASK_INSTRUCTIONS, INSTRUCTIONS, INSTRUCTIONS_VERSION, NUDGE, REWRITE_INSTRUCTIONS, REWRITE_VERSION } from './instructions.js'
import { buildModelInput, buildNotes, gate, leadOf, parseReply, stripBypass, summaryLine, typedText } from './lib.js'
import { applyAnswer, buildRewriteInput, originalBlock, parseRewrite, rewriteSkip, wordCount } from './rewrite.js'
import { SIM_USER_SYSTEM, cleanSimAnswer, simUserPrompt } from './simuser.js'

const MODEL = 'haiku'
const EFFORT = 'low'
const TIMEOUT_MS = 4500
const MAX_TOKENS = 400
// The eval's fake user (EVAL_SIM_INTENT): Sonnet low, the same model as the harness's text answers (owner, 2026-11-29).
// Its time inside $.model.complete doesn't count toward the 10 s hook limit.
const SIM_MODEL = 'sonnet'
const SIM_EFFORT = 'low'
const SIM_TIMEOUT_MS = 15000
const SIM_MAX_TOKENS = 200
const MAX_NOTES_CHARS = 1500
const MAX_INPUT_CHARS = 3000
const MAX_QUESTIONS = 3
const ASK_TIMEOUT_MS = 120000 // one budget for all of a prompt's questions
const TIMED_OUT = Symbol('timed-out')
const DEFAULT_MODE = 'nudge' // owner's choice 2026-11-29, per the sprint-1 eval rule; PROMPT_ENHANCER_MODE overrides it
const MODES = ['enhance', 'nudge', 'hybrid', 'rewrite', 'off']
// Rewrite mode's call (ADR-0007): Haiku thinks even at low effort and the thinking counts toward maxTokens
// (sharpprompt saw 370-889 output tokens for a 32-47 word rewrite); a timeout sends the prompt as typed.
const REWRITE_MAX_TOKENS = 1200
const REWRITE_TIMEOUT_MS = 6000
const REWRITE_HISTORY = 300 // rows: tool calls are rows too, and a reference can sit 9-14 text turns back
const REWRITE_STATUS = 'Wingman: rewriting your prompt… (start a prompt with * to send it as typed)'
const TRY_COMMAND = 'wingman-try'
const HISTORY_MESSAGES = 100 // tool calls and results are rows too; read past one agentic turn to find the last text turns
const META_ROWS = 50 // metadata rows kept per session
// ponytail: the store is one 4 MiB JSON file shared by every session; keep the newest 100 sessions' keys.
const META_SESSIONS = 100
// Verbose mode: one flag in the shared store, so /wingman-verbose turns it on or off in every session at once.
const VERBOSE_COMMAND = 'wingman-verbose'
const VERBOSE_KEY = 'enhancer:verbose'
const VERBOSE_DEFAULT = true // owner's choice 2026-11-29: on until /wingman-verbose off

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: VERBOSE_COMMAND,
      description: 'Show or hide the exact note Wingman adds to each prompt',
      argumentHint: '[on|off]',
    })
    try {
      await $.command.register({
        name: TRY_COMMAND,
        description: 'Show what Wingman would send for a prompt, without sending it',
        argumentHint: '<prompt>',
      })
    } catch (err) {
      $.ui.log(`enhancer: /${TRY_COMMAND} not registered (${err})`, { to: 'debug' })
    }
    return next(e)
  })

  // Dry run of rewrite mode on any text, in any mode: the same code path, nothing sent, display only.
  on('command.run', { command: TRY_COMMAND }, async ($, e) => {
    const draft = e.args.trim()
    if (!draft) return { text: `Usage: /${TRY_COMMAND} <prompt>`, isTextDisplayOnly: true }
    const t0 = Date.now()
    const fake = { text: draft, origin: { kind: 'composer' } }
    let r = { skip: gate(fake) }
    if (!r.skip) {
      try {
        r = await rewriteDraft($, fake, false)
      } catch (err) {
        r = { skip: `error (${err})` }
      } finally {
        $.ui.status(undefined)
      }
    }
    const u = r.usage
    const q = r.action === 'rewrite' ? r.questions?.[0] : undefined
    const lines = [
      r.action === 'rewrite' ? (q ? 'Wingman would ask first, then send:' : 'Wingman would send:') : `Wingman would send your prompt as typed (${r.skip ?? 'keep'}).`,
      ...(q ? ['', `Q: ${q.q}`, ...q.options.map((o, i) => `  ${i === 0 ? '(recommended) ' : ''}${o.label} → adds "${o.adds}"`)] : []),
      ...(r.action === 'rewrite' ? ['', r.text, ''] : []),
      `${Date.now() - t0} ms${u ? ` · tokens in ${u.input_tokens ?? 0} (cached ${u.cache_read_input_tokens ?? 0}) · out ${u.output_tokens ?? 0}` : ' · no model call'} · ${REWRITE_VERSION}`,
    ]
    return { text: lines.join('\n'), isTextDisplayOnly: true }
  })

  on('command.run', { command: VERBOSE_COMMAND }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg && arg !== 'on' && arg !== 'off') return { text: `Usage: /${VERBOSE_COMMAND} [on|off] (no argument flips it)` }
    const verbose = arg ? arg === 'on' : !(await isVerbose($))
    await $.store.set(VERBOSE_KEY, verbose)
    return {
      text: verbose
        ? `Wingman verbose is on: each prompt shows the exact note added to it (you see it, Claude doesn't). /${VERBOSE_COMMAND} off hides it.`
        : 'Wingman verbose is off.',
    }
  })

  on('prompt.submit', async ($, e, next) => {
    const t0 = Date.now()
    const forced = await forcedMode($)
    const mode = forced ?? (await everydayMode($))
    if (mode === 'off') return next(e)
    const verbose = await isVerbose($)

    const skip = gate(e) ?? (await sessionSkip($, e, forced))
    if (skip) {
      $.ui.log(`enhancer: skip (${skip})`, { to: 'debug' })
      if (verbose) $.ui.log(`added nothing (skip: ${skip})`)
      await writeMeta($, metaRow(mode, t0, { skip_reason: skip }))
      return next(skip === 'bypass' ? { ...e, text: stripBypass(e.text) } : e)
    }

    const context = e.context ?? []
    if (mode === 'nudge') {
      say($, verbose, 'nudge', [NUDGE])
      await writeMeta($, metaRow(mode, t0, { action: 'nudge', notes_chars: NUDGE.length }))
      return next({ ...e, context: [...context, NUDGE] })
    }

    // Hybrid: always NUDGE; Haiku only picks questions, and its notes hold just the answers and [assumed] lines.
    if (mode === 'hybrid') {
      let p = await draftReply($, e, ASK_INSTRUCTIONS).catch(() => ({ skip: 'model:error' })) // any failure: NUDGE alone
      // Same size check as enhance, on the largest the notes can get: every question assumed.
      if (p.action === 'ask' && buildNotes({}, [], p.questions).length > MAX_NOTES_CHARS) p = { skip: 'too-long' }
      const questions = p.action === 'ask' ? p.questions : []
      if (!questions.length) {
        say($, verbose, 'nudge', [NUDGE])
        await writeMeta($, metaRow(mode, t0, { action: 'nudge', notes_chars: NUDGE.length, ...(p.skip && { skip_reason: p.skip }) }))
        return next({ ...e, context: [...context, NUDGE] })
      }
      const { answers, unanswered, asked } = await askAll($, e, questions, forced)
      const notes = buildNotes({}, answers, unanswered)
      say($, verbose, asked ? `nudge · asks ${asked}` : 'nudge', [NUDGE, notes])
      await writeMeta($, metaRow(mode, t0, { action: 'ask', notes_chars: NUDGE.length + notes.length, asked, answered: answers.length }))
      return next({ ...e, context: [...context, NUDGE, notes] })
    }

    // Rewrite (ADR-0007): one Haiku call replaces the text; the typed words ride along hidden and win.
    if (mode === 'rewrite') {
      let r
      try {
        r = await rewriteDraft($, e, forced)
      } catch (err) {
        r = { skip: 'error' } // fail open: the prompt goes as typed
        $.ui.log(`enhancer: rewrite failed (${err})`, { to: 'debug' })
      } finally {
        $.ui.status(undefined)
      }
      const typed = typedText(e.text).trim()
      const u = r.usage ?? {}
      const fields = {
        rewrite_version: REWRITE_VERSION,
        draft_words: wordCount(typed),
        in_tokens: u.input_tokens ?? 0,
        out_tokens: u.output_tokens ?? 0,
        cache_read: u.cache_read_input_tokens ?? 0,
      }
      // One question for a value only the user knows (plan Phase 6): the picked option's sentence is added in code,
      // with no second call. Nobody answering (Esc, timeout, a session nobody watches) sends the prompt as typed.
      let text = r.text
      let asked = 0
      if (r.action === 'rewrite' && r.questions) {
        const q = r.questions[0]
        const labels = q.options.map((o, i) => (i === 0 ? `${o.label} (recommended)` : o.label))
        const res = await askAll($, e, [{ q: q.q, options: labels }], forced)
        asked = res.asked
        if (res.answers.length) text = applyAnswer(text, q, res.answers[0].a)
        else r = { skip: 'unanswered', usage: r.usage }
      }
      if (r.action !== 'rewrite') {
        const why = r.skip ?? 'keep'
        $.ui.log(`enhancer: ${why}`, { to: 'debug' })
        if (verbose) $.ui.log(`kept your prompt as typed (${why})`)
        await writeMeta($, metaRow(mode, t0, { action: 'keep', ...(r.skip && { skip_reason: r.skip }), asked, ...fields }))
        return next(e)
      }
      const block = originalBlock(typed)
      const secs = ((Date.now() - t0) / 1000).toFixed(1)
      say($, verbose, `rewrote · ${wordCount(typed)}→${wordCount(text)} words${asked ? ' · asked 1' : ''} · ${secs} s`, [text, block])
      const kept_share = Math.round(keptShare(typed, text) * 100) / 100 // logged only, never a gate (plan 4.5)
      await writeMeta($, metaRow(mode, t0, { action: 'rewrite', notes_chars: block.length, rewrite_words: wordCount(text), kept_share, asked, answered: asked ? 1 : 0, ...fields }))
      return next({ ...e, text: leadOf(e.text) + text, context: [...context, block] })
    }

    let p = await draftReply($, e, INSTRUCTIONS)
    const questions = p.questions?.slice(0, MAX_QUESTIONS) ?? []
    // Size check on the largest the notes can get from the reply: every question assumed.
    if (!p.skip && p.action !== 'pass' && buildNotes(p, [], questions).length > MAX_NOTES_CHARS) p = { skip: 'too-long' }
    if (p.skip || p.action === 'pass') {
      $.ui.log(`enhancer: ${p.skip ?? 'pass'}`, { to: 'debug' })
      if (verbose) $.ui.log(`added nothing (${p.skip ?? 'pass'})`)
      await writeMeta($, metaRow(mode, t0, p.skip ? { skip_reason: p.skip } : { action: 'pass' }))
      return next(e)
    }

    const { answers, unanswered, asked } = await askAll($, e, questions, forced)
    const notes = buildNotes(p, answers, unanswered)
    say($, verbose, summaryLine(notes, asked), [notes])
    await writeMeta($, metaRow(mode, t0, { action: p.action, notes_chars: notes.length, asked, answered: answers.length }))
    return next({ ...e, context: [...context, notes] })
  })
}

// One Haiku call on the redacted conversation tail and draft; the parsed reply, or { skip } if unanswered.
async function draftReply($, e, system) {
  const history = await $.session.messages({ last: HISTORY_MESSAGES })
  const input = await $.session.redact(buildModelInput(history, e.text, MAX_INPUT_CHARS))
  const r = await $.model.complete({
    model: MODEL,
    effort: EFFORT,
    maxTokens: MAX_TOKENS,
    timeoutMs: TIMEOUT_MS,
    system: [{ text: system, cache: true }],
    prompt: input,
  })
  return r.isAnswered ? parseReply(r.text) : { skip: `model:${r.reason}` }
}

// Rewrite mode's one Haiku call and its checks: { action: 'rewrite', text, usage } or { action: 'keep' | skip, usage? }.
// The caller clears the status line. Secrets, pastes, replies and the like never reach the model (rewriteSkip).
async function rewriteDraft($, e, forced) {
  const history = await $.session.messages({ last: REWRITE_HISTORY })
  const skip = rewriteSkip(e, history, { forced })
  if (skip) return { skip }
  const typed = typedText(e.text).trim()
  // A secret the regexes missed: the redactor would put [REDACTED] into the rewrite, so send it as typed.
  if ((await $.session.redact(typed)) !== typed) return { skip: 'secret' }
  const input = await $.session.redact(buildRewriteInput(history, e.text))
  $.ui.status(REWRITE_STATUS)
  const r = await $.model.complete({
    model: MODEL,
    effort: EFFORT,
    maxTokens: REWRITE_MAX_TOKENS,
    timeoutMs: REWRITE_TIMEOUT_MS,
    system: [{ text: REWRITE_INSTRUCTIONS, cache: true }],
    prompt: input,
  })
  if (!r.isAnswered) return { skip: `model:${r.reason}`, usage: r.usage }
  const p = parseRewrite(r.text, typed, { outputTokens: r.usage?.output_tokens ?? 0, maxTokens: REWRITE_MAX_TOKENS })
  if (p.action !== 'rewrite') return { ...p, usage: r.usage }
  const guard = p.questions ? checkAsk(typed, p.text, p.questions, input) : checkRewrite(typed, p.text, input)
  if (guard) return { skip: `guard:${guard}`, usage: r.usage }
  return { ...p, usage: r.usage }
}

// Asks the questions in turn; one nobody answers becomes an [assumed] line, and so do the rest.
// Forced eval runs with EVAL_SIM_INTENT ask the fake user instead, wherever they run; a failed answer is assumed alone.
async function askAll($, e, questions, forced) {
  const answers = []
  const unanswered = []
  const intent = forced && questions.length > 0 ? ((await $.env.get('EVAL_SIM_INTENT')) ?? '').trim() : ''
  let askable = !intent && questions.length > 0 && (await isAskable($, e))
  let asked = 0
  // A background session has nobody to answer, and no API flag says so: cap the wait for all questions.
  // Measured live 2026-11-28: racing an open $.ui.ask against $.clock.sleep does not count toward
  // the hook's 10 s limit (20 s unanswered, hook settled normally).
  // ponytail: $.ui.ask can't be cancelled, so a timed-out dialog stays open and its late answer is ignored.
  const stop = new AbortController()
  const deadline = askable ? $.clock.sleep(ASK_TIMEOUT_MS, { signal: stop.signal }).then(() => TIMED_OUT, () => TIMED_OUT) : null
  for (const q of questions) {
    if (intent) {
      asked += 1
      const a = await simAnswer($, intent, q)
      if (a) answers.push({ q: q.q, a })
      else unanswered.push(q)
      continue
    }
    if (askable) {
      asked += 1
      try {
        const a = await Promise.race([$.ui.ask(q.q, { options: q.options, header: 'Enhancer' }), deadline])
        if (a !== TIMED_OUT) {
          answers.push({ q: q.q, a })
          continue
        }
      } catch {
        // dismissed, or nobody to ask
      }
      askable = false // assume this one and the rest
    }
    unanswered.push(q)
  }
  stop.abort()
  return { answers, unanswered, asked }
}

// The fake user's one-line answer, or '' on any failure (the question becomes [assumed]).
async function simAnswer($, intent, q) {
  try {
    const r = await $.model.complete({
      model: SIM_MODEL,
      effort: SIM_EFFORT,
      system: SIM_USER_SYSTEM,
      prompt: simUserPrompt(intent, q.q, q.options),
      maxTokens: SIM_MAX_TOKENS,
      timeoutMs: SIM_TIMEOUT_MS,
    })
    return r.isAnswered ? cleanSimAnswer(r.text, q.options) : ''
  } catch {
    return ''
  }
}

// The visible summary line ($.ui.log: a dim transcript row the model never reads); verbose adds exactly what was injected.
function say($, verbose, summary, added) {
  $.ui.log(verbose ? [summary, ...added].join('\n') : summary)
}

// The saved on/off, else the default. Best effort: an unreadable store falls back to the default, never a lost note.
async function isVerbose($) {
  try {
    const v = await $.store.get(VERBOSE_KEY)
    return typeof v === 'boolean' ? v : VERBOSE_DEFAULT
  } catch {
    return VERBOSE_DEFAULT
  }
}

// --- Session-type adapters (Stream A probe, docs/sprint/reports/probe.md).

// $.env.get reads the launching process's env; verified under -p (Stream B live run 2).
// The owner's everyday mode switch. Unlike EVAL_PROMPT_ENHANCER_MODE it does not override the headless skip.
async function everydayMode($) {
  const v = await $.env.get('PROMPT_ENHANCER_MODE')
  return MODES.includes(v) ? v : DEFAULT_MODE
}

async function forcedMode($) {
  const v = await $.env.get('EVAL_PROMPT_ENHANCER_MODE')
  return MODES.includes(v) ? v : null
}

// A plain -p / SDK run draws on no surface. The desktop app is an SDK host too and may attach none,
// so its entrypoint keeps it from being mistaken for headless (skipping the owner's main app is the worse error).
// CLAUDE_CODE_CHILD_SESSION=1 is set only on processes Claude Code itself spawns from tools and hooks (env-vars docs),
// so a scripted `claude -p` inside a desktop session is headless even though it inherits the desktop entrypoint.
async function isHeadless($) {
  if ((await $.session.surfaces()).length > 0) return false
  if (await $.env.get('CLAUDE_CODE_CHILD_SESSION')) return true
  return (await $.env.get('CLAUDE_CODE_ENTRYPOINT')) !== 'claude-desktop'
}

// 'sdk' is never a person typing (probe correction 1). With a surface (the desktop app) it's a host-injected message:
// skip it even when forced. Headless it's a -p prompt: forced eval runs enhance it, anything else skips.
async function sessionSkip($, e, forced) {
  if (e.origin?.kind === 'sdk') {
    if ((await $.session.surfaces()).length > 0) return 'origin:sdk'
    return forced ? null : 'headless'
  }
  return !forced && (await isHeadless($)) ? 'headless' : null
}

// Typed by a person: terminal and desktop-app Enter ('composer'), Remote Control ('bridge'). 'sdk' never is.
// Where nobody can answer, $.ui.ask rejects (7 ms under -p) and the question becomes an [assumed] line.
// ponytail: no API flag tells a background desktop session apart; a question there waits until the owner opens it.
async function isAskable($, e) {
  if (!['composer', 'bridge'].includes(e.origin?.kind)) return false
  return !(await isHeadless($))
}

// --- Metadata: one store key per session, no prompt text.

function metaRow(mode, t0, fields) {
  return {
    ts: new Date().toISOString(),
    mode,
    latency_ms: Date.now() - t0,
    notes_chars: 0,
    asked: 0,
    answered: 0,
    instructions_version: INSTRUCTIONS_VERSION,
    model: MODEL,
    ...fields,
  }
}

// Best effort: a full or broken store must not cost the user their notes.
async function writeMeta($, row) {
  try {
    const key = `enhancer:meta:${await $.session.id()}`
    const saved = await $.store.get(key)
    const list = Array.isArray(saved) ? saved : []
    if (list.length === 0) {
      const keys = (await $.store.keys()).filter((k) => k.startsWith('enhancer:meta:'))
      for (const old of keys.slice(0, Math.max(0, keys.length - META_SESSIONS + 1))) await $.store.delete(old)
    }
    await $.store.set(key, [...list, row].slice(-META_ROWS))
  } catch (err) {
    $.ui.log(`enhancer: metadata not saved (${err})`, { to: 'debug' })
  }
}
