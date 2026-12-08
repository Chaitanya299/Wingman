// evals/classifier-eval.ts with frozen arms and a fake classifier call in place of a live one: no model call.
import { afterAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { controlMessage } from '../engine/gate.ts'
import type { TaskType } from '../engine/types.ts'
import {
  asTyped, failReason, flipRate, freeArms, labelOf, passThroughArm, readFrozen, runLive, score, scoreMarkdown, textHash, weight,
  WORKFLOW_OF, WORKFLOWS, type Frozen, type Label, type LiveArm, type Pred, type Workflow,
} from './classifier-eval.ts'
import { childEnv, TASK_TYPES, type EvalPrompt } from './replay.ts'

const tmp = mkdtempSync(join(tmpdir(), 'wingman-clfeval-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))
// $0 is "fake"; the reply comes from $REPLY, as one JSON result.
const FAKE = ['sh', '-c', 'cat >/dev/null; printf %s "$REPLY"', 'fake']
const SLOW = ['sh', '-c', 'sleep 5', 'fake']
const reply = (o: object) => JSON.stringify({ type: 'result', ...o })
const pick = (t: string) => JSON.stringify({ task_type: t, second_type: null })
const row = (id: string, text: string, task_type: EvalPrompt['task_type'] = 'bug_fix', workflow = 'diagnose', cont = false, v2: object = {}) =>
  ({ id, text, task_type, source_session: 's', repo: '/r', commit: 'c', check: 'true', v2: { workflow, continues_previous: cont, ...v2 } }) as EvalPrompt
/** A classified answer of type t, nothing else set. */
const P = (t: TaskType, o: Partial<Pred> = {}): Pred => ({ ...asTyped('no_answer'), sent_as_typed: null, task_type: t, workflow: WORKFLOW_OF[t], risk_high: false, ...o })
const frozenOf = (ps: EvalPrompt[], pred: (p: EvalPrompt) => Pred): Frozen[] => ps.map((p) => ({ id: p.id, hash: textHash(p.text), pred: pred(p) }))
const writeJsonl = (path: string, xs: object[]) => writeFileSync(path, xs.map((x) => JSON.stringify(x)).join('\n') + '\n')

/** A fake classifier call, in place of a real live arm: the gate's control check, then the wrapped command with the
 *  prompt on stdin (killed with its process group after the timeout); the reply's task_type becomes the answer. */
const fakeArm = (env: Record<string, string | undefined>): LiveArm => async (p, o) => {
  const pass = controlMessage(p.text)
  if (pass) return asTyped('pass_through', { pass_reason: pass.reason })
  const proc = Bun.spawn(o.claude, { stdin: new Blob([p.text]), stdout: 'pipe', stderr: 'ignore', env: childEnv(env), detached: true })
  const timer = setTimeout(() => { try { process.kill(-proc.pid, 'SIGKILL') } catch { /* already gone */ } }, o.timeout_ms)
  const out = await new Response(proc.stdout).text()
  await proc.exited
  clearTimeout(timer)
  try {
    const d = JSON.parse(out)
    const t = d.is_error ? null : JSON.parse(d.result).task_type
    return (TASK_TYPES as readonly string[]).includes(t) ? P(t) : null
  } catch { return null }
}
const PATH_ONLY = { PATH: process.env.PATH }

// Made-up control messages (none from the developer's sessions): each must pass the gate, so no arm classifies them.
const CONTROL = ['yes', 'continue', '/model sonnet', 'thanks', 'ok', 'go ahead', 'no', '/clear', 'y', 'sounds good', 'go with option 2',
  'thank you!', '1', 'ok do it', 'lgtm', 'yes please', '!git status', 'use option b', 'nope']
const TEXT = 'add a unit test for parseDate in src/date.ts and run npm test'   // a made-up task prompt
const VAGUE = 'make it better'

test('every task type maps to one of the six workflows', () => {
  expect(Object.keys(WORKFLOW_OF).sort()).toEqual([...TASK_TYPES].sort())
  expect(new Set(Object.values(WORKFLOW_OF))).toEqual(new Set(WORKFLOWS))
  expect([WORKFLOW_OF.bug_fix, WORKFLOW_OF.feature, WORKFLOW_OF.housekeeping, WORKFLOW_OF.planning]).toEqual(['diagnose', 'change', 'write', 'decide_plan'])
})

test('the control list passes the gate (controlMessage), and the scoring counts the passes by reason', () => {
  const reasons = CONTROL.map((x) => controlMessage(x)?.reason ?? 'classified')
  expect(reasons.filter((r) => r === 'classified')).toEqual([])
  expect(new Set(reasons)).toEqual(new Set(['ack', 'command', 'reply', 'bash']))
  expect([controlMessage(TEXT), controlMessage(VAGUE)]).toEqual([null, null])   // task prompts are not control messages
  const prompts = CONTROL.map((x, i) => row(`c${i}`, x))
  const preds = new Map(prompts.map((p) => [p.id, asTyped('pass_through', { pass_reason: controlMessage(p.text)!.reason })]))
  const s = score('gate', prompts.map(labelOf), preds)
  expect(s.control).toEqual({ ack: 14, command: 2, reply: 2, bash: 1 })
  expect(scoreMarkdown(s)).toContain('- gate passes: ack 14, command 2, reply 2, bash 1')
  expect(prompts.every((p) => passThroughArm(p).sent_as_typed === 'pass_through')).toBe(true)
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

test('score refuses a label with no prediction, rather than counting it as sent as typed', () => {
  expect(() => score('arm', [labelOf(row('a', VAGUE))], new Map())).toThrow('arm: no prediction for a')
})

test('a type routes only with n >= 5 and both precision and recall at 80% or more', () => {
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

test('the free arms: pass-through, and rules-only and v1 read from their frozen files; too-long rows reported apart', () => {
  const prompts = [row('bug', 'fix the crash', 'bug_fix', 'diagnose'), row('tst', TEXT, 'tests', 'change'),
    row('q', 'where is the parser', 'codebase_question', 'question'), row('long', 'a long plan', 'planning', 'decide_plan')]
  const rules = frozenOf(prompts, (p) => p.id === 'bug' ? P('bug_fix', { risk_high: true }) : p.id === 'long'
    ? asTyped('pass_through', { pass_reason: 'too-long' }) : asTyped('needs_model', { risk_high: false }))
  const v1 = frozenOf(prompts, (p) => p.id === 'long' ? asTyped('pass_through', { pass_reason: 'too-long' }) : P(p.task_type))
  const { scores, md, tooLong } = freeArms(prompts, v1, rules)
  expect(scores.map((s) => s.arm)).toEqual(['pass-through', 'rules-only', 'v1 (frozen)'])
  expect(scores.map((s) => s.workflow)).toEqual([{ right: 0, as_typed: 4 }, { right: 1, as_typed: 3 }, { right: 3, as_typed: 1 }])
  expect(scores.map((s) => s.weighted.total)).toEqual([4, 3, 1])
  expect(scores[1]!.control).toEqual({ 'too-long': 1 })
  expect(tooLong).toBe(1)
  expect(md).toContain('Too long for v1\'s gate (sent as typed by rules-only and v1): 1, labelled decide_plan 1.')
  expect(md).not.toContain('parseDate')
})

test('the frozen files are refused when their ids or texts differ from the prompts, naming the file', () => {
  const prompts = [row('a', TEXT, 'tests', 'change'), row('b', VAGUE, 'feature', 'change')]
  const ok = frozenOf(prompts, (p) => P(p.task_type))
  expect(() => freeArms(prompts, ok.slice(1), ok)).toThrow('the frozen v1 file: 1 prompt id(s) missing, 0 unknown')
  expect(() => freeArms(prompts, ok, [...ok, { ...ok[0]!, id: 'z' }])).toThrow('the frozen rules-only file: 0 prompt id(s) missing, 1 unknown')
  const edited = [prompts[0]!, { ...prompts[1]!, text: 'make it much better' }]
  expect(() => freeArms(edited, ok, ok)).toThrow('the frozen v1 file: 1 prompt text(s) changed since the freeze')
  expect(() => freeArms(prompts, ok, frozenOf(edited, (p) => P(p.task_type)))).toThrow('the frozen rules-only file: 1 prompt text(s) changed since the freeze')
  expect(freeArms(prompts, ok, ok).scores).toHaveLength(3)
})

test('the CLI: free arms from both frozen files; refuses a missing file or a changed prompt with exit 2', () => {
  const dir = join(tmp, 'cli')
  mkdirSync(dir)
  const prompts = [row('a', TEXT, 'tests', 'change'), row('b', VAGUE, 'feature', 'change')]
  const P_ = join(dir, 'prompts.jsonl'), V = join(dir, 'v1.jsonl'), R = join(dir, 'rules.jsonl')
  writeJsonl(P_, prompts)
  const cli = (...a: string[]) => {
    const r = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--prompts', P_, '--frozen', V, '--frozen-rules', R, ...a])
    return [r.exitCode, r.stderr.toString().trim().replaceAll(dir, '<dir>')]
  }
  expect(cli('--out', join(dir, 'o1'))).toEqual([2, 'no <dir>/v1.jsonl: remake it from the git tag classifier-v1'])
  writeJsonl(V, frozenOf(prompts, (p) => P(p.task_type)))
  expect(cli('--out', join(dir, 'o2'))).toEqual([2, 'no <dir>/rules.jsonl: remake it from the git tag classifier-v1'])
  writeJsonl(R, frozenOf(prompts, () => asTyped('needs_model', { risk_high: false })))
  expect(cli('--out', join(dir, 'o3'))[0]).toBe(0)
  expect(readFileSync(join(dir, 'o3', 'summary.md'), 'utf8')).toContain('## v1 (frozen)\n- workflow right 2/2 (100%)')
  expect(readFrozen(R)).toHaveLength(2)
  writeJsonl(P_, [{ ...prompts[0], text: 'add a unit test for parseDate' }, prompts[1]!])
  expect(cli('--out', join(dir, 'o4'))).toEqual([2, 'the frozen v1 file: 1 prompt text(s) changed since the freeze'])
})

test('flip rate: prompts whose workflow, ask or risk differs between runs', () => {
  const r1 = new Map([['a', P('feature')], ['b', P('bug_fix', { ask: { slot: null } })], ['c', P('tests')]])
  const r2 = new Map([['a', P('codebase_question')], ['b', P('bug_fix')], ['c', P('tests')]])
  const r3 = new Map([['a', P('feature', { risk_high: true })], ['b', P('bug_fix', { ask: { slot: null } })], ['c', P('tests')]])
  expect(flipRate([r1, r2, r3])).toEqual({ n: 3, workflow: 1, ask: 1, risk: 1 })
  expect(flipRate([r1, r1])).toEqual({ n: 3, workflow: 0, ask: 0, risk: 0 })
})

test('--runs 3 with a fake call that changes its answer between runs: per-run rows and the flip rate', async () => {
  // One call per run (the control message makes none); the answer switches every call.
  const ALT = ['sh', '-c', 'cat >/dev/null; n=$(cat "$CNT" 2>/dev/null || echo 0); echo $((n+1)) > "$CNT"; ' +
    'if [ $((n % 2)) = 0 ]; then printf %s "$A"; else printf %s "$B"; fi', 'fake']
  const env = { PATH: process.env.PATH, CNT: join(tmp, 'cnt'), A: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.001 }),
    B: reply({ is_error: false, result: pick('codebase_question'), total_cost_usd: 0.001 }) }
  const out = join(tmp, 'runs')
  const r = await runLive('fake', fakeArm(env), [row('vague', VAGUE, 'feature', 'change'), row('ack', 'yes')], out, { claude: ALT, timeout_ms: 4000, runs: 3 })
  expect(r.stopped).toBeNull()
  expect(r.all.map((rs) => rs.map((x) => x.pred.task_type))).toEqual([['feature', null], ['codebase_question', null], ['feature', null]])
  expect(['rows.jsonl', 'rows-r2.jsonl', 'rows-r3.jsonl', 'calls-r3.jsonl'].every((f) => existsSync(join(out, f)))).toBe(true)
  expect(r.flips).toEqual({ n: 2, workflow: 1, ask: 0, risk: 0 })   // the control message never moves
  expect(readFileSync(join(out, 'summary.md'), 'utf8')).toContain('- flip rate over 3 runs: workflow 1/2 (50%), ask 0/2 (0%), risk 0/2 (0%)')
})

test('a live run: each call through the wrapper, its cost logged; ids and predictions only, no prompt text', async () => {
  const env = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('bug_fix'), total_cost_usd: 0.0012 }) }
  const prompts = [row('ack', 'yes'), row('tst', TEXT, 'tests', 'change'), row('vague', VAGUE, 'feature', 'change')]
  const out = join(tmp, 'ok')
  const { rows, stopped, md } = await runLive('fake', fakeArm(env), prompts, out, { claude: FAKE, timeout_ms: 4000 })
  expect(stopped).toBeNull()
  expect(rows.map((r) => [r.id, r.outcome, r.pred.task_type, r.cost_usd])).toEqual([['ack', 'ok', null, null], ['tst', 'ok', 'bug_fix', 0.0012], ['vague', 'ok', 'bug_fix', 0.0012]])
  expect(rows[0]!.pred).toEqual(asTyped('pass_through', { pass_reason: 'ack' }))
  for (const line of ['## fake (live, run 1)', 'timeout rate 0/3 (0%)', '- answered 3, timed out 0, other failure 0',
    '- cost (run 1): $0.0024 over 2 of 3 calls (a killed call logs no cost)']) expect(md).toContain(line)
  for (const f of ['rows.jsonl', 'calls.jsonl', 'summary.md']) expect(readFileSync(join(out, f), 'utf8')).not.toContain('parseDate')
})

test('a run refuses an --out folder that already holds a rows or calls file', async () => {
  const out = join(tmp, 'reused')
  const dear = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.4 }) }
  await runLive('fake', fakeArm(dear), [row('a', VAGUE)], out, { claude: FAKE, timeout_ms: 4000 })
  const again = runLive('fake', fakeArm(PATH_ONLY), [row('a', VAGUE)], out, { claude: SLOW, timeout_ms: 300 })
  await expect(again).rejects.toThrow('already holds 2 rows or calls file(s): use a new --out')
  const onlySummary = join(tmp, 'summary-only')
  mkdirSync(onlySummary)
  writeFileSync(join(onlySummary, 'summary.md'), '')
  expect((await runLive('fake', fakeArm(dear), [row('a', VAGUE)], onlySummary, { claude: FAKE, timeout_ms: 4000 })).rows).toHaveLength(1)
})

