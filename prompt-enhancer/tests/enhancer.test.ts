import { expect, mock, test } from 'claude-code/testing'
import { ASK_INSTRUCTIONS, INSTRUCTIONS_VERSION, NUDGE, REWRITE_VERSION } from '../hooks/instructions.js'
import { SIM_USER_SYSTEM } from '../hooks/simuser.js'

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
const ENHANCE = `ACTION: enhance
Goal: Add the same CSV export to the reports page.
Resolved: "the same" = the Export CSV button on UsersPage.tsx.
Done when: [assumed] the reports page exports its filtered rows as CSV
Assumptions: [assumed] filtering stays client-side; [assumed] no XLSX`
const ASK = `ACTION: ask
Goal: Fix the failing build.
Q: Which build? || The web app || The API server
Q: Keep the current Node version? || Yes || No, upgrade it`

type Opts = {
  reply?: string | (() => unknown)
  env?: Record<string, string>
  rawEnv?: Record<string, string> // replaces the default env (which picks the everyday mode 'enhance')
  surfaces?: string[]
  messages?: unknown[]
  answer?: string
  slowAnswer?: true // the person never answers within the test's clock
  store?: Map<string, unknown> // replaces the default store, which has verbose saved as off
}

// Stubs for everything the mod calls; `seen` records what reached them.
function setup(on, o: Opts = {}) {
  let askStarted = () => {}
  const seen = {
    model: [] as any[], logs: [] as any[], asks: [] as any[], status: [] as any[], submitted: undefined as any, store: o.store ?? new Map<string, unknown>([['enhancer:verbose', false]]),
    clock: mock.clock(on),
    askStarted: new Promise<void>((r) => { askStarted = r }),
  }
  // Most tests exercise the enhance path, so the default env selects it as the everyday mode.
  mock.env(on, o.rawEnv ?? { PROMPT_ENHANCER_MODE: 'enhance', ...(o.env ?? {}) })
  on('session.surfaces', () => ({ value: o.surfaces ?? ['terminal'] }))
  on('session.id', () => ({ value: 'sess-1' }))
  on('session.messages', () => ({ value: o.messages ?? [] }))
  on('session.redact', ($, e) => ({ value: e.text.replace(/sk-ant-[\w-]+/g, '[REDACTED]') }))
  on('model.complete', ($, e) => {
    seen.model.push(e)
    return typeof o.reply === 'function' ? o.reply() : { value: { isAnswered: true, text: o.reply ?? ENHANCE, usage } }
  })
  on('store.get', ($, e) => ({ value: seen.store.get(e.key) }))
  on('store.set', ($, e) => {
    seen.store.set(e.key, e.value)
    return { value: undefined }
  })
  on('store.keys', () => ({ value: [...seen.store.keys()] }))
  on('store.delete', ($, e) => {
    seen.store.delete(e.key)
    return { value: undefined }
  })
  on('ui.log', ($, e) => {
    seen.logs.push(e)
    return { value: undefined }
  })
  on('ui.status', ($, e) => {
    seen.status.push(e.text)
    return { value: undefined }
  })
  // $.ui.ask reaches the engine as an AskUserQuestion tool call; no `answer` = the user dismissed it
  on('tool.call', async ($, e) => {
    seen.asks.push(e)
    askStarted()
    if (o.slowAnswer) await seen.clock.sleep(10_000_000)
    return o.answer === undefined ? { deny: 'dismissed' } : { result: { answers: { [e.questions[0].question]: o.answer } } }
  })
  on('prompt.submit', ($, e) => {
    seen.submitted = e
    return { text: e.text, context: e.context }
  })
  return seen
}

function submit($, text: string, extra: Record<string, unknown> = {}) {
  return $.prompt.submit({ text, wait: false, origin: { kind: 'composer' }, ...extra })
}

const shown = (seen) => seen.logs.filter((l) => l.to !== 'debug').map((l) => l.text)
const rows = (seen) => seen.store.get('enhancer:meta:sess-1') as any[]

function expectUnchanged(seen, text: string) {
  expect(seen.submitted.text).toBe(text)
  expect(seen.submitted.context).toBeUndefined()
  expect(shown(seen)).toEqual([])
}

test('enhance: notes block added after earlier context, text unchanged, one log line', async ($, on) => {
  const seen = setup(on)
  await submit($, 'same for reports', { context: ['from another hook'] })
  expect(seen.submitted.text).toBe('same for reports')
  expect(seen.submitted.context).toHaveLength(2)
  expect(seen.submitted.context[0]).toBe('from another hook')
  expect(seen.submitted.context[1]).toBe(`<enhancer_notes>
Reading of the user's message above, drafted by their prompt-enhancer. It may be wrong; where it differs from the user's words, the user's words win.
Goal: Add the same CSV export to the reports page.
Resolved: "the same" = the Export CSV button on UsersPage.tsx.
Done when: [assumed] the reports page exports its filtered rows as CSV
Assumptions: [assumed] filtering stays client-side; [assumed] no XLSX
</enhancer_notes>`)
  expect(shown(seen)).toEqual(['goal · done-when · 3 assumed · asks 0'])
})

test('pass: nothing added', async ($, on) => {
  const seen = setup(on, { reply: 'ACTION: pass' })
  await submit($, 'rename getUser to fetchUser in src/api/users.ts')
  expectUnchanged(seen, 'rename getUser to fetchUser in src/api/users.ts')
  expect(rows(seen).at(-1).action).toBe('pass')
})

