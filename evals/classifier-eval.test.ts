// evals/classifier-eval.ts against a shell stand-in for the Haiku call (as engine/pipeline.test.ts does): no live call.
import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decide } from '../engine/gate.ts'
import { route, type RouterConfig } from '../engine/router/index.ts'
import type { ClassifierResult, TaskType } from '../engine/types.ts'
import {
  asTyped, checkFrozen, failReason, flipRate, freeArms, freezeV1, labelOf, passThroughArm, readFrozenV1, report, riskOf,
  rulesArm, run, score, scoreMarkdown, textHash, unsureRisk, v1Pred, weight, WORKFLOW_OF, WORKFLOWS, type EvalRow, type Label,
  type Pred, type Workflow,
} from './classifier-eval.ts'
import { TASK_TYPES, type EvalPrompt } from './replay.ts'

const tmp = mkdtempSync(join(tmpdir(), 'wingman-clfeval-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
// $0 is "fake"; askHaiku's flags follow and are ignored. The reply comes from $REPLY, as one JSON result.
const FAKE = ['sh', '-c', 'cat >/dev/null; printf %s "$REPLY"', 'fake']
const reply = (o: object) => JSON.stringify({ type: 'result', ...o })
const pick = (t: string) => JSON.stringify({ task_type: t, second_type: null })
const row = (id: string, text: string, task_type: EvalPrompt['task_type'] = 'bug_fix', workflow = 'diagnose', cont = false, v2: object = {}) =>
  ({ id, text, task_type, source_session: 's', repo: '/r', commit: 'c', check: 'true', v2: { workflow, continues_previous: cont, ...v2 } }) as EvalPrompt
/** A classified answer of type t, nothing else set. */
const P = (t: TaskType, o: Partial<Pred> = {}): Pred => ({ ...asTyped('no_answer'), sent_as_typed: null, task_type: t, workflow: WORKFLOW_OF[t], risk_high: false, ...o })
const allPicks = (ps: EvalPrompt[], o: Record<string, TaskType> = {}) => new Map(ps.map((p) => [p.id, { task_type: o[p.id] ?? null }]))
const classified = (text: string) => { const d = decide(text, {}); if (!('classified' in d)) throw new Error('expected a classification'); return d.classified }

// Made-up control messages (none from the developer's sessions): each must pass the gate, so no arm classifies them.
const CONTROL = ['yes', 'continue', '/model sonnet', 'thanks', 'ok', 'go ahead', 'no', '/clear', 'y', 'sounds good', 'go with option 2',
  'thank you!', '1', 'ok do it', 'lgtm', 'yes please', '!git status', 'use option b', 'nope']
// Synthetic prompts with a known gate result.
const RULES_BUG = 'fix the null crash in src/auth/login.ts when the email is empty; npm test must pass'   // rules: bug_fix, high risk
const RULES_TESTS = 'add a unit test for parseDate in src/date.ts and run npm test'                    // rules: tests
const VAGUE = 'make it better'                                                                          // needs the model
const RISKY_VAGUE = 'add a migration that drops the users.email column in db/migrations'                // needs the model; migration
const LONG = 'x '.repeat(3000)                                                                          // too long for the gate

test('the synthetic prompts take the gate paths the tests rely on', () => {
  expect([RULES_BUG, RULES_TESTS, VAGUE, RISKY_VAGUE].map((x) => { const c = classified(x); return [c.decided_by, c.task_type, c.risk] }))
    .toEqual([['rules', 'bug_fix', 'high'], ['rules', 'tests', 'low'], ['needs_model', 'feature', 'low'], ['needs_model', 'migration', 'high']])
  const d = decide(LONG, {})
  expect('pass_through' in d && d.pass_through.reason).toBe('too-long')
})

test('every task type maps to one of the six workflows', () => {
  expect(Object.keys(WORKFLOW_OF).sort()).toEqual([...TASK_TYPES].sort())
  expect(new Set(Object.values(WORKFLOW_OF))).toEqual(new Set(WORKFLOWS))
  expect([WORKFLOW_OF.bug_fix, WORKFLOW_OF.feature, WORKFLOW_OF.housekeeping, WORKFLOW_OF.planning]).toEqual(['diagnose', 'change', 'write', 'decide_plan'])
})

test('the control list passes the gate, so pass-through, rules-only and frozen v1 all send it as typed', () => {
  const reasons = CONTROL.map((x) => { const d = decide(x, {}); return 'pass_through' in d ? d.pass_through.reason : 'classified' })
  expect(reasons.filter((r) => r === 'classified')).toEqual([])
  expect(new Set(reasons)).toEqual(new Set(['ack', 'command', 'reply', 'bash']))
  const prompts = CONTROL.map((x, i) => row(`c${i}`, x))
  for (const p of prompts) {
    expect(passThroughArm(p).sent_as_typed).toBe('pass_through')
    expect(rulesArm(p)).toMatchObject({ sent_as_typed: 'pass_through', workflow: null, ask: null, risk_high: null })
  }
  expect(freezeV1(prompts, allPicks(prompts)).every((r) => r.pred.sent_as_typed === 'pass_through')).toBe(true)
  const s = score('rules-only', prompts.map(labelOf), new Map(prompts.map((p) => [p.id, rulesArm(p)])))
  expect(s.control).toEqual({ ack: 14, command: 2, reply: 2, bash: 1 })
  expect(scoreMarkdown(s)).toContain('- gate passes: ack 14, command 2, reply 2, bash 1')
})

test('cost weights (PROPOSED): 3 non-edit read as edit, 2 edit read as non-edit, 1 other wrong or as typed, 0 right', () => {
  const EDIT: Workflow[] = ['change', 'diagnose'], NON_EDIT: Workflow[] = ['question', 'decide_plan', 'review']
  for (const l of WORKFLOWS) {
    expect(weight(l, null)).toBe(1)
    for (const p of WORKFLOWS) {
      const want = l === p ? 0 : NON_EDIT.includes(l) && EDIT.includes(p) ? 3 : EDIT.includes(l) && NON_EDIT.includes(p) ? 2 : 1
      expect([l, p, weight(l, p)]).toEqual([l, p, want])
    }
  }
  expect([weight('question', 'change'), weight('review', 'diagnose'), weight('change', 'question'), weight('change', 'diagnose'),
    weight('write', 'change'), weight('question', 'write'), weight('write', 'write')]).toEqual([3, 3, 2, 1, 1, 1, 0])
})

test('score: every metric on synthetic rows', () => {
  const labels: Label[] = [
    { id: 'a', task_type: 'bug_fix', workflow: 'diagnose', ask: null, risk_high: true, second_job: null, continues_previous: true },
    { id: 'b', task_type: 'feature', workflow: 'change', ask: { slot: 'value' }, risk_high: false, second_job: { task_type: 'tests', relation: 'then' }, continues_previous: false },
    { id: 'c', task_type: 'codebase_question', workflow: 'question', ask: null, risk_high: false, second_job: null, continues_previous: null },
    { id: 'd', task_type: 'planning', workflow: 'decide_plan', ask: { slot: 'scope' }, risk_high: true, second_job: null, continues_previous: false },
  ]
  const preds = new Map<string, Pred>([
    ['a', P('bug_fix', { risk_high: true, second_job: { task_type: 'writing', relation: null }, continues_previous: true })],
    ['b', P('feature', { ask: { slot: 'value' }, risk_high: true, second_job: { task_type: 'tests', relation: 'then' }, continues_previous: true })],
    ['c', P('feature', { ask: { slot: 'target' } })],   // a question read as an edit
    ['d', asTyped('pass_through', { pass_reason: 'ack' })],
  ])
  const s = score('arm', labels, preds)
  expect(s.workflow).toEqual({ right: 2, as_typed: 1 })
  expect(s.types).toEqual([{ type: 'bug_fix', right: 1, n: 1, predicted: 1 }, { type: 'feature', right: 1, n: 1, predicted: 2 },
    { type: 'codebase_question', right: 0, n: 1, predicted: 0 }, { type: 'planning', right: 0, n: 1, predicted: 0 }])
  expect(s.ask).toEqual({ tp: 1, fp: 1, fn: 1, slot_right: 1, slots: true })
  expect(s.risk).toEqual({ tp: 1, fn: 1, fp: 1, negatives: 2 })
  expect(s.second).toEqual({ tp: 1, fp: 1, fn: 0, rel_right: 1, relations: true })
  expect(s.continues).toEqual({ right: 1, n: 2 })   // c has no label, d no prediction
  expect(s.control).toEqual({ ack: 1 })
  expect(s.weighted.total).toBe(4)   // c: question read as change 3, d: as typed 1
  const md = scoreMarkdown(s)
  for (const line of [
    '- workflow right 2/4 (50%); sent as typed 1 (counted wrong)',
    'bug_fix recall 1/1 (100%), precision 1/1 (100%), not judged (n < 5); feature recall 1/1 (100%), precision 1/2 (50%), not judged (n < 5)',
    '- ask: precision 1/2 (50%), recall 1/2 (50%); slot right when both ask 1/1 (100%)',
    '- risk: high-risk recall 1/2 (50%), false positives 1/2',
    '- second job: precision 1/2 (50%), recall 1/1 (100%); relation right 1/1 (100%)',
    '- continues previous: right 1/2 (50%)',
    '- cost-weighted workflow confusion (PROPOSED weights): total 4, average 1.00 per prompt',
    '| question | 1 | 0 | 0 | 0 | 0 | 0 | 0 |',
    '| decide_plan | 0 | 0 | 0 | 0 | 0 | 0 | 1 |',
  ]) expect(md).toContain(line)
  expect(md).not.toContain('latency')   // free arms have none

  // An arm with no v2 slot or relation (v1) and live timings.
  const v1ish = new Map<string, Pred>([['b', P('feature', { ask: { slot: null }, second_job: { task_type: 'tests', relation: null } })]])
  const lm = scoreMarkdown(score('v1', [labels[1]!], v1ish, { ms: [100, 200, 300, 4000], timeouts: 1 }))
  expect(lm).toContain('slot right when both ask not comparable (this arm has no v2 slots; 1 both ask)')
  expect(lm).toContain('relation right not comparable (this arm gives no relation; 1 both split)')
  expect(lm).toContain('- continues previous: not measured')
  expect(lm).toContain('- latency (ms): median 200, 90th 4000, 95th 4000; timeout rate 1/4 (25%)')
})

test('finding 5: score refuses a label with no prediction, rather than counting it as sent as typed', () => {
  const l = labelOf(row('a', VAGUE))
  expect(() => score('arm', [l], new Map())).toThrow('arm: no prediction for a')
})

test('finding 3: a type routes only with n >= 5 and both precision and recall at 80% or more', () => {
  const labels = [...Array.from({ length: 5 }, (_, i) => labelOf(row(`f${i}`, 'x', 'feature', 'change'))),
    ...Array.from({ length: 5 }, (_, i) => labelOf(row(`b${i}`, 'x', 'bug_fix', 'diagnose'))),
    ...Array.from({ length: 5 }, (_, i) => labelOf(row(`q${i}`, 'x', 'codebase_question', 'question'))),
    labelOf(row('w', 'x', 'writing', 'write'))]
  // "feature" for every edit, right on questions and on the one writing row.
  const preds = new Map(labels.map((l) => [l.id, P(l.task_type === 'bug_fix' ? 'feature' : l.task_type)]))
  const md = scoreMarkdown(score('arm', labels, preds))
  expect(md).toContain('feature recall 5/5 (100%), precision 5/10 (50%), not usable for routing')
  expect(md).toContain('bug_fix recall 0/5 (0%), precision 0/0 (-), not usable for routing')
  expect(md).toContain('codebase_question recall 5/5 (100%), precision 5/5 (100%), usable')
  expect(md).toContain('writing recall 1/1 (100%), precision 1/1 (100%), not judged (n < 5)')
  // A type only ever predicted, never labelled, is listed with its precision.
  const extra = scoreMarkdown(score('arm', [labels[0]!], new Map([[labels[0]!.id, P('debug')]])))
  expect(extra).toContain('debug recall 0/0 (-), precision 0/1 (0%), not judged (n < 5)')
})

test('labelOf reads the v2 columns', () => {
  const l = labelOf(row('a', 'x', 'bug_fix', 'diagnose', true, { ask: { slot: 'value', question: 'q' }, risk_high: true,
    second_job: { task_type: 'tests', relation: 'after_main' } }))
  expect(l).toEqual({ id: 'a', task_type: 'bug_fix', workflow: 'diagnose', ask: { slot: 'value' }, risk_high: true,
    second_job: { task_type: 'tests', relation: 'after_main' }, continues_previous: true })
})

// The router as prepare() uses it, on a fresh session, with every tier allowed and the lowest hint, so the main job
// goes to Opus exactly when the floor lifts it.
const CFG: RouterConfig = { allowed_models: ['haiku', 'sonnet', 'opus'], default_tier: 'haiku', ask_above_tokens: 1e12 }
const lifts = (c: ClassifierResult) => route({ classified: { ...c, tier_hint: 'haiku' }, session: { model: null, new_task: true, context_tokens: 1 } }, CFG).route.model === 'opus'
const grid = () => {
  const base = classified(RULES_TESTS)
  const out: ClassifierResult[] = []
  for (const task_type of TASK_TYPES) for (const risk of ['low', 'medium', 'high'] as const)
    for (const domain of ['backend', 'security', 'data'] as const) for (const second_type of [null, 'migration', 'security', 'tests', 'codebase_question'] as const)
      for (const output_kind of ['code_change', 'command'] as const)
        out.push({ ...base, task_type, risk, domain, second_type: second_type === task_type ? null : second_type, output_kind, decided_by: 'rules' })
  return out
}

test('finding 6: on every change result, v1 says high risk exactly when route() lifts the job to Opus', () => {
  const g = grid()
  const disagree = g.filter((c) => v1Pred(c).risk_high !== lifts(c))
  expect([g.length, disagree.length]).toEqual([1800, 0])
  const high = g.filter((c) => v1Pred(c).risk_high).length
  expect(high > 0 && high < g.length).toBe(true)
  // A risky second type lifts a plain change (E38).
  const plain = { ...classified(RULES_TESTS), risk: 'low' as const, domain: 'backend' as const }
  expect([lifts({ ...plain, second_type: 'migration' }), v1Pred({ ...plain, second_type: 'migration' }).risk_high]).toEqual([true, true])
  // Not limited to changes: a security-domain question is high risk on the v2 shape too.
  const q = { ...plain, task_type: 'codebase_question' as const, output_kind: 'answer' as const }
  expect([riskOf({ ...q, domain: 'security' }), riskOf({ ...q, risk: 'high' }), riskOf(q)]).toEqual([true, true, false])
})

test('finding 2: an unsure prompt sent as typed keeps the floor route() gives it through prepare()\'s unsure()', () => {
  // unsure() routes the rules' result as a change with no second type, on the rules' own decision.
  const viaUnsure = (c: ClassifierResult) => lifts({ ...c, decided_by: 'rules', second_type: null, output_kind: 'code_change' })
  const g = grid().map((c) => ({ ...c, decided_by: 'needs_model' as const, output_kind: 'answer' as const }))
  expect(g.filter((c) => unsureRisk(c) !== viaUnsure(c)).length).toBe(0)

  const prompts = [row('risky', RISKY_VAGUE, 'migration', 'change', false, { risk_high: true }), row('plain', VAGUE, 'feature', 'change')]
  expect(prompts.map(rulesArm).map((p) => [p.sent_as_typed, p.risk_high])).toEqual([['needs_model', true], ['needs_model', false]])
  const frozen = freezeV1(prompts, allPicks(prompts))
  expect(frozen.map((f) => [f.pred.sent_as_typed, f.pred.risk_high])).toEqual([['no_answer', true], ['no_answer', false]])
  const s = score('v1', prompts.map(labelOf), checkFrozen(prompts, frozen))
  expect(s.risk).toEqual({ tp: 1, fn: 0, fp: 0, negatives: 1 })
})

test('finding 2, live: a timeout on a risky unsure prompt keeps the floor', async () => {
  const r = await run([row('risky', RISKY_VAGUE, 'migration', 'change')], join(tmp, 'f2-live'),
    { claude: ['sh', '-c', 'sleep 5', 'fake'], env: { PATH: process.env.PATH }, timeout_ms: 300 })
  expect([r.rows[0]!.haiku.outcome, r.rows[0]!.v1.sent_as_typed, r.rows[0]!.v1.risk_high]).toEqual(['timeout', 'no_answer', true])
})

test('v1 on the v2 shape: type map, ask from rewrite(), riskOf, second type with no relation', () => {
  const c = classified(RULES_BUG)
  expect(v1Pred(c)).toEqual({ sent_as_typed: null, workflow: 'diagnose', task_type: 'bug_fix', ask: null, risk_high: true,
    second_job: null, continues_previous: null })
  const mig = v1Pred({ ...c, task_type: 'migration', risk: 'low', output_kind: 'code_change', domain: 'data', second_type: 'tests' })
  expect([mig.risk_high, mig.second_job]).toEqual([true, { task_type: 'tests', relation: null }])
})

test('arms: rules-only sends unsure as typed; frozen v1 uses the recorded pick; too-long rows reported apart; no prompt text', () => {
  const prompts = [row('bug', RULES_BUG), row('tst', RULES_TESTS, 'tests', 'change'), row('vague', VAGUE, 'feature', 'change'),
    row('nopick', VAGUE, 'codebase_question', 'question'), row('long', LONG, 'planning', 'decide_plan'), row('ack', 'yes', 'quick_edit', 'change')]
  expect(prompts.map((p) => rulesArm(p).sent_as_typed)).toEqual([null, null, 'needs_model', 'needs_model', 'pass_through', 'pass_through'])
  expect(rulesArm(prompts[1]!)).toMatchObject({ task_type: 'tests', workflow: 'change' })

  const frozen = freezeV1(prompts, allPicks(prompts, { vague: 'refactor', bug: 'writing' }))
  const by = new Map(frozen.map((r) => [r.id, r.pred]))
  expect(by.get('bug')).toEqual(rulesArm(prompts[0]!))            // the rules decide: the recorded pick is not used
  expect(by.get('vague')).toMatchObject({ sent_as_typed: null, task_type: 'refactor', workflow: 'change' })
  expect(by.get('nopick')!.sent_as_typed).toBe('no_answer')       // a timeout in step 2 stays a timeout
  expect(by.get('long')).toMatchObject({ sent_as_typed: 'pass_through', pass_reason: 'too-long', risk_high: null })
  expect(frozen.map((f) => f.hash)).toEqual(prompts.map((p) => textHash(p.text)))

  const path = join(tmp, 'frozen.jsonl')
  writeFileSync(path, frozen.map((r) => JSON.stringify(r)).join('\n') + '\n')
  expect(readFileSync(path, 'utf8')).not.toContain('parseDate')
  const { scores, md, tooLong } = freeArms(prompts, readFrozenV1(path))
  expect(scores.map((s) => s.arm)).toEqual(['pass-through', 'rules-only', 'v1 (frozen)'])
  expect(scores.map((s) => s.workflow)).toEqual([{ right: 0, as_typed: 6 }, { right: 2, as_typed: 4 }, { right: 3, as_typed: 3 }])
  expect(scores[0]!.weighted.total).toBe(6)   // every prompt as typed: 1 each
  expect(tooLong).toBe(1)
  expect(md).toContain('Too long for v1\'s gate (sent as typed by rules-only and v1): 1, labelled decide_plan 1.')
  expect(md).not.toContain('parseDate')
  expect(md).not.toContain('make it better')
})

test('finding 5: the frozen file is refused when its ids or texts differ from the prompts; so is a partial pick file', () => {
  const prompts = [row('a', RULES_TESTS, 'tests', 'change'), row('b', VAGUE, 'feature', 'change')]
  expect(() => freezeV1(prompts, allPicks([prompts[0]!]))).toThrow('the recorded picks: 1 prompt id(s) missing, 0 unknown')
  expect(() => freezeV1(prompts, allPicks([...prompts, row('z', 'x')]))).toThrow('the recorded picks: 0 prompt id(s) missing, 1 unknown')
  const frozen = freezeV1(prompts, allPicks(prompts))
  expect(() => freeArms(prompts, frozen.slice(1))).toThrow('the frozen v1 file: 1 prompt id(s) missing, 0 unknown')
  const edited = [prompts[0]!, { ...prompts[1]!, text: 'make it much better' }]
  expect(() => freeArms(edited, frozen)).toThrow('the frozen v1 file: 1 prompt text(s) changed since the freeze')
  expect(freeArms(prompts, frozen).scores).toHaveLength(3)
})

test('flip rate: prompts whose workflow, ask or risk differs between runs', () => {
  const r1 = new Map([['a', P('feature')], ['b', P('bug_fix', { ask: { slot: null } })], ['c', P('tests')]])
  const r2 = new Map([['a', P('codebase_question')], ['b', P('bug_fix')], ['c', P('tests')]])
  const r3 = new Map([['a', P('feature', { risk_high: true })], ['b', P('bug_fix', { ask: { slot: null } })], ['c', P('tests')]])
  expect(flipRate([r1, r2, r3])).toEqual({ n: 3, workflow: 1, ask: 1, risk: 1 })
  expect(flipRate([r1, r1])).toEqual({ n: 3, workflow: 0, ask: 0, risk: 0 })
})

test('--runs 3 with a fake claude that changes its pick between runs: per-run rows and the flip rate', async () => {
  // Two calls per run; the pick switches every two calls, so each run gets one pick.
  const ALT = ['sh', '-c', 'cat >/dev/null; n=$(cat "$CNT" 2>/dev/null || echo 0); echo $((n+1)) > "$CNT"; ' +
    'if [ $(( (n / 2) % 2 )) = 0 ]; then printf %s "$A"; else printf %s "$B"; fi', 'fake']
  const env = { PATH: process.env.PATH, CNT: join(tmp, 'cnt'), A: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.001 }),
    B: reply({ is_error: false, result: pick('codebase_question'), total_cost_usd: 0.001 }) }
  const out = join(tmp, 'runs')
  const r = await run([row('vague', VAGUE, 'feature', 'change'), row('tst', RULES_TESTS, 'tests', 'change')], out, { claude: ALT, env, runs: 3 })
  expect(r.stopped).toBeNull()
  expect(r.all.map((rs) => rs.map((x) => x.haiku.task_type))).toEqual([['feature', 'feature'], ['codebase_question', 'codebase_question'], ['feature', 'feature']])
  expect(['rows.jsonl', 'rows-r2.jsonl', 'rows-r3.jsonl', 'calls-r3.jsonl'].every((f) => existsSync(join(out, f)))).toBe(true)
  expect(r.flips).toMatchObject({ n: 2, workflow: 1, risk: 0 })   // the rules decide 'tst', so only 'vague' moves
  expect(readFileSync(join(out, 'summary.md'), 'utf8')).toContain('- flip rate over 3 runs: workflow 1/2 (50%)')
})