test('the call log holds a coded failure reason, never the reply, even when the reply echoes the prompt', async () => {
  // Stand-ins that echo the prompt back in the reply, as an error or as an unreadable answer.
  const echo = (isError: boolean, tail: string) => ['sh', '-c',
    `p=$(cat); printf '{"type":"result","is_error":${isError},"result":"%s ${tail}","total_cost_usd":0.001}' "$p"`, 'fake']
  const secret = 'widget nicer please'
  const cases: [string[], string | null][] = [[echo(true, 'OAuth session expired'), 'sign_in'], [echo(true, 'usage limit reached'), 'usage_limit'],
    [echo(true, 'boom'), 'other'], [echo(false, 'not json'), null]]
  for (const [i, [claude, reason]] of cases.entries()) {
    const out = join(tmp, `echo${i}`)
    const r = await runLive('fake', fakeArm(PATH_ONLY), [row('a', `make the ${secret}`, 'feature', 'change')], out, { claude, timeout_ms: 4000 })
    expect(r.rows[0]!.outcome).toBe('error')
    expect(JSON.parse(readFileSync(join(out, 'calls.jsonl'), 'utf8')).reason).toBe(reason)
    for (const f of ['calls.jsonl', 'rows.jsonl', 'summary.md']) expect(readFileSync(join(out, f), 'utf8')).not.toContain(secret)
  }
  expect(['Failed to authenticate', 'Please run /login', 'Claude AI usage limit reached', 'quota exceeded', 'x'].map(failReason))
    .toEqual(['sign_in', 'sign_in', 'usage_limit', 'usage_limit', 'other'])
})