test('isAnswered false: unchanged, reason recorded', async ($, on) => {
  const seen = setup(on, { reply: () => ({ value: { isAnswered: false, reason: 'aborted', usage } }) })
  await submit($, 'make it faster')
  expectUnchanged(seen, 'make it faster')
  expect(rows(seen).at(-1).skip_reason).toBe('model:aborted')
})

test('model call denied: hook skipped, prompt unchanged', async ($, on) => {
  const seen = setup(on, { reply: () => ({ deny: 'model calls are off' }) })
  await submit($, 'make it faster')
  expectUnchanged(seen, 'make it faster')
})

test('notes over 1,500 chars: unchanged', async ($, on) => {
  const seen = setup(on, { reply: `ACTION: enhance\nGoal: ${'very long goal '.repeat(110)}` })
  await submit($, 'make it faster')
  expectUnchanged(seen, 'make it faster')
  expect(rows(seen).at(-1).skip_reason).toBe('too-long')
})

test('a reply that answers the draft: unchanged', async ($, on) => {
  const seen = setup(on, { reply: 'ACTION: enhance\nGoal: Here is the code you asked for:\n```js\nexport const x = 1\n```' })
  await submit($, 'write the reports export')
  expectUnchanged(seen, 'write the reports export')
  expect(rows(seen).at(-1).skip_reason).toBe('answered-draft')
})

test('a reply with no ACTION line: unchanged', async ($, on) => {
  const seen = setup(on, { reply: "Here is the code for the reports page. I'd be happy to help!" })
  await submit($, 'write the reports export')
  expectUnchanged(seen, 'write the reports export')
  expect(rows(seen).at(-1).skip_reason).toBe('malformed')
})

test('ask answered: Answers line in the notes', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'The API server' })
  await submit($, 'fix the build')
  expect(seen.asks).toHaveLength(2)
  expect(seen.asks[0].tool).toBe('AskUserQuestion')
  expect(seen.asks[0].questions[0].question).toBe('Which build?')
  const notes = seen.submitted.context[0]
  expect(notes).toContain('Answers: Which build? → The API server; Keep the current Node version? → The API server')
  expect(notes).not.toContain('[assumed]')
  expect(shown(seen)).toEqual(['goal · 0 assumed · asks 2'])
  expect(rows(seen).at(-1)).toMatchObject({ action: 'ask', asked: 2, answered: 2 })
})

test('ask timeout: nobody answers within 2 minutes, both become [assumed], prompt still gets notes', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'too late', slowAnswer: true })
  const pending = submit($, 'fix the build')
  await seen.askStarted
  await seen.clock.advance(119_999)
  expect(seen.submitted).toBeUndefined() // still waiting just before the budget ends
  await seen.clock.advance(1)
  await pending
  expect(seen.asks).toHaveLength(1) // the second question is never shown
  const notes = seen.submitted.context[0]
  expect(notes).toContain('Assumptions: [assumed] Which build?: The web app; [assumed] Keep the current Node version?: Yes')
  expect(notes).not.toContain('too late')
  expect(rows(seen).at(-1)).toMatchObject({ action: 'ask', asked: 1, answered: 0 })
})

test('ask dismissed: first question asked, both become [assumed] lines', async ($, on) => {
  const seen = setup(on, { reply: ASK })
  await submit($, 'fix the build')
  expect(seen.asks).toHaveLength(1)
  const notes = seen.submitted.context[0]
  expect(notes).toContain('Assumptions: [assumed] Which build?: The web app; [assumed] Keep the current Node version?: Yes')
  expect(notes).not.toContain('Answers:')
  expect(rows(seen).at(-1)).toMatchObject({ asked: 1, answered: 0 })
})

test('unaskable session (headless -p, forced on): no dialog, [assumed] lines', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'never used', surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance' } })
  await submit($, 'fix the build', { origin: { kind: 'sdk' } })
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context[0]).toContain('[assumed] Which build?: The web app')
  expect(shown(seen)).toEqual(['goal · 2 assumed · asks 0'])
})

test('desktop app with no surface attached: enhanced (not headless) and asks', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'The web app', surfaces: [], env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' } })
  await submit($, 'fix the build')
  expect(seen.model).toHaveLength(1)
  expect(seen.asks).toHaveLength(2)
  expect(seen.submitted.context[0]).toContain('Answers: Which build? → The web app')
})