test('finding 4: a run refuses an --out folder that already holds a rows or calls file', async () => {
  const out = join(tmp, 'reused')
  const dear = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.4 }) }
  await run([row('a', VAGUE)], out, { claude: FAKE, env: dear })
  const again = run([row('a', VAGUE)], out, { claude: ['sh', '-c', 'sleep 5', 'fake'], env: { PATH: process.env.PATH }, timeout_ms: 300 })
  await expect(again).rejects.toThrow('already holds 2 rows or calls file(s): use a new --out')
  const onlySummary = join(tmp, 'summary-only')
  mkdirSync(onlySummary)
  writeFileSync(join(onlySummary, 'summary.md'), '')
  expect((await run([row('a', VAGUE)], onlySummary, { claude: FAKE, env: dear })).rows).toHaveLength(1)   // other files are fine
})

test('a run: the rules\' own type when they decide, Haiku\'s pick when they are unsure; costs; no prompt text', async () => {
  const env = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('bug_fix'), total_cost_usd: 0.0012 }) }
  const prompts = [row('ack', 'yes'), row('tst', RULES_TESTS, 'tests', 'change'), row('vague', VAGUE, 'feature', 'change')]
  const { rows, stopped, md } = await run(prompts, join(tmp, 'ok'), { claude: FAKE, env })
  expect(stopped).toBeNull()
  expect(rows.map((r) => [r.haiku.outcome, r.haiku.task_type, r.haiku.cost_usd])).toEqual(Array(3).fill(['ok', 'bug_fix', 0.0012]))
  expect(rows[0]!.rules.pass_through).toBe('ack')   // a control message passes the gate
  expect(rows[0]!.v1).toEqual(asTyped('pass_through', { pass_reason: 'ack' }))
  expect([rows[1]!.rules.decided_by, rows[1]!.v1.task_type]).toEqual(['rules', 'tests'])          // pick ignored
  expect([rows[2]!.rules.decided_by, rows[2]!.v1.task_type]).toEqual(['needs_model', 'bug_fix'])  // pick used
  expect(md).toContain('## v1 (live, run 1)')
  expect(md).toContain('timeout rate 0/3 (0%)')
  for (const f of ['rows.jsonl', 'calls.jsonl']) expect(readFileSync(join(tmp, 'ok', f), 'utf8')).not.toContain('parseDate')
})

