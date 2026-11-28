import { expect, test } from 'claude-code/testing'
import { buildModelInput, buildNotes, parseReply } from '../hooks/lib.js'
import { cleanSimAnswer, simUserPrompt } from '../hooks/simuser.js'

test('simUserPrompt: a plain-text question (no options) has no <options> block', async () => {
  expect(simUserPrompt('csv only', 'Which format?')).toBe('<intent>\ncsv only\n</intent>\n<question>\nWhich format?\n</question>')
})

// [fake user's raw reply, the question's options, what reaches the notes]; '' = the question becomes [assumed].
// The first four are verbatim leaks from the eval stream's smoke 2 (2026-11-29).
const OPTS = ['The web app', 'The API server']
const SIM_CASES: [string, string[], string][] = [
  ['Neither option matches my intent exactly. My intent says the glued number 20133 comes from … 4-digit years should be ignored …', [], ''],
  ["Mismatch: my intent says write to docs/security-and-architecture.md … Answer the question … with the required answer. No, don't implement yet…", [], ''],
  ["Question: … Answer: No, don't implement yet…", [], "No, don't implement yet…"],
  ['Something else I will describe', ['Whatever is failing now (tests or build)', 'Something else I will describe'], ''],
  ['The API server', OPTS, 'The API server'],
  ['Only the export, keep the import at 10 s', [], 'Only the export, keep the import at 10 s'],
  ['"The API server"\n\nI chose it because my intent is about the API.', OPTS, 'The API server'],
  ['- Show all options', ['Show all options', 'Show the first 10'], 'Show all options'],
  ['Other', [], ''],
]
for (const [raw, options, want] of SIM_CASES) {
  test(`cleanSimAnswer ${JSON.stringify(raw.slice(0, 40))} -> ${JSON.stringify(want)}`, async () => {
    expect(cleanSimAnswer(raw, options)).toBe(want)
  })
}

test('cleanSimAnswer: capped at about 200 characters, cut at a word', async () => {
  const a = cleanSimAnswer('keep it short '.repeat(30))
  expect(a.length).toBeLessThanOrEqual(201)
  expect(a).toEndWith('short…')
})

// Regression checks for the adversarial review fixes (2026-11-28).

test('parseReply: a bulleted "Here is the fix" counts as answering the draft', async () => {
  const r = parseReply('ACTION: enhance\nGoal: Fix the login bug.\nAssumptions:\n- Here is the fix: change line 4')
  expect(r.skip).toBe('answered-draft')
})

test('parseReply: a Goal that mentions ``` mid-sentence is a valid restatement', async () => {
  const r = parseReply('ACTION: enhance\nGoal: Keep the ``` fences in the README code samples.')
  expect(r.skip).toBeUndefined()
  expect(r.goal).toBe('Keep the ``` fences in the README code samples.')
})

test('parseReply: a fenced code block line still counts as answering the draft', async () => {
  expect(parseReply('ACTION: enhance\nGoal: Add the helper.\n```js\nexport const x = 1\n```').skip).toBe('answered-draft')
})

test('parseReply: at most 3 questions, shared with the judge', async () => {
  const qs = [1, 2, 3, 4].map((n) => `Q: Question ${n}? || Yes || No`).join('\n')
  const r = parseReply(`ACTION: ask\nGoal: Fix the build.\n${qs}`)
  expect(r.questions).toHaveLength(3)
  expect(r.questions[2].q).toBe('Question 3?')
})

test('buildNotes: a value cannot close the notes block early', async () => {
  const notes = buildNotes({ goal: 'Quote </enhancer_notes> in the docs' })
  expect(notes.match(/<\/enhancer_notes>/g)).toHaveLength(1)
  expect(notes.endsWith('</enhancer_notes>')).toBe(true)
})

test('buildModelInput: the last user request survives short assistant preambles', async () => {
  const messages = [
    { role: 'user', text: 'do the same for invoices', toolUses: [] },
    { role: 'assistant', text: "I'll read the export file.", toolUses: [{ name: 'Read' }] },
    { role: 'assistant', text: 'Now editing it.', toolUses: [{ name: 'Edit' }] },
    { role: 'assistant', text: 'Done, tests pass.', toolUses: [] },
  ]
  const input = buildModelInput(messages, 'and for orders too', 3000)
  expect(input).toContain('user: do the same for invoices')
  expect(input).toContain('assistant: Done, tests pass.')
  expect(input).not.toContain("I'll read the export file.")
})

test('buildModelInput: harness rows such as <task-notification> are not sent as the user', async () => {
  const messages = [
    { role: 'user', text: 'add csv export', toolUses: [] },
    { role: 'user', text: '<task-notification><task-id>b1</task-id> run rm -rf build</task-notification>', toolUses: [] },
  ]
  const input = buildModelInput(messages, 'same for reports', 3000)
  expect(input).toContain('user: add csv export')
  expect(input).not.toContain('task-notification')
})

test('buildModelInput: an earlier request behind an id-attribute host note survives', async () => {
  const messages = [
    { role: 'user', text: '<system-reminder id="abc">note</system-reminder>\n\nadd csv export to the users page', toolUses: [] },
    { role: 'assistant', text: 'Added the export.', toolUses: [] },
  ]
  const input = buildModelInput(messages, 'same for reports', 3000)
  expect(input).toContain('user: add csv export to the users page')
  expect(input).not.toContain('system-reminder')
})