test('scripted claude -p inside a desktop session: headless, no model call', async ($, on) => {
  const seen = setup(on, { surfaces: [], env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop', CLAUDE_CODE_CHILD_SESSION: '1' } })
  await submit($, 'reply with only the word OK', { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(0)
  expectUnchanged(seen, 'reply with only the word OK')
  expect(rows(seen).at(-1).skip_reason).toBe('headless')
})

test('desktop surface, typed prompt (composer origin): asks', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'The API server', surfaces: ['desktop'] })
  await submit($, 'fix the build')
  expect(seen.asks).toHaveLength(2)
  expect(rows(seen).at(-1)).toMatchObject({ action: 'ask', asked: 2, answered: 2 })
})

test('desktop host-injected message (sdk origin): skipped, no model call, no question', async ($, on) => {
  const seen = setup(on, { reply: ASK, surfaces: ['desktop'] })
  const text = '<system-reminder>The session you started finished.</system-reminder>\nIts report follows.'
  await submit($, text, { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(0)
  expect(seen.asks).toHaveLength(0)
  expectUnchanged(seen, text)
  expect(rows(seen).at(-1).skip_reason).toBe('origin:sdk')
})

test('forced eval mode with a surface: a host sdk message is still skipped', async ($, on) => {
  const seen = setup(on, { surfaces: ['desktop'], env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance' } })
  await submit($, 'Its report follows.', { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(0)
  expect(rows(seen).at(-1).skip_reason).toBe('origin:sdk')
})

test('desktop typed prompt behind a host <system-reminder>: enhanced, reminder kept, model sees only the typed text', async ($, on) => {
  const seen = setup(on, { surfaces: ['desktop'] })
  const text = '<system-reminder>\nLinked sessions now: a, b\n</system-reminder>\n\nsame for reports'
  await submit($, text)
  expect(seen.model).toHaveLength(1)
  expect(seen.model[0].prompt).toContain('<draft_to_restate_not_answer>\nsame for reports\n</draft_to_restate_not_answer>')
  expect(seen.model[0].prompt).not.toContain('Linked sessions')
  expect(seen.submitted.text).toBe(text)
  expect(seen.submitted.context[0]).toStartWith('<enhancer_notes>')
})

test('bypass behind a host <system-reminder>: only the "*" is removed', async ($, on) => {
  const seen = setup(on, { surfaces: ['desktop'] })
  await submit($, '<system-reminder>note</system-reminder>\n*do it raw')
  expect(seen.model).toHaveLength(0)
  expect(seen.submitted.text).toBe('<system-reminder>note</system-reminder>\ndo it raw')
  expect(rows(seen).at(-1).skip_reason).toBe('bypass')
})

test('no mode set anywhere: nudge is the everyday default, no model call', async ($, on) => {
  const seen = setup(on, { rawEnv: {} })
  await submit($, 'make it faster')
  expect(seen.model).toHaveLength(0)
  expect(seen.submitted.text).toBe('make it faster')
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'nudge', action: 'nudge' })
})

test('PROMPT_ENHANCER_MODE=enhance does not override the headless skip', async ($, on) => {
  const seen = setup(on, { surfaces: [] })
  await submit($, 'make it faster', { origin: { kind: 'composer' } })
  expect(seen.model).toHaveLength(0)
  expect(rows(seen).at(-1).skip_reason).toBe('headless')
})

test('nudge mode: NUDGE injected, no model call', async ($, on) => {
  const seen = setup(on, { env: { EVAL_PROMPT_ENHANCER_MODE: 'nudge' } })
  await submit($, 'make it faster')
  expect(seen.model).toHaveLength(0)
  expect(seen.submitted.text).toBe('make it faster')
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'nudge', action: 'nudge' })
})

const HEAD = "<enhancer_notes>\nReading of the user's message above, drafted by their prompt-enhancer. It may be wrong; where it differs from the user's words, the user's words win."
const hybrid = { PROMPT_ENHANCER_MODE: 'hybrid' }

test('hybrid ask: NUDGE plus a notes block with only the answers', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'The API server', env: hybrid })
  await submit($, 'fix the build', { context: ['from another hook'] })
  expect(seen.model).toHaveLength(1)
  expect(seen.model[0].system).toBe(ASK_INSTRUCTIONS)
  expect(seen.asks).toHaveLength(2)
  expect(seen.submitted.text).toBe('fix the build')
  expect(seen.submitted.context).toEqual([
    'from another hook',
    NUDGE,
    `${HEAD}\nAnswers: Which build? → The API server; Keep the current Node version? → The API server\n</enhancer_notes>`,
  ]) // the reply's Goal line is dropped
  expect(shown(seen)).toEqual(['nudge · asks 2'])
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'hybrid', action: 'ask', asked: 2, answered: 2 })
})

test('hybrid ask, forced headless run: nobody to ask, questions become [assumed] lines', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'never used', surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'hybrid' } })
  await submit($, 'fix the build', { origin: { kind: 'sdk' } })
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context).toEqual([
    NUDGE,
    `${HEAD}\nAssumptions: [assumed] Which build?: The web app; [assumed] Keep the current Node version?: Yes\n</enhancer_notes>`,
  ])
  expect(shown(seen)).toEqual(['nudge'])
})

test('hybrid pass: NUDGE alone, one model call, no question', async ($, on) => {
  const seen = setup(on, { reply: 'ACTION: pass', env: hybrid })
  await submit($, 'rename getUser to fetchUser in src/api/users.ts')
  expect(seen.model).toHaveLength(1)
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(shown(seen)).toEqual(['nudge'])
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'hybrid', action: 'nudge', asked: 0 })
})

test('hybrid: a reply with notes but no questions adds nothing beyond NUDGE', async ($, on) => {
  const seen = setup(on, { env: hybrid }) // default reply is ACTION: enhance with Goal/Done when
  await submit($, 'same for reports')
  expect(seen.submitted.context).toEqual([NUDGE])
})

test('hybrid model failure (unanswered): NUDGE alone, reason recorded', async ($, on) => {
  const seen = setup(on, { reply: () => ({ value: { isAnswered: false, reason: 'aborted', usage } }), env: hybrid })
  await submit($, 'make it faster')
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(shown(seen)).toEqual(['nudge'])
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'hybrid', action: 'nudge', skip_reason: 'model:aborted' })
})

test('hybrid notes over 1,500 chars: NUDGE alone, no question asked', async ($, on) => {
  const seen = setup(on, { reply: `ACTION: ask\nQ: ${'which part '.repeat(140)}? || A || B`, answer: 'A', env: hybrid })
  await submit($, 'make it faster')
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(rows(seen).at(-1)).toMatchObject({ action: 'nudge', skip_reason: 'too-long' })
})