test('finding 7: the call log holds a coded failure reason, never the reply, even when the reply echoes the prompt', async () => {
  // Stand-ins that echo the prompt back in the reply, as an error or as an unreadable answer.
  const echo = (isError: boolean, tail: string) => ['sh', '-c',
    `p=$(cat); printf '{"type":"result","is_error":${isError},"result":"%s ${tail}","total_cost_usd":0.001}' "$p"`, 'fake']
  const secret = 'widget nicer please'
  const cases: [string[], string | null][] = [[echo(true, 'OAuth session expired'), 'sign_in'], [echo(true, 'usage limit reached'), 'usage_limit'],
    [echo(true, 'boom'), 'other'], [echo(false, 'not json'), null]]
  for (const [i, [claude, reason]] of cases.entries()) {
    const out = join(tmp, `echo${i}`)
    const r = await run([row('a', `make the ${secret}`, 'feature', 'change')], out, { claude, env: { PATH: process.env.PATH } })
    expect(r.rows[0]!.haiku.outcome).toBe('error')
    const log = readFileSync(join(out, 'calls.jsonl'), 'utf8')
    expect(JSON.parse(log).reason).toBe(reason)
    for (const f of ['calls.jsonl', 'rows.jsonl', 'summary.md']) expect(readFileSync(join(out, f), 'utf8')).not.toContain(secret)
  }
  expect(['Failed to authenticate', 'Please run /login', 'Claude AI usage limit reached', 'quota exceeded', 'x'].map(failReason))
    .toEqual(['sign_in', 'sign_in', 'usage_limit', 'usage_limit', 'other'])
})