// The stand-in answers "security" if a key, a CLAUDE variable or the .env-only probe reached it, else "feature".
// All values are made up; none is a real key.
const PROBE = ['sh', '-c', 'cat >/dev/null; if [ -n "$ANTHROPIC_API_KEY$ANTHROPIC_AUTH_TOKEN$CLAUDE_CODE_SIMPLE$ENV_FILE_PROBE" ]; ' +
  'then printf %s "$LEAK"; else printf %s "$CLEAN"; fi', 'fake']
const PROBE_ENV = { PATH: process.env.PATH, LEAK: reply({ is_error: false, result: pick('security') }), CLEAN: reply({ is_error: false, result: pick('feature') }) }

test('a .env in the working folder never reaches the wrapped claude (the wrapper starts with --no-env-file)', async () => {
  const dir = join(tmp, 'with-env')
  mkdirSync(dir)
  // ENV_FILE_PROBE is a name childEnv keeps, so only --no-env-file stops it.
  writeFileSync(join(dir, '.env'), 'ANTHROPIC_API_KEY=made-up-not-a-key\nANTHROPIC_AUTH_TOKEN=made-up\nCLAUDE_CODE_SIMPLE=1\nENV_FILE_PROBE=1\n')
  const here = process.cwd()
  process.chdir(dir)
  try {
    const r = await runLive('fake', fakeArm(PROBE_ENV), [row('a', VAGUE, 'feature', 'change')], join(tmp, 'env-out'), { claude: PROBE, timeout_ms: 4000 })
    expect(r.rows[0]!.pred.task_type).toBe('feature')
  } finally { process.chdir(here) }
})