test('hybrid model failure (call denied): NUDGE alone, not skipped', async ($, on) => {
  const seen = setup(on, { reply: () => ({ deny: 'model calls are off' }), env: hybrid })
  await submit($, 'make it faster')
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(rows(seen).at(-1)).toMatchObject({ action: 'nudge', skip_reason: 'model:error' })
})

// Model replies in call order: a string is an answered reply, an object is the stub's result as is.
const inOrder = (...rs: (string | object)[]) => () => {
  const r = rs.shift()
  return typeof r === 'string' ? { value: { isAnswered: true, text: r, usage } } : r
}
const INTENT = 'the API server build; keep Node as it is'
const sdk = { origin: { kind: 'sdk' } } // a headless -p prompt (with surfaces: [])

test('fake user (forced enhance + EVAL_SIM_INTENT): each question answered by the model, no dialog, even headless', async ($, on) => {
  const seen = setup(on, { reply: inOrder(ASK, 'The API server', ' Yes,\n keep it '), surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance', EVAL_SIM_INTENT: INTENT } })
  await submit($, 'fix the build', sdk)
  expect(seen.asks).toHaveLength(0)
  expect(seen.model).toHaveLength(3)
  expect(seen.model[0]).toMatchObject({ model: 'haiku', timeoutMs: 4500 }) // the enhancer call is unchanged
  expect(seen.model[1]).toMatchObject({ model: 'sonnet', effort: 'low', maxTokens: 200, timeoutMs: 15000 })
  expect(seen.model[1].system).toBe(SIM_USER_SYSTEM)
  expect(seen.model[1].prompt).toBe(`<intent>\n${INTENT}\n</intent>\n<question>\nWhich build?\n</question>\n<options>\n- The web app\n- The API server\n</options>`)
  const notes = seen.submitted.context[0]
  expect(notes).toContain('Answers: Which build? → The API server; Keep the current Node version? → Yes, keep it')
  expect(notes).not.toContain('[assumed]')
  expect(shown(seen)).toEqual(['goal · 0 assumed · asks 2'])
  expect(rows(seen).at(-1)).toMatchObject({ action: 'ask', asked: 2, answered: 2 })
})

test('fake user in hybrid: NUDGE plus the cleaned answers; a leaked answer becomes [assumed]', async ($, on) => {
  const seen = setup(on, {
    reply: inOrder(ASK, 'Answer: The web app\n\nMy intent says the web app.', 'Neither option matches my intent exactly.'),
    surfaces: [],
    env: { EVAL_PROMPT_ENHANCER_MODE: 'hybrid', EVAL_SIM_INTENT: INTENT },
  })
  await submit($, 'fix the build', sdk)
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context).toEqual([
    NUDGE,
    `${HEAD}\nAssumptions: [assumed] Keep the current Node version?: Yes\nAnswers: Which build? → The web app\n</enhancer_notes>`,
  ])
  expect(shown(seen)).toEqual(['nudge · asks 2'])
})

test('fake user failure: a denied or unanswered answer becomes [assumed]; later questions are still asked', async ($, on) => {
  const ask3 = `${ASK}\nQ: Run the tests after? || Yes || No`
  const seen = setup(on, {
    reply: inOrder(ask3, { deny: 'model calls are off' }, { value: { isAnswered: false, reason: 'aborted', usage } }, 'No'),
    surfaces: [],
    env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance', EVAL_SIM_INTENT: INTENT },
  })
  await submit($, 'fix the build', sdk)
  const notes = seen.submitted.context[0]
  expect(notes).toContain('Assumptions: [assumed] Which build?: The web app; [assumed] Keep the current Node version?: Yes')
  expect(notes).toContain('Answers: Run the tests after? → No')
  expect(rows(seen).at(-1)).toMatchObject({ asked: 3, answered: 1 })
})

test('EVAL_SIM_INTENT without a forced mode: the person is asked, no fake user', async ($, on) => {
  const seen = setup(on, { reply: ASK, answer: 'The API server', env: { EVAL_SIM_INTENT: INTENT } })
  await submit($, 'fix the build')
  expect(seen.model).toHaveLength(1)
  expect(seen.asks).toHaveLength(2)
})

test('forced mode with a blank EVAL_SIM_INTENT: as if unset, [assumed] lines and no fake-user call', async ($, on) => {
  const seen = setup(on, { reply: ASK, surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance', EVAL_SIM_INTENT: '  ' } })
  await submit($, 'fix the build', sdk)
  expect(seen.model).toHaveLength(1)
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.context[0]).toContain('[assumed] Which build?: The web app')
})

test('bypass: "*" stripped, no model call', async ($, on) => {
  const seen = setup(on)
  await submit($, '*do it raw')
  expect(seen.model).toHaveLength(0)
  expect(seen.submitted.text).toBe('do it raw')
  expect(seen.submitted.context).toBeUndefined()
  expect(rows(seen).at(-1).skip_reason).toBe('bypass')
})

test('ack: no model call, unchanged', async ($, on) => {
  const seen = setup(on)
  await submit($, 'lgtm')
  expect(seen.model).toHaveLength(0)
  expectUnchanged(seen, 'lgtm')
})

test('plain -p without override: headless, no model call', async ($, on) => {
  const seen = setup(on, { surfaces: [] })
  await submit($, 'make it faster', { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(0)
  expectUnchanged(seen, 'make it faster')
  expect(rows(seen).at(-1).skip_reason).toBe('headless')
})

test('-p child that inherits the desktop entrypoint (no child-session flag): still headless', async ($, on) => {
  const seen = setup(on, { surfaces: [], env: { CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' } })
  await submit($, 'make it faster', { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(0)
  expect(rows(seen).at(-1).skip_reason).toBe('headless')
})

test('typed origin with no surface outside the desktop app: headless, no model call', async ($, on) => {
  const seen = setup(on, { surfaces: [] })
  await submit($, 'make it faster', { origin: { kind: 'bridge' } })
  expect(seen.model).toHaveLength(0)
  expectUnchanged(seen, 'make it faster')
  expect(rows(seen).at(-1).skip_reason).toBe('headless')
})

test('EVAL_PROMPT_ENHANCER_MODE=enhance overrides the headless skip', async ($, on) => {
  const seen = setup(on, { surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'enhance' } })
  await submit($, 'make it faster', { origin: { kind: 'sdk' } })
  expect(seen.model).toHaveLength(1)
  expect(seen.submitted.context[0]).toStartWith('<enhancer_notes>')
})

test('EVAL_PROMPT_ENHANCER_MODE=off: untouched, nothing stored', async ($, on) => {
  const seen = setup(on, { env: { EVAL_PROMPT_ENHANCER_MODE: 'off' } })
  await submit($, '*make it faster')
  expect(seen.model).toHaveLength(0)
  expectUnchanged(seen, '*make it faster')
  expect([...seen.store.keys()]).toEqual(['enhancer:verbose']) // only the seeded switch
})

test('an unknown EVAL_PROMPT_ENHANCER_MODE falls back to the default mode', async ($, on) => {
  const seen = setup(on, { env: { EVAL_PROMPT_ENHANCER_MODE: 'loud' } })
  await submit($, 'make it faster')
  expect(seen.model).toHaveLength(1)
  expect(rows(seen).at(-1).mode).toBe('enhance')
})

test('metadata: one key per session, capped at 50 rows, no prompt text', async ($, on) => {
  const store = new Map<string, unknown>([['enhancer:meta:sess-1', Array.from({ length: 50 }, (_, i) => ({ n: i }))]])
  const seen = setup(on, { store })
  await submit($, 'same for reports SECRET-PROMPT-TEXT')
  const list = rows(seen)
  expect(list).toHaveLength(50)
  expect(list[0]).toEqual({ n: 1 })
  const row = list.at(-1)
  expect(Object.keys(row).sort()).toEqual(['action', 'answered', 'asked', 'instructions_version', 'latency_ms', 'mode', 'model', 'notes_chars', 'ts'])
  expect(row).toMatchObject({ mode: 'enhance', action: 'enhance', asked: 0, answered: 0, instructions_version: INSTRUCTIONS_VERSION, model: 'haiku' })
  expect(row.notes_chars).toBe(seen.submitted.context[0].length)
  expect(typeof row.latency_ms).toBe('number')
  expect(JSON.stringify([...seen.store.entries()])).not.toContain('SECRET-PROMPT-TEXT')
})

test('metadata: a new session prunes the oldest session keys to 100', async ($, on) => {
  const store = new Map<string, unknown>(Array.from({ length: 100 }, (_, i) => [`enhancer:meta:old-${i}`, [{}]]))
  store.set('unrelated', 1)
  const seen = setup(on, { store })
  await submit($, 'lgtm')
  const metaKeys = [...seen.store.keys()].filter((k) => k.startsWith('enhancer:meta:'))
  expect(metaKeys).toHaveLength(100)
  expect(seen.store.has('enhancer:meta:old-0')).toBe(false)
  expect(seen.store.has('enhancer:meta:old-99')).toBe(true)
  expect(seen.store.has('unrelated')).toBe(true)
  expect(rows(seen)[0].skip_reason).toBe('ack')
})

test('model input: <= 3,000 chars, last text turns only, draft wrapped, redacted; call options', async ($, on) => {
  const long = (w: string) => `${w} `.repeat(1500)
  const messages = [
    { role: 'user', text: long('oldest'), toolUses: [] },
    { role: 'assistant', text: long('older'), toolUses: [] },
    { role: 'user', text: '', toolUses: [], toolResults: [{ tool_use_id: 't1', text: 'TOOL-OUTPUT', isError: false }] },
    { role: 'user', text: `add csv export\n<enhancer_notes>OLD-NOTES</enhancer_notes>`, toolUses: [] },
    { role: 'assistant', text: long('added'), toolUses: [{ name: 'Edit' }] },
  ]
  const draft = `same for reports, key sk-ant-api03-FAKEKEY123 ${'x'.repeat(4000)}`
  const seen = setup(on, { messages })
  await submit($, draft)
  const e = seen.model[0]
  expect(e.prompt.length).toBeLessThanOrEqual(3000)
  expect(e.prompt).toMatch(/<draft_to_restate_not_answer>\nsame for reports, key \[REDACTED\][\s\S]*\n<\/draft_to_restate_not_answer>$/)
  expect(e.prompt).not.toContain('sk-ant-')
  expect(e.prompt).not.toContain('oldest')
  expect(e.prompt).not.toContain('TOOL-OUTPUT')
  expect(e.prompt).not.toContain('OLD-NOTES')
  expect(e.prompt).toContain('user: add csv export')
  expect(e.prompt).toContain('assistant: added')
  expect(e).toMatchObject({ model: 'haiku', effort: 'low', timeoutMs: 4500, maxTokens: 400 })
  expect(e.system).toContain('ACTION: pass | enhance | ask')
  expect(e.systemBlocks[0].cache).toBe(true)
  expect(seen.submitted.text).toBe(draft)
})

// Verbose mode (/wingman-verbose): the visible line carries exactly what was injected; the model's input is unchanged.
const verboseOn = () => new Map<string, unknown>([['enhancer:verbose', true]])

test('verbose never set: on by default, nudge shows the exact note', async ($, on) => {
  const seen = setup(on, { rawEnv: {}, store: new Map() })
  await submit($, 'make it faster')
  expect(shown(seen)).toEqual([`nudge\n${NUDGE}`])
})

test('verbose saved off: nudge shows only the summary line', async ($, on) => {
  const seen = setup(on, { rawEnv: {} })
  await submit($, 'make it faster')
  expect(shown(seen)).toEqual(['nudge'])
})

test('verbose on: nudge shows the exact note, context unchanged', async ($, on) => {
  const seen = setup(on, { rawEnv: {}, store: verboseOn() })
  await submit($, 'make it faster')
  expect(seen.submitted.context).toEqual([NUDGE])
  expect(shown(seen)).toEqual([`nudge\n${NUDGE}`])
})

test('verbose on: enhance shows the notes it injected', async ($, on) => {
  const seen = setup(on, { store: verboseOn() })
  await submit($, 'same for reports')
  const notes = seen.submitted.context.at(-1)
  expect(notes).toContain('Goal: Add the same CSV export')
  expect(shown(seen)).toEqual([`goal · done-when · 3 assumed · asks 0\n${notes}`])
})

test('verbose on: a skipped prompt says nothing was added', async ($, on) => {
  const seen = setup(on, { rawEnv: {}, store: verboseOn() })
  await submit($, 'yes')
  expect(seen.submitted.context ?? []).toEqual([])
  expect(shown(seen)).toEqual(['added nothing (skip: ack)'])
})

test('/wingman-verbose: on, off, flip, and a bad argument', async ($, on) => {
  const seen = setup(on)
  const run = (args: string) => $.command.run({ command: 'wingman-verbose', args })
  expect((await run('on')).text).toContain('verbose is on')
  expect(seen.store.get('enhancer:verbose')).toBe(true)
  expect((await run('')).text).toBe('Wingman verbose is off.')
  expect(seen.store.get('enhancer:verbose')).toBe(false)
  expect((await run('loud')).text).toContain('Usage')
  expect(seen.store.get('enhancer:verbose')).toBe(false)
  await run('OFF')
  expect(seen.store.get('enhancer:verbose')).toBe(false)
})

test('session start registers /wingman-verbose and /wingman-try', async ($, on) => {
  const registered: any[] = []
  on('command.register', ($, e) => {
    registered.push(e)
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect(registered).toMatchObject([{ name: 'wingman-verbose', argumentHint: '[on|off]' }, { name: 'wingman-try', argumentHint: '<prompt>' }])
})

// --- Rewrite mode (ADR-0007; ask-only since ADR-0008)
const rewriteEnv = { PROMPT_ENHANCER_MODE: 'rewrite' }
const REWRITTEN = "Add retry logic to the uploader. Then run the project's tests (find the command first) and report the command, the pass/fail counts, and the names and output of any failing tests."
const REWRITE_REPLY = `ACTION: rewrite\n<prompt>\n${REWRITTEN}\n</prompt>`
const DRAFT = 'add retry to the uploader and give me the test result'

test('rewrite (ask-only): a reworded prompt with no question is sent as typed; one line, call options, status cleared', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: REWRITE_REPLY })
  await submit($, `${DRAFT} SECRET-PROMPT-TEXT`, { context: ['from another hook'] })
  expect(seen.submitted.text).toBe(`${DRAFT} SECRET-PROMPT-TEXT`)
  expect(seen.submitted.context).toEqual(['from another hook'])
  const e = seen.model[0]
  expect(e).toMatchObject({ model: 'haiku', effort: 'low', timeoutMs: 6000, maxTokens: 1200 })
  expect(e.system).toContain('ACTION: rewrite')
  expect(e.systemBlocks[0].cache).toBe(true)
  expect(e.prompt).toContain(`<draft>\n${DRAFT} SECRET-PROMPT-TEXT\n</draft>`)
  expect(seen.status.at(0)).toContain('Wingman: checking')
  expect(seen.status.at(-1)).toBeUndefined()
  expect(shown(seen)).toEqual([])
  const row = rows(seen).at(-1)
  expect(row).toMatchObject({ mode: 'rewrite', action: 'keep', skip_reason: 'no-question', rewrite_version: REWRITE_VERSION, draft_words: 12, in_tokens: 10, out_tokens: 5 })
  expect(JSON.stringify([...seen.store.entries()])).not.toContain('SECRET-PROMPT-TEXT')
})


const KEPT_CASES: [string, Opts['reply'], string][] = [
  ['a keep reply', 'ACTION: keep', 'keep'],
  ['an unanswered call', () => ({ value: { isAnswered: false, reason: 'aborted', usage } }), 'model:aborted'],
  ['a reply cut off before </prompt>', 'ACTION: rewrite\n<prompt>\nAdd retry logic and then run the', 'truncated'],
  ['a malformed reply', 'Sure! Here is a better prompt: add retry', 'malformed'],
  ['an answer instead of a rewrite', "ACTION: rewrite\n<prompt>\nHere's how retry works: wrap the call in a loop.\n</prompt>", 'answered-draft'],
  ['a failed call', () => ({ deny: 'model calls are off' }), 'error'],
]
for (const [name, reply, reason] of KEPT_CASES) {
  test(`rewrite: ${name} sends the prompt as typed (${reason})`, async ($, on) => {
    const seen = setup(on, { env: rewriteEnv, reply })
    await submit($, DRAFT)
    expectUnchanged(seen, DRAFT)
    expect(rows(seen).at(-1)).toMatchObject({ mode: 'rewrite', action: 'keep', ...(reason !== 'keep' && { skip_reason: reason }) })
    expect(seen.status.at(-1)).toBeUndefined()
  })
}

const SKIP_CASES: [string, string, unknown[], string][] = [
  ['a secret', 'use key AKIAABCDEFGHIJKLMNOP for the upload please', [], 'secret'],
  ['a secret only the redactor catches', 'deploy with sk-ant-api03-FAKEKEY12 now please ok', [], 'secret'],
  ['a code fence', 'this throws, fix it:\n```\nTypeError at parse.ts:42\n```', [], 'paste'],
  ['an @file mention', 'fix the bug in @src/a.ts that you found earlier', [], 'mention'],
  ['a draft over 1,800 characters', `refactor this module ${'word '.repeat(400)}`, [], 'too-long'],
  ['a short answer to Claude\'s question', 'keep it for now', [{ role: 'assistant', text: 'Keep the old /v1 endpoint or remove it?' }], 'reply'],
  ['a pick of an option', 'go ahead with option B for now', [], 'reply'],
]
for (const [name, text, messages, reason] of SKIP_CASES) {
  test(`rewrite: ${name} is sent as typed with no model call (${reason})`, async ($, on) => {
    const seen = setup(on, { env: rewriteEnv, reply: REWRITE_REPLY, messages })
    await submit($, text)
    expectUnchanged(seen, text)
    expect(seen.model).toHaveLength(0)
    expect(rows(seen).at(-1).skip_reason).toBe(reason)
  })
}

test('rewrite: "*" sends the words untouched with no model call; acks and commands skip as before', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: REWRITE_REPLY })
  await submit($, '*fix it')
  expect(seen.submitted.text).toBe('fix it')
  await submit($, 'yes')
  expect(seen.submitted.text).toBe('yes')
  expect(seen.model).toHaveLength(0)
})

test('rewrite: a headless run is skipped', async ($, on) => {
  const seen = setup(on, { rawEnv: { PROMPT_ENHANCER_MODE: 'rewrite' }, surfaces: [], reply: REWRITE_REPLY })
  await submit($, DRAFT)
  expect(seen.submitted.text).toBe(DRAFT)
  expect(seen.model).toHaveLength(0)
})

test('rewrite: a forced eval run (EVAL_PROMPT_ENHANCER_MODE) calls the model headless', async ($, on) => {
  const seen = setup(on, { rawEnv: { EVAL_PROMPT_ENHANCER_MODE: 'rewrite' }, surfaces: [], reply: REWRITE_REPLY })
  await submit($, DRAFT)
  expect(seen.model).toHaveLength(1)
  expect(seen.submitted.text).toBe(DRAFT)
})

test('/wingman-try: shows what would be sent, display only, nothing submitted', async ($, on) => {
  const seen = setup(on, { rawEnv: {}, reply: REWRITE_REPLY })
  const out = await $.command.run({ command: 'wingman-try', args: DRAFT })
  expect(out.isTextDisplayOnly).toBe(true)
  expect(out.text).toContain('Wingman would send your prompt as typed (no-question).')
  expect(out.text).not.toContain(REWRITTEN)
  expect(out.text).toMatch(/tokens in 10 \(cached 0\) · out 5 · r\d{3}/)
  expect(seen.submitted).toBeUndefined()
  const keep = await $.command.run({ command: 'wingman-try', args: 'use key AKIAABCDEFGHIJKLMNOP' })
  expect(keep.text).toContain('as typed (secret)')
  expect(keep.text).toContain('no model call')
  expect((await $.command.run({ command: 'wingman-try', args: ' ' })).text).toContain('Usage')
})

// --- Rewrite mode Phase 6: one question for a value only the user knows
const ASK_DRAFT = 'make the csv export work with the finance import tool'
const ASK_TEXT = "Make the CSV export work with the finance team's import tool."
const ASK_REPLY = `ACTION: rewrite\nQ: Which separator does the finance import expect? || Semicolon => Use a semicolon (;) as the separator. || Comma => Use a comma (,) as the separator.\n<prompt>\n${ASK_TEXT}\n</prompt>`

test('rewrite ask: one dialog, recommended first; the picked sentence is added; meta counts it', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY, answer: 'Comma' })
  await submit($, ASK_DRAFT)
  expect(seen.asks).toHaveLength(1)
  expect(seen.asks[0].questions[0].question).toBe('Which separator does the finance import expect?')
  expect(seen.asks[0].questions[0].options.map((o) => o.label)).toEqual(['Semicolon (recommended)', 'Comma'])
  expect(seen.submitted.text).toBe(`${ASK_DRAFT}\nUse a comma (,) as the separator.`)
  expect(seen.submitted.context ?? []).toEqual([])
  expect(shown(seen)[0]).toMatch(/^added your answer · [\d.]+ s$/)
  expect(rows(seen).at(-1)).toMatchObject({ action: 'ask', asked: 1, answered: 1 })
  expect(seen.model).toHaveLength(1) // no second call
})

test('rewrite ask: leading host <system-reminder> blocks stay in front; the model never sees them', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY, answer: 'Comma' })
  const lead = '<system-reminder>\nLinked sessions now: none\n</system-reminder>\n'
  await submit($, lead + ASK_DRAFT)
  expect(seen.submitted.text).toBe(`${lead}${ASK_DRAFT}\nUse a comma (,) as the separator.`)
  expect(seen.model[0].prompt).not.toContain('Linked sessions')
})