// The stand-in picks "security" if a key, a CLAUDE variable or the .env-only probe reached it, else "feature".
// All values are made up; none is a real key.
const PROBE = ['sh', '-c', 'cat >/dev/null; if [ -n "$ANTHROPIC_API_KEY$ANTHROPIC_AUTH_TOKEN$CLAUDE_CODE_SIMPLE$ENV_FILE_PROBE" ]; ' +
  'then printf %s "$LEAK"; else printf %s "$CLEAN"; fi', 'fake']
const PROBE_ENV = { PATH: process.env.PATH, LEAK: reply({ is_error: false, result: pick('security') }), CLEAN: reply({ is_error: false, result: pick('feature') }) }

test('finding 1: a .env in the working folder never reaches the wrapped claude (the wrapper starts with --no-env-file)', async () => {
  const dir = join(tmp, 'with-env')
  mkdirSync(dir)
  // ENV_FILE_PROBE is a name childEnv keeps, so only --no-env-file stops it.
  writeFileSync(join(dir, '.env'), 'ANTHROPIC_API_KEY=made-up-not-a-key\nANTHROPIC_AUTH_TOKEN=made-up\nCLAUDE_CODE_SIMPLE=1\nENV_FILE_PROBE=1\n')
  const here = process.cwd()
  process.chdir(dir)
  try {
    const r = await run([row('a', VAGUE, 'feature', 'change')], join(tmp, 'env-out'), { claude: PROBE, env: PROBE_ENV })
    expect(r.rows[0]!.haiku.task_type).toBe('feature')
  } finally { process.chdir(here) }
})