test('the wrapper drops API keys and CLAUDE variables from its own environment (childEnv)', () => {
  const r = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--wrap', join(tmp, 'wrap.jsonl'), 'a', ...PROBE],
    { stdin: new Blob(['x']), env: { ...PROBE_ENV, ANTHROPIC_API_KEY: 'made-up-not-a-key', ANTHROPIC_AUTH_TOKEN: 'made-up', CLAUDE_CODE_SIMPLE: '1' } })
  expect([r.exitCode, r.stdout.toString()]).toEqual([0, PROBE_ENV.CLEAN])
})

test('no answer: a timeout, an error result; 5 failures in a row stop the run; so does the cost cap', async () => {
  const slow = await runLive('fake', fakeArm(PATH_ONLY), [row('a', VAGUE)], join(tmp, 'slow'), { claude: SLOW, timeout_ms: 300 })
  expect([slow.rows[0]!.outcome, slow.rows[0]!.cost_usd, slow.rows[0]!.pred.sent_as_typed]).toEqual(['timeout', null, 'no_answer'])
  const errEnv = { PATH: process.env.PATH, REPLY: reply({ is_error: true, result: 'x', total_cost_usd: 0.001 }) }
  const six = Array.from({ length: 6 }, (_, i) => row(`e${i}`, VAGUE))
  const err = await runLive('fake', fakeArm(errEnv), six, join(tmp, 'err'), { claude: FAKE, timeout_ms: 4000 })
  expect(err.rows.map((r) => r.outcome)).toEqual(Array(5).fill('error'))   // the wrapper logged each finished call
  expect(err.stopped).toBe('5 calls in a row failed')
  expect(err.rows.every((r) => r.cost_usd === 0.001)).toBe(true)
  expect(readFileSync(join(tmp, 'err', 'calls.jsonl'), 'utf8')).toContain('"reason":"other"')
  const dear = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.6 }) }
  const cap = await runLive('fake', fakeArm(dear), six, join(tmp, 'cap'), { claude: FAKE, timeout_ms: 4000, runs: 3 })
  expect([cap.all.length, cap.rows.length, cap.stopped]).toEqual([1, 2, 'the recorded cost passed $1'])   // the cap spans runs
  expect(readFileSync(join(tmp, 'cap', 'summary.md'), 'utf8')).toContain('Stopped after 1 run(s), 2 of 6 rows in the last')
})