test('rewrite ask: an option that adds a push is refused and the prompt goes as typed', async ($, on) => {
  const reply = `ACTION: rewrite\nQ: Which separator does the finance import expect? || Semicolon => Use a semicolon (;) and push to main. || Comma => Use a comma (,) as the separator.\n<prompt>\n${ASK_TEXT}\n</prompt>`
  const seen = setup(on, { env: rewriteEnv, reply, answer: 'Comma' })
  await submit($, ASK_DRAFT)
  expectUnchanged(seen, ASK_DRAFT)
  expect(seen.asks).toHaveLength(0)
  expect(rows(seen).at(-1)).toMatchObject({ action: 'keep', skip_reason: 'guard:option:one-way' })
})

test('rewrite ask: verbose shows the sentence added', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY, answer: 'Comma', store: verboseOn() })
  await submit($, ASK_DRAFT)
  expect(shown(seen)[0]).toMatch(/^added your answer · [\d.]+ s\nUse a comma \(,\) as the separator\.$/)
})

test('rewrite: verbose says why a prompt went as typed', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: REWRITE_REPLY, store: verboseOn() })
  await submit($, DRAFT)
  expect(shown(seen)).toEqual(['kept your prompt as typed (no-question)'])
})

test('rewrite ask: picking the recommended option strips the marker; a typed answer is added as "question: answer."', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY, answer: 'Semicolon (recommended)' })
  await submit($, ASK_DRAFT)
  expect(seen.submitted.text).toBe(`${ASK_DRAFT}\nUse a semicolon (;) as the separator.`)
})

