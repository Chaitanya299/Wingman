// evals/classifier-eval.ts with frozen arms and a fake classifier call in place of a live one: no model call.
import { afterAll, expect, test } from 'bun:test'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { controlMessage } from '../engine/gate.ts'
import { HAIKU_TIMEOUT_MS, loadConfig } from '../engine/pipeline.ts'
import type { ModelReading, TaskType } from '../engine/types.ts'
import {
  asTyped, buildContext, checkConfirmed, checkContext, contextLine, controlCounts, failReason, flipRate, freeArms, heldoutLabels, heldoutMarkdown, labelOf,
  loadHeldout, passThroughArm, predictsControl, readFrozen, readJsonl, runLive, score, scoreMarkdown, textHash, v2Arm, V2_NOTE, weight, WORKFLOW_OF, WORKFLOWS,
  type ContextRow, type Frozen, type HeldoutRow, type Label, type LiveArm, type Pred, type Workflow,
} from './classifier-eval.ts'
import { childEnv, loadPrompts, TASK_TYPES, type EvalPrompt } from './replay.ts'

const tmp = mkdtempSync(join(tmpdir(), 'wingman-clfeval-'))
// The CLI prints paths relative to the repo, and keeps the context only where git ignores it: these live under evals/runs/.
const ROOT = join(import.meta.dir, '..')
const inRuns = join(import.meta.dir, 'runs', `.test-${process.pid}`)
const notIgnored = join(import.meta.dir, `.test-ctx-${process.pid}.json`)   // evals/ ignores *.jsonl, not *.json
afterAll(() => [tmp, inRuns, notIgnored].forEach((d) => rmSync(d, { recursive: true, force: true })))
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
  expect(lm).toContain('- latency over the 4 rows that made a classifier call (ms): median 200, 90th 4000, 95th 4000; timeout rate 1/4 (25%)')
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
    return [r.exitCode, r.stderr.toString().trim().replaceAll(relative(ROOT, dir), '<dir>')]
  }
  expect(cli('--out', join(dir, 'o1'))).toEqual([2, 'no <dir>/v1.jsonl: remake it from the git tag classifier-v1'])
  writeJsonl(V, frozenOf(prompts, (p) => P(p.task_type)))
  expect(cli('--out', join(dir, 'o2'))).toEqual([2, 'no <dir>/rules.jsonl: remake it from the git tag classifier-v1'])
  writeJsonl(R, frozenOf(prompts, () => asTyped('needs_model', { risk_high: false })))
  expect(cli('--out', join(dir, 'o3'))[0]).toBe(0)
  expect(readFileSync(join(dir, 'o3', 'summary.md'), 'utf8')).toContain('## v1 (frozen)\n- workflow right 2/2 (100%)')
  // The printed path is relative to the repo, so a run in evals/runs/ names no local folder.
  const shown = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--prompts', P_, '--frozen', V,
    '--frozen-rules', R, '--out', join(inRuns, 'free')]).stdout.toString().trim().split('\n').at(-1)
  expect(shown).toBe(`-> evals/runs/.test-${process.pid}/free/summary.md`)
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
  for (const line of ['## fake (live, run 1)', 'timeout rate 0/2 (0%)', '- answered 3, timed out 0, other failure 0',
    '- cost (run 1): $0.0024 over 2 of 3 calls (a killed call logs no cost)']) expect(md).toContain(line)
  for (const f of ['rows.jsonl', 'calls.jsonl', 'summary.md']) expect(readFileSync(join(out, f), 'utf8')).not.toContain('parseDate')
})