test('finding 1: the wrapper drops API keys and CLAUDE variables from its own environment (childEnv)', () => {
  const r = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--wrap', join(tmp, 'wrap.jsonl'), 'a', ...PROBE],
    { stdin: new Blob(['x']), env: { ...PROBE_ENV, ANTHROPIC_API_KEY: 'made-up-not-a-key', ANTHROPIC_AUTH_TOKEN: 'made-up', CLAUDE_CODE_SIMPLE: '1' } })
  expect([r.exitCode, r.stdout.toString()]).toEqual([0, PROBE_ENV.CLEAN])
})

test('no answer: a timeout, an error result; 5 failures in a row stop the run; so does the cost cap', async () => {
  const slow = await run([row('a', 'fix the crash in the login handler')], join(tmp, 'slow'),
    { claude: ['sh', '-c', 'sleep 5', 'fake'], env: { PATH: process.env.PATH }, timeout_ms: 300 })
  expect([slow.rows[0]!.haiku.outcome, slow.rows[0]!.haiku.cost_usd]).toEqual(['timeout', null])
  const errEnv = { PATH: process.env.PATH, REPLY: reply({ is_error: true, result: 'x', total_cost_usd: 0.001 }) }
  const six = Array.from({ length: 6 }, (_, i) => row(`e${i}`, 'fix the crash in the login handler'))
  const err = await run(six, join(tmp, 'err'), { claude: FAKE, env: errEnv })
  expect(err.rows.map((r) => r.haiku.outcome)).toEqual(Array(5).fill('error'))   // the wrapper logged each finished call
  expect(err.stopped).toBe('5 calls in a row failed')
  expect(err.rows.every((r) => r.haiku.cost_usd === 0.001)).toBe(true)
  expect(readFileSync(join(tmp, 'err', 'calls.jsonl'), 'utf8')).toContain('"reason":"other"')
  const dear = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.6 }) }
  const cap = await run(six, join(tmp, 'cap'), { claude: FAKE, env: dear, runs: 3 })
  expect([cap.all.length, cap.rows.length, cap.stopped]).toEqual([1, 2, 'the recorded cost passed $1'])   // the cap spans runs
  expect(readFileSync(join(tmp, 'cap', 'summary.md'), 'utf8')).toContain('Stopped after 1 run(s), 2 of 6 rows in the last')
})