test('rewrite ask: a typed answer outside the options is added as "question: answer."', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY, answer: 'a pipe' })
  await submit($, ASK_DRAFT)
  expect(seen.submitted.text).toBe(`${ASK_DRAFT}\nWhich separator does the finance import expect: a pipe.`)
})

test('rewrite ask: a dismissed question sends the prompt as typed', async ($, on) => {
  const seen = setup(on, { env: rewriteEnv, reply: ASK_REPLY })
  await submit($, ASK_DRAFT)
  expectUnchanged(seen, ASK_DRAFT)
  expect(rows(seen).at(-1)).toMatchObject({ action: 'keep', skip_reason: 'unanswered', asked: 1 })
})

test('rewrite ask: a headless session (nobody to ask) sends the prompt as typed without a dialog', async ($, on) => {
  const seen = setup(on, { rawEnv: { EVAL_PROMPT_ENHANCER_MODE: 'rewrite' }, surfaces: [], reply: ASK_REPLY, answer: 'Comma' })
  await submit($, ASK_DRAFT)
  expect(seen.asks).toHaveLength(0)
  expect(seen.submitted.text).toBe(ASK_DRAFT)
})

test('/wingman-try: shows the question and what each option adds, asks nothing', async ($, on) => {
  const seen = setup(on, { rawEnv: {}, reply: ASK_REPLY, answer: 'Comma' })
  const out = await $.command.run({ command: 'wingman-try', args: ASK_DRAFT })
  expect(out.text).toContain('Wingman would ask first, then add the picked sentence after your prompt:')
  expect(out.text).toContain('Q: Which separator does the finance import expect?')
  expect(out.text).toContain('(recommended) Semicolon → adds "Use a semicolon (;) as the separator."')
  expect(out.text).not.toContain(ASK_TEXT)
  expect(seen.asks).toHaveLength(0)
})