test('a run refuses an --out folder that already holds a rows or calls file', async () => {
  const out = join(tmp, 'reused')
  const dear = { PATH: process.env.PATH, REPLY: reply({ is_error: false, result: pick('feature'), total_cost_usd: 0.4 }) }
  await runLive('fake', fakeArm(dear), [row('a', VAGUE)], out, { claude: FAKE, timeout_ms: 4000 })
  const again = runLive('fake', fakeArm(PATH_ONLY), [row('a', VAGUE)], out, { claude: SLOW, timeout_ms: 300 })
  await expect(again).rejects.toThrow('already holds 2 rows, calls or held-out file(s): use a new --out')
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

// ---- The v2 arm: prepare() itself, with a stand-in for the classifier's call (as engine/pipeline.test.ts does) ----

const config = await loadConfig()
/** A model reading: a small change unless the test says otherwise. */
const reading = (r: Partial<ModelReading> = {}): ModelReading => ({
  workflow: 'change', task_type: null, ask: null, second_job: null, size: 'small', risk_high: false, continues_previous: false, ...r,
})
/** Claude Code's reply to the classifier call, with the strict schema's structured_output. */
const v2reply = (r: Partial<ModelReading> = {}) => reply({ subtype: 'success', is_error: false, result: '', structured_output: reading(r), total_cost_usd: 0.0005 })
// Keeps the model input in $DUMP, so a test can see what the call was given.
const DUMPING = ['sh', '-c', 'cat > "$DUMP"; printf %s "$REPLY"', 'fake']
const ctxRow = (id: string, text: string, previous_prompt: string | null = null, last_reply: string | null = null): ContextRow =>
  ({ id, hash: textHash(text), found: true, previous_prompt, last_reply, context_hash: '' })
const RISKY = 'fix the login redirect in src/auth.ts'   // made up; "login" is on the risk keyword list
/** The v2 arm on one prompt, with the stand-in replying `r` (a reading, or a raw reply string). */
const v2 = async (text: string, r: Partial<ModelReading> | string, ctx: ContextRow | null = null, claude = DUMPING, timeout_ms = 4000) => {
  const dump = join(tmp, `dump-${Math.random().toString(36).slice(2)}`)
  const env = { PATH: process.env.PATH, DUMP: dump, REPLY: typeof r === 'string' ? r : v2reply(r) }
  const pred = await v2Arm(config, new Map(ctx ? [['x', ctx]] : []), env)(row('x', text), { claude, timeout_ms })
  return { pred, input: existsSync(dump) ? readFileSync(dump, 'utf8') : null }
}

test('v2, a reading: prepare() gives the call the previous turn; the Pred has the reading, combine()\'s ask and risk, and the floor', async () => {
  const ctx = ctxRow('x', TEXT, 'the made-up previous prompt', 'a made-up reply')
  const { pred, input } = await v2(TEXT, { task_type: 'tests', second_job: { task_type: 'writing', relation: 'after_main' }, continues_previous: true }, ctx)
  expect(pred).toEqual({ sent_as_typed: null, workflow: 'change', task_type: 'tests', ask: null, risk_high: false,
    second_job: { task_type: 'writing', relation: 'after_main' }, continues_previous: true, floor_applied: false })
  expect(input).toContain('<previous_prompt>the made-up previous prompt</previous_prompt>')
  expect(input).toContain('<last_reply_tail>a made-up reply</last_reply_tail>')
  // No context: empty tags. An ask comes from combine() (a value slot fits a change; nothing named, so the target is open).
  const ask = await v2(VAGUE, { ask: { slot: 'value', question: 'Which part should get better?' } })
  expect([ask.pred!.ask, ask.input?.includes('<previous_prompt></previous_prompt>')]).toEqual([{ slot: 'value' }, true])
})

test('v2, the floor applied: Opus still comes out with Haiku asked for only on a risky change, not on every risk_high', async () => {
  expect((await v2(TEXT, { risk_high: true })).pred).toMatchObject({ risk_high: true, floor_applied: true })
  expect((await v2(RISKY, {})).pred).toMatchObject({ risk_high: true, floor_applied: true })   // the keyword list
  // risk_high on a question: no change, so no floor (router R5).
  expect((await v2('why does the cache drop entries', { workflow: 'question', risk_high: true })).pred).toMatchObject({ workflow: 'question', risk_high: true, floor_applied: false })
  expect((await v2(TEXT, {})).pred).toMatchObject({ risk_high: false, floor_applied: false })
  // An Ask has no decision yet: routed as prepare() will once it is answered.
  const ask = await v2(VAGUE, { risk_high: true, ask: { slot: 'value', question: 'Which part should get better?' } })
  expect(ask.pred).toMatchObject({ ask: { slot: 'value' }, risk_high: true, floor_applied: true })
  // Where the request matters: a diagnose job's tier is Opus, so with no floor only `requested: 'haiku'` brings it down,
  // for a turn routed at once and for an Ask routed once answered (prepare() re-run with its classification).
  const BROKEN = 'the export keeps failing'   // made up
  expect((await v2(BROKEN, { workflow: 'diagnose' })).pred).toMatchObject({ workflow: 'diagnose', risk_high: false, floor_applied: false })
  const diag = await v2(BROKEN, { workflow: 'diagnose', ask: { slot: 'symptom', question: 'What error do you see?' } })
  expect(diag.pred).toMatchObject({ workflow: 'diagnose', ask: { slot: 'symptom' }, risk_high: false, floor_applied: false })
})

test('v2, a failed call or a timeout: sent as typed, "unsure", with the keyword floor still applied', async () => {
  const err = reply({ subtype: 'success', is_error: true, result: 'x' })
  expect((await v2(VAGUE, err)).pred).toEqual(asTyped('unsure', { risk_high: false, floor_applied: false }))
  expect((await v2(RISKY, err)).pred).toEqual(asTyped('unsure', { risk_high: true, floor_applied: true }))
  expect((await v2(VAGUE, reply({ subtype: 'success', is_error: false, structured_output: { workflow: 'nonsense' } }))).pred!.sent_as_typed).toBe('unsure')
  expect((await v2(RISKY, '', null, SLOW, 300)).pred).toEqual(asTyped('unsure', { risk_high: true, floor_applied: true }))
})

test('v2, an "unknown" workflow: sent as typed, "unknown", routed as a change', async () => {
  expect((await v2(VAGUE, { workflow: 'unknown', continues_previous: true })).pred)
    .toEqual(asTyped('unknown', { risk_high: false, floor_applied: false, continues_previous: true }))
  expect((await v2(RISKY, { workflow: 'unknown' })).pred).toMatchObject({ sent_as_typed: 'unknown', risk_high: true, floor_applied: true })
})

test('v2, a gate pass: no call, sent as typed with its reason and no floor; the gate reads the previous reply', async () => {
  const cmd = await v2('/compact', {})
  expect([cmd.pred, cmd.input]).toEqual([asTyped('pass_through', { pass_reason: 'command', floor_applied: false }), null])
  const answer = 'no, fix the login page instead'   // made up: a new task, unless Claude just asked a question
  expect((await v2(answer, {})).pred!.sent_as_typed).toBeNull()
  const reply_ = await v2(answer, {}, ctxRow('x', answer, 'the made-up previous prompt', 'Shall I keep the old page?'))
  expect([reply_.pred!.pass_reason, reply_.input]).toEqual(['reply', null])
})

test('v2 through runLive: a failed call counts as a failure for the stop rules; the call cost is logged; no text in the output', async () => {
  const prompts = [row('cmd', '/compact'), row('tst', TEXT, 'tests', 'change'), row('risky', RISKY, 'bug_fix', 'diagnose', false, { risk_high: true })]
  const ok = await runLive('v2', v2Arm(config, new Map(), { PATH: process.env.PATH, REPLY: v2reply({ workflow: 'diagnose', task_type: 'bug_fix' }) }),
    prompts, join(tmp, 'v2ok'), { claude: FAKE, timeout_ms: 4000 })
  expect(ok.rows.map((r) => [r.id, r.outcome, r.pred.sent_as_typed, r.pred.floor_applied, r.cost_usd]))
    .toEqual([['cmd', 'ok', 'pass_through', false, null], ['tst', 'ok', null, false, 0.0005], ['risky', 'ok', null, true, 0.0005]])
  expect(ok.md).toContain('- floor applied (Opus or above on a first turn with Haiku asked for): high-risk recall 1/1 (100%), false positives 0/2')
  for (const f of ['rows.jsonl', 'calls.jsonl', 'summary.md']) expect(readFileSync(join(tmp, 'v2ok', f), 'utf8')).not.toContain('parseDate')
  const six = Array.from({ length: 6 }, (_, i) => row(`e${i}`, VAGUE))
  const bad = await runLive('v2', v2Arm(config, new Map(), { PATH: process.env.PATH, REPLY: reply({ subtype: 'success', is_error: true, result: 'x', total_cost_usd: 0.001 }) }),
    six, join(tmp, 'v2bad'), { claude: FAKE, timeout_ms: 4000 })
  expect([bad.rows.map((r) => r.outcome), bad.stopped]).toEqual([Array(5).fill('error'), '5 calls in a row failed'])
  expect(bad.rows[0]!.pred).toEqual(asTyped('unsure', { risk_high: false, floor_applied: false }))
  const slow = await runLive('v2', v2Arm(config, new Map(), PATH_ONLY), [row('a', VAGUE)], join(tmp, 'v2slow'), { claude: SLOW, timeout_ms: 300 })
  expect([slow.rows[0]!.outcome, slow.rows[0]!.cost_usd]).toEqual(['timeout', null])
})

test('latency and the timeout rate count only the rows that made a classifier call, with n shown', async () => {
  const prompts = [row('ack', 'yes'), row('cmd', '/compact'), row('slow', VAGUE), row('ok', 'thanks')]
  const r = await runLive('v2', v2Arm(config, new Map(), PATH_ONLY), prompts, join(tmp, 'latency'), { claude: SLOW, timeout_ms: 300 })
  expect(r.rows.map((x) => [x.id, x.outcome, x.pred.sent_as_typed])).toEqual([['ack', 'ok', 'pass_through'], ['cmd', 'ok', 'pass_through'],
    ['slow', 'timeout', 'unsure'], ['ok', 'ok', 'pass_through']])
  const line = r.md.split('\n').find((l) => l.startsWith('- latency'))!
  expect(line).toMatch(/^- latency over the 1 rows that made a classifier call \(ms\): median (\d+), 90th \1, 95th \1; timeout rate 1\/1 \(100%\)$/)
  expect(Number(line.match(/median (\d+)/)![1])).toBeGreaterThanOrEqual(300)   // not the gate passes' ~0 ms
})

test('the floor metric: scored only when every prediction has it; the four-arm summary marks the free arms not comparable', () => {
  const prompts = [row('a', TEXT, 'tests', 'change', false, { risk_high: true }), row('b', VAGUE, 'feature', 'change'), row('c', 'x', 'feature', 'change')]
  const labels = prompts.map(labelOf)
  const preds = new Map<string, Pred>([['a', P('tests', { floor_applied: true })], ['b', P('feature', { risk_high: true, floor_applied: true })],
    ['c', asTyped('pass_through', { pass_reason: 'ack', floor_applied: false })]])
  const s = score('v2', labels, preds)
  expect([s.risk, s.floor]).toEqual([{ tp: 0, fn: 1, fp: 1, negatives: 2 }, { tp: 1, fn: 0, fp: 1, negatives: 2 }])
  expect(scoreMarkdown(s)).toContain('- risk: high-risk recall 0/1 (0%), false positives 1/2\n' +
    '- floor applied (Opus or above on a first turn with Haiku asked for): high-risk recall 1/1 (100%), false positives 1/2\n')
  const partial = score('mixed', labels, new Map([...preds, ['c', asTyped('pass_through', { pass_reason: 'ack' })]]))
  expect([partial.floor, scoreMarkdown(partial).includes('floor applied')]).toEqual([undefined, false])
  const frozen = frozenOf(prompts, (p) => P(p.task_type))
  const free = freeArms(prompts, frozen, frozen)
  expect(free.md).not.toContain('floor applied')   // the free arms' summary is unchanged
  const four = freeArms(prompts, frozen, frozen, { md: '## v2 (live, run 1)\n', context: 'Context line.' })
  expect(four.md.startsWith('# Classifier eval: four arms on the dev set (3 prompts)')).toBe(true)
  expect(four.md).toContain('Context line.\n\n## pass-through')
  expect(four.md).toContain('- floor applied (Opus or above on a first turn with Haiku asked for): not comparable (not routed: every prompt keeps the session\'s model)')
  expect(four.md.match(/not comparable \(the frozen predictions lack the output kind and the domain/g)).toHaveLength(2)
  expect(four.md.endsWith('## v2 (live, run 1)\n')).toBe(true)
})

/** A made-up session transcript under a made-up ~/.claude/projects. */
function transcript(root: string, session: string, lines: object[]) {
  mkdirSync(join(root, 'proj'), { recursive: true })
  writeFileSync(join(root, 'proj', `${session}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n')
}
const user = (text: string, o: object = {}) => ({ type: 'user', message: { content: text }, ...o })
const said = (text: string, o: object = {}) => ({ type: 'assistant', message: { content: [{ type: 'text', text }] }, ...o })
const FAKE_KEY = 'sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE'   // the shape of a key; not a real one
const LONG_PREV = `first made-up prompt ${FAKE_KEY} ${'p'.repeat(400)}`
const LONG_REPLY = `${'r'.repeat(700)} key ${FAKE_KEY} then a made-up question?`

test('buildContext: the typed prompt before, and the end of the last reply, scrubbed and cut; empty when not found', () => {
  const root = join(tmp, 'projects')
  // The sidechain reply is the nearest one, so only its skip keeps the main reply.
  transcript(root, 's1', [user('opening made-up prompt'), said('first reply'), user(LONG_PREV), said('middle reply'),
    user([{ type: 'tool_result', content: 'tool output' }] as unknown as string), user('meta note', { isMeta: true }),
    said(LONG_REPLY), said('a side reply', { isSidechain: true }), user(TEXT)])
  const prompts = [row('second', TEXT), row('first', 'opening made-up prompt'), row('gone', VAGUE), { ...row('nosession', VAGUE), source_session: 's9' }]
  prompts[0]!.source_session = prompts[1]!.source_session = prompts[2]!.source_session = 's1'
  const rows = buildContext(prompts, root)
  expect(rows.map((r) => [r.id, r.found, r.previous_prompt?.length ?? null, r.last_reply?.length ?? null]))
    .toEqual([['second', true, 300, 600], ['first', true, null, null], ['gone', false, null, null], ['nosession', false, null, null]])
  expect(rows[0]!.previous_prompt).toBe(LONG_PREV.replace(FAKE_KEY, '[REDACTED]').slice(0, 300))   // the typed prompt is scrubbed too
  expect(rows[0]!.last_reply!.endsWith('key [REDACTED] then a made-up question?')).toBe(true)
  expect(JSON.stringify(rows)).not.toContain(FAKE_KEY)
  expect(contextLine(rows)).toMatch(/: 2 of 4 found, 1 of them first in their session; 2 with no context \(session or prompt not found\)\.$/)
  expect(checkContext(prompts, rows).get('second')!.last_reply).toBe(rows[0]!.last_reply)
  expect(() => checkContext([{ ...prompts[0]!, text: 'edited' }, ...prompts.slice(1)], rows)).toThrow('the context file: 1 prompt text(s) changed since the build')
  expect(() => checkContext(prompts, [{ ...rows[0]!, last_reply: 'edited' }, ...rows.slice(1)])).toThrow('the context file: 1 row(s) changed since the build')
  expect(() => checkContext(prompts, rows.slice(1))).toThrow('the context file: 1 prompt id(s) missing, 0 unknown')
})

test('buildContext: a summary or a brief between two typed prompts is never the previous prompt', () => {
  const root = join(tmp, 'projects-between')
  const between = { summary: 'This session is being continued from a previous conversation that ran out of context. made-up summary',
    brief: 'Background (from the session that started this one): a made-up brief' }
  for (const [s, text] of Object.entries(between)) transcript(root, s, [user('the real made-up previous prompt'), said('a made-up reply'), user(text), user(VAGUE)])
  const prompts = Object.keys(between).map((s) => ({ ...row(s, VAGUE), source_session: s }))
  expect(buildContext(prompts, root).map((r) => [r.id, r.previous_prompt, r.last_reply]))
    .toEqual([['summary', 'the real made-up previous prompt', 'a made-up reply'], ['brief', 'the real made-up previous prompt', 'a made-up reply']])
})

test('the CLI: --build-context once from ~/.claude/projects, then --v2 writes the four-arm summary; refusals exit 2 before any call', () => {
  const dir = join(tmp, 'cli-v2')
  const home = join(dir, 'home')
  transcript(join(home, '.claude', 'projects'), 's', [user('a made-up previous prompt'), said('a made-up reply'), user(TEXT)])
  const prompts = [row('a', TEXT, 'tests', 'change'), row('b', '/compact', 'feature', 'change')]
  const P_ = join(dir, 'prompts.jsonl'), V = join(dir, 'v1.jsonl'), C = join(inRuns, 'ctx.jsonl'), fake = join(dir, 'fake.sh')
  writeJsonl(P_, prompts)
  writeJsonl(V, frozenOf(prompts, (p) => P(p.task_type)))
  writeFileSync(fake, '#!/bin/sh\ncat >/dev/null; printf %s "$REPLY"\n')
  chmodSync(fake, 0o755)
  const run = (ctx: string, ...a: string[]) => Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--prompts', P_,
    '--frozen', V, '--frozen-rules', V, '--context', ctx, ...(a.includes('--claude') ? [] : ['--claude', fake]), ...a],
    { env: { PATH: process.env.PATH, HOME: home, REPLY: v2reply({ task_type: 'tests' }) } })
  const cli = (...a: string[]) => {
    const r = run(C, ...a)
    return [r.exitCode, r.stderr.toString().trim().replaceAll(relative(ROOT, dir), '<dir>')]
  }
  // A context path git does not ignore is refused by both commands, and nothing is written: outside the repo, or tracked ground.
  for (const ctx of [join(dir, 'ctx.jsonl'), notIgnored]) for (const cmd of ['--build-context', '--v2']) {
    const r = run(ctx, cmd, '--out', join(dir, 'o-refused'))
    expect([r.exitCode, r.stderr.toString().trim(), existsSync(ctx)]).toEqual([2, `${relative(ROOT, ctx)} is not git-ignored: keep the context under evals/runs/`, false])
  }
  expect(cli('--v2', '--out', join(dir, 'o0'))).toEqual([2, `no evals/runs/.test-${process.pid}/ctx.jsonl: build it first with --build-context`])
  const built = run(C, '--build-context')
  expect([built.exitCode, built.stdout.toString().trim().split('\n').at(-1)]).toEqual([0, `-> evals/runs/.test-${process.pid}/ctx.jsonl`])
  expect(readJsonl<ContextRow>(C).map((r) => [r.id, r.found, r.previous_prompt])).toEqual([['a', true, 'a made-up previous prompt'], ['b', false, null]])
  expect(cli('--build-context')).toEqual([2, `evals/runs/.test-${process.pid}/ctx.jsonl exists: runs must share one context; remove it only to start over`])
  expect(cli('--v2', '--runs', '0', '--out', join(dir, 'o1'))).toEqual([2, '--runs takes a whole number from 1'])
  const ok = run(C, '--v2', '--runs', '2', '--out', join(dir, 'o2'))
  expect([ok.exitCode, ok.stdout.toString().trim().split('\n').at(-1)]).toEqual([0, `-> ${relative(ROOT, join(dir, 'o2', 'combined.md'))}`])
  // A refusal thrown from inside (a reused --out) names the folder relative to the repo too.
  expect(run(C, '--v2', '--out', join(inRuns, 'v2')).exitCode).toBe(0)
  expect(cli('--v2', '--out', join(inRuns, 'v2'))).toEqual([2, `evals/runs/.test-${process.pid}/v2 already holds 2 rows, calls or held-out file(s): use a new --out`])
  const md = readFileSync(join(dir, 'o2', 'combined.md'), 'utf8')
  for (const line of ['# Classifier eval: four arms on the dev set (2 prompts)', ': 1 of 2 found, 0 of them first in their session; 1 with no context',
    '## v1 (frozen)', `## v2 (live, run 1)\n- ${V2_NOTE}\n- workflow right 1/2 (50%); sent as typed 1`, '- gate passes: command 1',
    '- floor applied (Opus or above on a first turn with Haiku asked for): high-risk recall 0/0 (-), false positives 0/2',
    '- flip rate over 2 runs: workflow 0/2 (0%)']) expect(md).toContain(line)
  expect(md).toContain(`- classifier call limit: ${HAIKU_TIMEOUT_MS} ms`)   // the default
  // --timeout-ms (step 5b) reaches prepare()'s call: a 1.5 s stand-in times out at 1,000 ms and answers at 3,000 ms.
  for (const bad of ['999', '30001', '1500.5', 'x']) expect(cli('--v2', '--timeout-ms', bad, '--out', join(dir, 'o-bad'))).toEqual([2, '--timeout-ms takes a whole number from 1000 to 30000'])
  const slow = join(dir, 'slow.sh')
  writeFileSync(slow, '#!/bin/sh\ncat >/dev/null; sleep 1.5; printf %s "$REPLY"\n')
  chmodSync(slow, 0o755)
  for (const [limit, outcome] of [['1000', 'timeout'], ['3000', 'ok']] as const) {
    expect(run(C, '--v2', '--claude', slow, '--timeout-ms', limit, '--out', join(dir, `o-${limit}`)).exitCode).toBe(0)
    expect(readJsonl<{ id: string; outcome: string }>(join(dir, `o-${limit}`, 'rows.jsonl')).find((r) => r.id === 'a')!.outcome).toBe(outcome)
    expect(readFileSync(join(dir, `o-${limit}`, 'summary.md'), 'utf8')).toContain(`- classifier call limit: ${limit} ms`)
  }
  for (const f of ['combined.md', 'summary.md', 'rows.jsonl', 'rows-r2.jsonl', 'calls.jsonl']) {
    const t = readFileSync(join(dir, 'o2', f), 'utf8')
    expect([f, t.includes('parseDate'), t.includes('made-up previous')]).toEqual([f, false, false])
  }
})

// ---- The held-out set (step 6), on made-up rows ----

/** A made-up held-out row: a task (type t) or, with t null, a control message; confirmed unless the test says not. */
const hrow = (id: string, set: HeldoutRow['set'], text: string, t: TaskType | null, v2: Partial<HeldoutRow['v2']> = {}, o: Partial<HeldoutRow> = {}): HeldoutRow => ({
  id, text, source_session: 's', repo: 'r', set, found_by: 'made_up', blind: false, confirmed: true, task_type: t,
  v2: t ? { workflow: WORKFLOW_OF[t], ask: null, risk_high: false, second_job: null, continues_previous: false, control: false, ...v2 }
    : { workflow: null, ask: null, risk_high: false, second_job: null, continues_previous: true, control: true, ...v2 },
  ...o,
})
const HELD = [
  hrow('r1', 'random', TEXT, 'tests'), hrow('r2', 'random', 'yes', null),
  hrow('a1', 'ask', VAGUE, 'feature', { ask: { slot: 'value', question: 'a made-up question?' } }),
  hrow('h1', 'high_risk', RISKY, 'bug_fix', { risk_high: true }, { seeded_rank: 0 }),
  hrow('c1', 'control', 'continue', null), hrow('c2', 'control', 'ok', null), hrow('c3', 'control', 'run the made-up tests', 'tests'),
]

test('loadHeldout: classifier-only rows (no check, no commit); a row to confirm may be empty, a confirmed row must be labelled', () => {
  const f = join(tmp, 'held.jsonl')
  const blind = hrow('b1', 'random', VAGUE, null, { control: null, risk_high: null, continues_previous: null }, { blind: true, confirmed: false, task_type: null })
  writeJsonl(f, [...HELD, blind])
  expect(loadHeldout(f).map((r) => r.id)).toEqual(['r1', 'r2', 'a1', 'h1', 'c1', 'c2', 'c3', 'b1'])
  expect(() => checkConfirmed(loadHeldout(f))).toThrow('1 of 8 held-out rows are not confirmed: the developer confirms every row before a held-out run')
  const refused = (r: object) => { writeJsonl(f, [...HELD, r]); return () => loadHeldout(f) }
  expect(refused({ ...blind, set: 'dev' })).toThrow('held-out row b1: unknown set dev')
  expect(refused({ ...HELD[0], text: '' })).toThrow('held-out row r1: missing text')
  expect(refused({ ...blind, id: 'r1' })).toThrow('duplicate held-out id r1')
  expect(refused({ ...blind, occurrence: -1 })).toThrow('held-out row b1: occurrence must be a whole number')
  expect(refused({ ...blind, confirmed: true })).toThrow('held-out row b1: control must be true or false')
  expect(refused({ ...blind, confirmed: true, v2: { ...blind.v2, control: false } })).toThrow('held-out row b1: unknown task_type null')
  expect(refused(hrow('b2', 'random', VAGUE, 'feature', { workflow: null }))).toThrow('held-out row b2: unknown workflow null')
  expect(refused(hrow('b3', 'random', VAGUE, 'feature', { risk_high: null }))).toThrow('held-out row b3: risk_high must be true or false')
  expect(refused(hrow('b4', 'random', VAGUE, 'feature', { second_job: { task_type: 'feature' } as never }))).toThrow('second_job must be null or a task_type and a relation')
  expect(refused(hrow('b5', 'random', VAGUE, 'feature', { continues_previous: 'yes' as never }))).toThrow('held-out row b5: continues_previous must be true, false or null')
  expect(refused(hrow('b6', 'random', VAGUE, 'feature', { ask: { question: 'a made-up question?' } as never }))).toThrow('held-out row b6: ask must be null or have a slot')
  expect(refused(hrow('h9', 'high_risk', RISKY, 'bug_fix'))).toThrow('held-out row h9: a high_risk row needs its seeded_rank')
  // A blind row stays empty until it is confirmed: a proposal in it would show in the skims.
  expect(refused({ ...blind, task_type: 'feature' })).toThrow('held-out row b1: a blind row has a value before it is confirmed')
  expect(refused({ ...blind, v2: { ...blind.v2, risk_high: false } })).toThrow('held-out row b1: a blind row has a value before it is confirmed')
})

test('held-out scoring: control precision and recall over every row, then one line per set, then every task row', () => {
  // c1 passed as an ack (right), c2 classified (a missed control), c3 a short task passed as a reply (a false control),
  // r1 passed as a paste (sent as typed, but not a control decision), h1 and a1 classified right.
  const preds = new Map<string, Pred>([
    ['r1', asTyped('pass_through', { pass_reason: 'paste' })], ['r2', asTyped('pass_through', { pass_reason: 'ack' })],
    ['a1', P('feature', { ask: { slot: 'value' } })], ['h1', P('bug_fix', { risk_high: true })],
    ['c1', asTyped('pass_through', { pass_reason: 'ack' })], ['c2', P('quick_edit')], ['c3', asTyped('pass_through', { pass_reason: 'reply' })],
  ])
  expect(controlCounts(HELD, preds)).toEqual({ tp: 2, fp: 1, fn: 1 })
  const md = heldoutMarkdown('arm', HELD, preds)
  for (const line of ['- control, over every row reached: control precision 2/3 (67%), recall 2/3 (67%)',
    '- random (2 rows, 1 tasks): workflow right 0/1 (0%); ask precision 0/0 (-), recall 0/0 (-); high-risk recall 0/0 (-), false positives 0/1; control precision 1/1 (100%), recall 1/1 (100%)',
    '- ask (1 rows, 1 tasks): workflow right 1/1 (100%); ask precision 1/1 (100%), recall 1/1 (100%)',
    '- high_risk (1 rows, 1 tasks): workflow right 1/1 (100%); ask precision 0/0 (-), recall 0/0 (-); high-risk recall 1/1 (100%), false positives 0/0',
    '- control (3 rows, 1 tasks): workflow right 0/1 (0%)', 'control precision 1/2 (50%), recall 1/2 (50%)',
    '## arm: every task row\n- workflow right 2/4 (50%); sent as typed 2 (counted wrong)']) expect(md).toContain(line)
  // Pass-through sends every row as typed: every control is caught, and every task is a false control.
  const pass = heldoutMarkdown('pass-through', HELD, new Map(HELD.map((r) => [r.id, passThroughArm(r)])))
  expect(pass).toContain('- control, over every row reached: control precision 3/7 (43%), recall 3/3 (100%)')
  // A failed call sent as typed is fail-open, not a control decision; a secret is not one either.
  expect(controlCounts([HELD[1]!], new Map([['r2', asTyped('unsure')]]))).toEqual({ tp: 0, fp: 0, fn: 1 })
  expect(controlCounts([HELD[0]!], new Map([['r1', asTyped('pass_through', { pass_reason: 'secret' })]]))).toEqual({ tp: 0, fp: 0, fn: 0 })
  for (const reason of ['secret', 'paste', 'too-long', 'image', 'ack'] as const) {
    expect([reason, predictsControl(asTyped('pass_through', { pass_reason: reason }))]).toEqual([reason, reason === 'ack'])
  }
})

test('held-out scoring: high-risk again with at most 3 rows per session, the first 3 in seeded order', () => {
  const h = (id: string, session: string, rank: number) => hrow(id, 'high_risk', RISKY, 'bug_fix', { risk_high: true }, { source_session: session, seeded_rank: rank })
  // Session s holds 4 rows; h4 is listed first but is 4th in seeded order, so the capped line leaves it out.
  const rows = [h('h4', 's', 9), h('h1', 's', 0), h('h2', 's', 2), h('h3', 's', 5), h('h5', 't', 7)]
  const md = heldoutMarkdown('arm', rows, new Map(rows.map((r) => [r.id, P('bug_fix', { risk_high: r.id !== 'h4' })])))
  expect(md).toContain('- high_risk (5 rows, 5 tasks): workflow right 5/5 (100%); ask precision 0/0 (-), recall 0/0 (-); high-risk recall 4/5 (80%)')
  expect(md).toContain('- high_risk, at most 3 rows per session (4 rows, 4 tasks): workflow right 4/4 (100%); ask precision 0/0 (-), recall 0/0 (-); high-risk recall 4/4 (100%)')
})

test('buildContext: `occurrence` picks which of a session\'s repeated messages the row is', () => {
  const root = join(tmp, 'occ')
  transcript(root, 'o', [user('first made-up task'), said('made-up reply one?'), user('yes'), said('made-up reply two'),
    user('second made-up task'), said('made-up reply three?'), user('yes')])
  const rows = [0, 1, 2].map((occurrence) => ({ id: `y${occurrence}`, text: 'yes', source_session: 'o', occurrence }))
  expect(buildContext(rows, root).map((r) => [r.found, r.previous_prompt, r.last_reply])).toEqual([
    [true, 'first made-up task', 'made-up reply one?'], [true, 'second made-up task', 'made-up reply three?'], [false, null, null]])
})

test('the CLI: --heldout refuses until every row is confirmed, logs each run and counts them, and scores per set; with --v2 too', () => {
  const dir = join(tmp, 'cli-heldout')
  const home = join(dir, 'home')
  transcript(join(home, '.claude', 'projects'), 's', [user('a made-up previous prompt'), said('a made-up reply'), user(TEXT), said('done'), user('yes')])
  const F = join(dir, 'held.jsonl'), C = join(inRuns, 'held-ctx.jsonl'), L = join(inRuns, 'held-runs.jsonl'), fake = join(dir, 'fake.sh')
  mkdirSync(inRuns, { recursive: true })
  writeJsonl(F, [hrow('r1', 'random', TEXT, 'tests'), hrow('c1', 'control', 'yes', null, {}, { confirmed: false })])
  writeFileSync(fake, '#!/bin/sh\ncat >/dev/null; printf %s "$REPLY"\n')
  chmodSync(fake, 0o755)
  let replyNow = v2reply({ task_type: 'tests' })
  const run = (...a: string[]) => {
    // The test's own flags first: the CLI reads the first of a repeated flag.
    const r = Bun.spawnSync([process.execPath, '--no-env-file', join(import.meta.dir, 'classifier-eval.ts'), '--heldout', ...a, '--prompts', F,
      '--context', C, '--log', L, '--claude', fake], { env: { PATH: process.env.PATH, HOME: home, REPLY: replyNow } })
    return [r.exitCode, r.stderr.toString().trim(), r.stdout.toString()] as const
  }
  expect(run('--out', join(dir, 'o0')).slice(0, 2)).toEqual([2, '1 of 2 held-out rows are not confirmed: the developer confirms every row before a held-out run'])
  expect(existsSync(L)).toBe(false)   // a refused run is not logged
  writeJsonl(F, [hrow('r1', 'random', TEXT, 'tests'), hrow('c1', 'control', 'yes', null)])
  expect(run('--log', notIgnored, '--out', join(dir, 'o0')).slice(0, 2)).toEqual([2, `${relative(ROOT, notIgnored)} is not git-ignored: keep the run log under evals/runs/`])
  expect(run('--build-context').slice(0, 2)).toEqual([2, 'the held-out context is built once, with the set (step 6); --build-context is for the dev set'])
  const [code, , stdout] = run('--out', join(dir, 'o1'))
  expect(code).toBe(0)
  expect(stdout).toContain('Held-out run 1 of this file (1 in the run log). The held-out set is run once per release.')
  const md = readFileSync(join(dir, 'o1', 'heldout.md'), 'utf8')
  for (const line of ['# Classifier eval: the held-out set (2 rows: random 1, ask 0, high_risk 0, control 1; 1 control messages)',
    'rules-only and v1 (frozen): not scored here', '## pass-through: control, then per set', '- control, over every row reached: control precision 1/2 (50%), recall 1/1 (100%)',
    '- random (1 rows, 1 tasks): workflow right 0/1 (0%)', '- control (1 rows, 0 tasks)']) expect(md).toContain(line)
  // --v2 needs the context file; then every run is logged with its arms, and the count goes up.
  expect(run('--v2', '--out', join(dir, 'o2')).slice(0, 2)).toEqual([2, `no evals/runs/.test-${process.pid}/held-ctx.jsonl: build it first with --build-context`])
  writeJsonl(C, buildContext(loadHeldout(F), join(home, '.claude', 'projects')))
  const v2run = run('--v2', '--out', join(dir, 'o3'))
  expect([v2run[0], v2run[2].includes('Held-out run 2 of this file (2 in the run log)')]).toEqual([0, true])
  const v2md = readFileSync(join(dir, 'o3', 'heldout.md'), 'utf8')
  for (const line of ['## v2 (live, run 1): control, then per set', '- control, over every row reached: control precision 1/1 (100%), recall 1/1 (100%)',
    `## v2 (live, run 1)\n- ${V2_NOTE}\n- workflow right 1/1 (100%)`, ': 2 of 2 found']) expect(v2md).toContain(line)
  expect(readJsonl<{ arms: string[] }>(L).map((l) => l.arms)).toEqual([['pass-through'], ['pass-through', 'v2']])
  // A used --out is refused before the run is logged: a pass-through report (o1) or a v2 run's rows (o3).
  expect(run('--out', join(dir, 'o1')).slice(0, 2)).toEqual([2, `${join(dir, 'o1')} already holds 1 rows, calls or held-out file(s): use a new --out`])
  expect(run('--v2', '--out', join(dir, 'o3'))[0]).toBe(2)
  // A context edited since the build is refused before any call.
  const ctx = readJsonl<ContextRow>(C)
  writeJsonl(C, ctx.map((r, i) => (i ? r : { ...r, previous_prompt: 'an edited made-up prompt' })))
  expect(run('--v2', '--out', join(dir, 'o4')).slice(0, 2)).toEqual([2, 'the context file: 1 row(s) changed since the build'])
  writeJsonl(C, ctx)
  expect(readJsonl(L).length).toBe(2)
  // The stop rule fires in run 1 (the first call costs over the limit): v2 is scored over the 1 row it reached.
  replyNow = reply({ subtype: 'success', is_error: false, result: '', structured_output: reading({ task_type: 'tests' }), total_cost_usd: 2 })
  expect(run('--v2', '--out', join(dir, 'o5'))[0]).toBe(0)
  const stopped = readFileSync(join(dir, 'o5', 'heldout.md'), 'utf8')
  for (const line of ['## v2 (live, run 1): control, then per set', '- control, over every row reached: control precision 0/0 (-), recall 0/0 (-)', '- control (0 rows, 0 tasks)',
    'Stopped after 1 run(s), 1 of 2 rows in the last: the recorded cost passed $1.']) expect(stopped).toContain(line)
  expect(readJsonl(L).length).toBe(3)
  for (const f of [join(dir, 'o1', 'heldout.md'), join(dir, 'o3', 'heldout.md'), join(dir, 'o3', 'rows.jsonl'), L]) {
    const t = readFileSync(f, 'utf8')
    expect([f, t.includes('parseDate'), t.includes('made-up previous')]).toEqual([f, false, false])
  }
})

test('progress (ADR-0011, ADR-0012): a dev or held-out label loads and scores as question; the frozen arms miss it without a crash', () => {
  // A dev label (made up) loads, reads as question, and a prediction of progress is right on type and workflow.
  const f = join(tmp, 'progress.jsonl')
  writeJsonl(f, [row('pr', 'where do we stand on the made-up sprint', 'progress', 'question')])
  const [dev] = loadPrompts(f)
  const label = labelOf(dev!)
  expect([label.task_type, label.workflow, WORKFLOW_OF.progress]).toEqual(['progress', 'question', 'question'])
  const right = score('v2', [label], new Map([['pr', P('progress')]]))
  expect([right.workflow.right, right.types.find((t) => t.type === 'progress')]).toEqual([1, { type: 'progress', right: 1, n: 1, predicted: 1 }])
  // The frozen arms never predict it: v1's codebase_question keeps the workflow but misses the type; rules-only sends it on.
  const prompts = [dev!, row('tst', TEXT, 'tests', 'change')]
  const v1 = frozenOf(prompts, (p) => (p.id === 'pr' ? P('codebase_question') : P(p.task_type)))
  const rules = frozenOf(prompts, (p) => (p.id === 'pr' ? asTyped('needs_model', { risk_high: false }) : P(p.task_type)))
  const { scores } = freeArms(prompts, v1, rules)
  for (const arm of ['rules-only', 'v1 (frozen)']) {
    expect(scores.find((s) => s.arm === arm)!.types.find((t) => t.type === 'progress')).toEqual({ type: 'progress', right: 0, n: 1, predicted: 0 })
  }
  expect(scores.find((s) => s.arm === 'v1 (frozen)')!.workflow.right).toBe(2)
  // A held-out row labelled progress passes loadHeldout and scores as question.
  const h = join(tmp, 'progress-held.jsonl')
  writeJsonl(h, [hrow('hp', 'random', 'what is left in the made-up sprint', 'progress')])
  const held = loadHeldout(h)
  expect(heldoutLabels(held).map((l) => [l.task_type, l.workflow])).toEqual([['progress', 'question']])
  expect(heldoutMarkdown('v2', held, new Map([['hp', P('progress')]]))).toContain('- random (1 rows, 1 tasks): workflow right 1/1 (100%)')
})