test('the CLI: freezes once into --frozen, refuses a second freeze, and refuses the free arms with no frozen file', () => {
  const dir = join(tmp, 'cli')
  mkdirSync(dir)
  const prompts = [row('a', RULES_TESTS, 'tests', 'change'), row('b', VAGUE, 'feature', 'change')]
  const P_ = join(dir, 'prompts.jsonl'), R = join(dir, 'rows.jsonl'), F = join(dir, 'frozen.jsonl')
  writeFileSync(P_, prompts.map((p) => JSON.stringify(p)).join('\n') + '\n')
  writeFileSync(R, prompts.map((p) => JSON.stringify({ id: p.id, haiku: { task_type: 'refactor' } })).join('\n') + '\n')
  const cli = (...a: string[]) => {
    const r = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--prompts', P_, '--frozen', F, ...a])
    return [r.exitCode, r.stderr.toString().trim().replaceAll(dir, '<dir>')]
  }
  expect(cli('--out', join(dir, 'o1'))).toEqual([2, 'no <dir>/frozen.jsonl: run --freeze-v1 once first'])
  expect(cli('--freeze-v1', '--from', R)[0]).toBe(0)
  expect(readFrozenV1(F).map((f) => [f.id, f.pred.task_type])).toEqual([['a', 'tests'], ['b', 'refactor']])
  expect(cli('--freeze-v1', '--from', R)).toEqual([2, '<dir>/frozen.jsonl exists: v1 is frozen once'])
  expect(cli('--out', join(dir, 'o2'))[0]).toBe(0)
  expect(existsSync(join(dir, 'o2', 'summary.md'))).toBe(true)
  writeFileSync(P_, JSON.stringify({ ...prompts[0], text: 'add a unit test for parseDate' }) + '\n' + JSON.stringify(prompts[1]) + '\n')
  expect(cli('--out', join(dir, 'o3'))).toEqual([2, 'the frozen v1 file: 1 prompt text(s) changed since the freeze'])
})