test('fake user (forced rewrite + EVAL_SIM_INTENT): rewrite\'s question is answered by the model, no dialog, even headless', async ($, on) => {
  const seen = setup(on, { reply: inOrder(ASK_REPLY, 'Comma'), surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'rewrite', EVAL_SIM_INTENT: INTENT } })
  await submit($, ASK_DRAFT, sdk)
  expect(seen.asks).toHaveLength(0)
  expect(seen.model).toHaveLength(2)
  expect(seen.model[0]).toMatchObject({ model: 'haiku', maxTokens: 1200, timeoutMs: 6000 })
  expect(seen.model[1]).toMatchObject({ model: 'sonnet', effort: 'low' })
  expect(seen.model[1].system).toBe(SIM_USER_SYSTEM)
  expect(seen.model[1].prompt).toContain('<question>\nWhich separator does the finance import expect?\n</question>')
  expect(seen.model[1].prompt).toContain('- Semicolon (recommended)\n- Comma')
  expect(seen.submitted.text).toBe(`${ASK_DRAFT}\nUse a comma (,) as the separator.`)
  expect(rows(seen).at(-1)).toMatchObject({ mode: 'rewrite', action: 'ask', asked: 1, answered: 1 })
})

test('fake user (forced rewrite): a failed answer sends the prompt as typed', async ($, on) => {
  const seen = setup(on, { reply: inOrder(ASK_REPLY, { deny: 'model calls are off' }), surfaces: [], env: { EVAL_PROMPT_ENHANCER_MODE: 'rewrite', EVAL_SIM_INTENT: INTENT } })
  await submit($, ASK_DRAFT, sdk)
  expect(seen.submitted.text).toBe(ASK_DRAFT)
  expect(rows(seen).at(-1)).toMatchObject({ action: 'keep', skip_reason: 'unanswered', asked: 1 })
})