test('the report scores rules, Haiku and v1 against the labels, with the ceiling and the confusion table', () => {
  const r = (id: string, label: [EvalRow['label']['task_type'], EvalRow['label']['workflow'], boolean], rules: Partial<EvalRow['rules']>,
    haiku: EvalRow['haiku']['task_type'], v1: EvalRow['v1']): EvalRow => ({
    id, label: { task_type: label[0], workflow: label[1], continues: label[2] },
    rules: { pass_through: null, task_type: null, decided_by: null, ...rules },
    haiku: { task_type: haiku, outcome: haiku ? 'ok' : 'timeout', ms: haiku ? 1000 : 4000, cost_usd: haiku ? 0.002 : null }, v1,
  })
  const rows = [
    r('a', ['bug_fix', 'diagnose', true], { task_type: 'bug_fix', decided_by: 'rules' }, 'debug', P('bug_fix')),
    r('b', ['bug_fix', 'change', false], { task_type: 'feature', decided_by: 'rules' }, 'feature', P('feature')),
    r('c', ['codebase_question', 'question', false], { task_type: 'feature', decided_by: 'needs_model' }, null, asTyped('no_answer')),
    r('d', ['housekeeping', 'change', true], { pass_through: 'ack' }, 'housekeeping', asTyped('pass_through', { pass_reason: 'ack' })),
  ]
  const md = report(rows)
  expect(md).toContain('- pass through: 1 (ack 1)')
  expect(md).toContain('- decide alone: 2; need the model: 1')
  expect(md).toContain('- where the rules decide: type right 1/2, workflow right 2/2')   // a: right; b: feature is change, label change
  expect(md).toContain('- answered 3, timed out 1, other failure 0')
  expect(md).toContain('- on the answered rows: type right 1/3, workflow right 2/3')       // a: debug->diagnose; b: feature->change; d: write vs change
  expect(md).toContain('- type right 1/4, workflow right 2/4')                             // v1: a right; b workflow right
  expect(md).toContain('- sent as typed (wrong for both): 2 (control message 1, rules unsure and no Haiku answer 1)')
  expect(md).toContain('- the label\'s task_type maps to the label\'s workflow: 2/4')       // a and c
  expect(md).toContain('| change | 1 | 0 | 0 | 0 | 0 | 1 | 0 |')   // b predicted change, d predicted write
  expect(md).toContain('| question | 0 | 0 | 0 | 0 | 0 | 0 | 1 |')
  expect(md).toContain('where the prompt continues the previous turn 1/2, where it does not 1/1')
  expect(md).toContain('- total $0.0060 over 3 of 4 calls')
  expect(md).toContain('- latency (ms, all calls): median 1000, 90th percentile 4000, max 4000')
})
