// evals/compare.ts on tiny made-up arms: known Δ and range, exclusions, Part A, the outcome rules, the noise bound.
// Reads only the folders it writes under a temp dir; never starts claude.
import { afterAll, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ACROSS, compareArms, main, noiseBound, outcome, paired, partA, report, t975, type Paired } from './compare.ts'
import type { DecisionRecord, RunRow } from './replay.ts'

const tmp = mkdtempSync(join(tmpdir(), 'wingman-compare-'))
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const TYPES: Record<string, string> = { b1: 'bug_fix', b2: 'bug_fix', f1: 'feature', z1: 'feature', q1: 'codebase_question', x1: 'bug_fix' }
const prompts = join(tmp, 'prompts.jsonl')
writeFileSync(prompts, Object.entries(TYPES).map(([id, task_type]) => JSON.stringify({ id, text: 't', task_type, source_session: 's',
  repo: '/r', commit: 'c', check: 'true' })).join('\n') + '\n')

let n = 0
const row = (id: string, success: boolean | 'limit', wingman = 0, version = '1.0.0') => ({ id, run: 1, task_type: 'feature', status: success === 'limit' ? 'limit' : 'ok',
  success: success === true, check_flaky: false, total_cost_usd: success === 'limit' ? 0 : 1, wingman_cost_usd: wingman,
  claude_code_version: version, num_turns: success === 'limit' ? null : 3, subtype: success === 'limit' ? null : 'success',
  replied_gate: false, replied_main: false, asked_again: false, asked: false, off_model: false, budget_usd: 5, startup_ms: null, wall_ms: 0,
  cache_read_tokens: 0, cache_write_tokens: 0 }) as unknown as RunRow
const rec = (id: string, o: Partial<DecisionRecord> = {}): DecisionRecord => ({ id, run: 1, added: [], side: false, rules_ms: 2,
  classifier_call: { outcome: 'ok', ms: 900, cost_usd: 0.001, model_id: 'claude-haiku-5-5', version: 'v' }, sent_chars: 100,
  chars_added: 0, enhancer_latency_ms: 900, reason: 'as typed', pass_through: false, asked_question: false, prompt_text: null,
  rewritten_text: null, ...o })
/** One pass folder: meta.json, runs.jsonl and, for rewritten, decisions.jsonl. */
function pass(name: string, arm: 'plain' | 'rewritten' | null, success: Record<string, boolean | 'limit'>, meta: object = {}) {
  const d = join(tmp, name)
  mkdirSync(d, { recursive: true })
  const m = { ...(arm ? { arm } : {}), model: 'm', effort: 'e', claude_version: '1.0.0 (Claude Code)',
    args: ['-p'], jobs: 1, prompts_hash: 'p', cases_hash: 'c', harness_hash: arm === 'rewritten' ? 'h2' : 'h1', config_hash: 'k',
    stamp: `s${++n}`, started: `t${n}`, ...meta }
  writeFileSync(join(d, 'meta.json'), JSON.stringify(m))
  const ids = Object.keys(success)
  writeFileSync(join(d, 'runs.jsonl'), ids.map((id) => JSON.stringify(row(id, success[id]!, arm === 'rewritten' ? 0.001 : 0,
    m.claude_version.split(' ')[0]))).join('\n') + '\n')
  if (arm === 'rewritten') writeFileSync(join(d, 'decisions.jsonl'), ids.map((id) => JSON.stringify(rec(id))).join('\n') + '\n')
  return d
}
// plain: b1 0/2, b2 1/2, f1 1/2, q1 2/2, z1 0/2, x1 1 valid run (the other hit the limit)
const P1 = pass('p1', 'plain', { b1: false, b2: true, f1: false, q1: true, z1: false, x1: true })
const P2 = pass('p2', 'plain', { b1: false, b2: false, f1: true, q1: true, z1: false, x1: 'limit' })
// rewritten: b1 2/2, b2 2/2, f1 1/2, q1 2/2, z1 0/2, x1 2/2
const R1 = pass('r1', 'rewritten', { b1: true, b2: true, f1: true, q1: true, z1: false, x1: true })
const R2 = pass('r2', 'rewritten', { b1: true, b2: true, f1: false, q1: true, z1: false, x1: true })

test('t975: fair.py\'s table to df 30, the real quantile above it', () => {
  expect([t975(1), t975(20), t975(30)]).toEqual([12.706, 2.086, 2.042])
  expect(t975(31)).toBeCloseTo(2.0395, 3)
  expect(t975(64)).toBeCloseTo(1.9977, 3)
  expect(t975(1000)).toBeCloseTo(1.9623, 3)
})

test('paired: mean, paired-t range and wins/ties/losses, as fair.py paired()', () => {
  const p = paired([1, 0.5, 0])
  expect(p.mean).toBeCloseTo(0.5, 12)
  expect(p.hi - p.mean).toBeCloseTo(4.303 * 0.5 / Math.sqrt(3), 12)
  expect([p.n, p.wins, p.ties, p.losses]).toEqual([3, 2, 1, 0])
  expect(paired([0.5]).hi).toBe(Infinity)   // one prompt: no range
})

test('compareArms: known Δ and ranges; the under-2-runs prompt excluded, the always-failing one dropped; types from the prompt file', () => {
  const c = compareArms([P1, P2], [R1, R2], prompts)
  expect(c.excluded).toEqual(['x1 (valid runs: plain 1, rewritten 2)'])
  expect(c.dropped).toEqual(['z1'])
  expect(c.lines.map((l) => [l.id, l.type, l.diff])).toEqual([['b1', 'bug_fix', 1], ['b2', 'bug_fix', 0.5], ['f1', 'feature', 0], ['q1', 'codebase_question', 0]])
  expect(c.groups.bf.n).toBe(3)
  expect(c.groups.bf.mean).toBeCloseTo(0.5, 12)
  expect(c.groups.bf.lo).toBeCloseTo(0.5 - 4.303 * 0.5 / Math.sqrt(3), 12)
  expect(c.groups.all.mean).toBeCloseTo(0.375, 12)
  expect(c.groups.all.hi).toBeCloseTo(0.375 + 3.182 * Math.sqrt(0.6875 / 3) / 2, 12)
  expect([c.groups.bug.n, c.groups.feat.n]).toEqual([2, 1])
  expect(Object.keys(c.byType)).toEqual(['bug_fix', 'codebase_question', 'feature'])
  // cost per completed task over valid runs of b1, b2, f1, z1, x1; rewritten adds Wingman's own call
  expect(c.cost.bf.plain).toEqual({ runs: 9, passed: 3, usd: 3 })
  expect(c.cost.bf.rewritten.passed).toBe(7)
  expect(c.cost.bf.rewritten.usd).toBeCloseTo(10 * 1.001 / 7, 12)
  expect(c.outcome).toBe('NOT PROVEN')   // Δ 0.5 but the range crosses 0
  expect(c.harness).toEqual({ plain: 'h1', rewritten: 'h2' })   // differ across arms: printed, not refused
  const md = report(c)
  expect(md).toContain('harness_hash: plain h1, rewritten h2 (differ')
  expect(md).toContain('| bug_fix + feature | 3 | 0.500 |')
  expect(md).toContain('**Part B outcome: NOT PROVEN**')
})

test('compareArms refuses arms that differ in a field from ACROSS, in row ids, or folders given as the wrong arm', () => {
  const other: Record<string, unknown> = { model: 'm2', effort: 'e2', claude_version: '9.9.9 (Claude Code)', args: ['x'], jobs: 2,
    prompts_hash: 'p2', cases_hash: 'c2' }
  for (const k of ACROSS) {
    const all = { b1: true, b2: true, f1: true, q1: true, z1: false, x1: true }
    const [r, r2] = [pass(`r-${k}`, 'rewritten', all, { [k]: other[k] }), pass(`r2-${k}`, 'rewritten', all, { [k]: other[k] })]
    expect(() => compareArms([P1, P2], [r, r2], prompts)).toThrow(`${k} differs between the arms`)
  }
  expect(() => compareArms([P1, P2], [P1, P2], prompts)).toThrow('is a plain pass, given as rewritten')
  expect(() => compareArms([R1, R2], [R1, R2], prompts)).toThrow('is a rewritten pass, given as plain')
  const sameHarness = pass('r-h1', 'rewritten', { b1: true, b2: true, f1: true, q1: true, z1: false, x1: true }, { harness_hash: 'h1' })
  expect(() => compareArms([P1, sameHarness], [R1, R2], prompts)).toThrow('arm differs')   // within an arm: --summarize's checks
  const h = pass('r-harness', 'rewritten', { b1: true, b2: true, f1: true, q1: true, z1: false, x1: true }, { harness_hash: 'h3' })
  expect(() => compareArms([P1, P2], [R1, h], prompts)).toThrow('harness_hash differs')
  const few = [pass('r-few1', 'rewritten', { b1: true }), pass('r-few2', 'rewritten', { b1: true })]
  expect(() => compareArms([P1, P2], few, prompts)).toThrow('row ids differ between the arms')
  const noDec = pass('r-nodec', 'rewritten', { b1: true, b2: true, f1: true, q1: true, z1: false, x1: true })
  rmSync(join(noDec, 'decisions.jsonl'))
  expect(() => compareArms([P1, P2], [R1, noDec], prompts)).toThrow('decisions.jsonl is missing')
  // a baseline pass from before the arm was recorded counts as plain
  const old = [pass('old1', null, { b1: false, b2: true, f1: false, q1: true, z1: false, x1: true }), pass('old2', null, { b1: false, b2: false, f1: true, q1: true, z1: false, x1: 'limit' })]
  expect(compareArms(old, [R1, R2], prompts).groups.bf.mean).toBeCloseTo(0.5, 12)
})

const P = (mean: number, lo: number, hi: number): Paired => ({ n: 10, mean, lo, hi, wins: 0, ties: 0, losses: 0 })
test('outcome: BEATS needs every condition; CLEARLY WORSE over the 21 or over all; anything else NOT PROVEN', () => {
  const good = { bf: P(0.2, 0.05, 0.35), bug: P(0.1, -0.2, 0.4), feat: P(0, -0.3, 0.3), all: P(0.05, -0.05, 0.15) }
  const cost = { plain: 1, rewritten: 1.1 }
  expect(outcome(good, cost)).toBe('BEATS')
  expect(outcome(good, { plain: 1, rewritten: 1.11 })).toBe('NOT PROVEN')   // costs more than 1.10 x plain
  expect(outcome(good, { plain: null, rewritten: 1 })).toBe('NOT PROVEN')
  expect(outcome({ ...good, bf: P(0.09, 0.01, 0.17) }, cost)).toBe('NOT PROVEN')   // Δ under +0.10
  expect(outcome({ ...good, bf: P(0.2, -0.01, 0.41) }, cost)).toBe('NOT PROVEN')   // range touches 0
  expect(outcome({ ...good, bug: P(-0.01, -0.3, 0.3) }, cost)).toBe('NOT PROVEN')
  expect(outcome({ ...good, feat: P(-0.01, -0.3, 0.3) }, cost)).toBe('NOT PROVEN')
  expect(outcome({ ...good, all: P(-0.01, -0.1, 0.1) }, cost)).toBe('NOT PROVEN')
  expect(outcome({ ...good, bf: P(-0.05, -0.2, -0.01) }, cost)).toBe('CLEARLY WORSE')
  expect(outcome({ ...good, all: P(-0.06, -0.1, -0.02) }, cost)).toBe('CLEARLY WORSE')
  expect(outcome({ ...good, all: P(-0.06, -0.1, 0.01) }, cost)).toBe('NOT PROVEN')   // range crosses 0: not worse, not BEATS
})

test('partA: rules p95 under 50 ms, at most 5% timeouts of classified prompts, brief size only over briefs', () => {
  const ok = Array.from({ length: 20 }, (_, i) => rec(`a${i}`, { rules_ms: i + 1 }))
  const a = partA(ok)
  expect([a.rules_p95_ms, a.classified, a.timeouts, a.briefs, a.pass]).toEqual([19, 20, 0, 0, true])
  expect(partA(ok.map((r, i) => (i === 19 ? { ...r, rules_ms: 50 } : i === 18 ? { ...r, rules_ms: 50 } : r))).met.rules).toBe(false)
  const timeout = (r: DecisionRecord) => ({ ...r, classifier_call: { ...r.classifier_call!, outcome: 'timeout' as const }, reason: 'unsure' as const })
  expect(partA(ok.map((r, i) => (i === 0 ? timeout(r) : r))).met.timeouts).toBe(true)   // 1 of 20: 5%
  const two = partA(ok.map((r, i) => (i < 2 ? timeout(r) : r)))
  expect([two.met.timeouts, two.fallbacks, two.pass]).toEqual([false, 2, false])
  expect(partA(ok.map((r) => ({ ...r, classifier_call: null }))).met.timeouts).toBe(false)   // nothing classified: not shown
  const briefs = (xs: number[]) => partA(ok.map((r, i) => (i < xs.length ? { ...r, reason: 'brief' as const, sent_chars: xs[i]! } : r)))
  expect(briefs([1000, 1100, 3900]).met.briefs).toBe(true)
  expect(briefs([1000, 1300, 1300]).met.briefs).toBe(false)   // median over 1,200
  expect(briefs([1000, 1000, 4001]).met.briefs).toBe(false)   // one over 4,000
  expect(partA(ok.map((r) => ({ ...r, sent_chars: 6000 }))).met.briefs).toBe(true)   // a long prompt sent as typed is no brief
})

test('noiseBound: t(0.975, n-1) x sd(B - A) / sqrt 2 / sqrt n; the lead\'s ±0.173 over 21 rows and ±0.076 over 65', () => {
  const rows = (s: Record<string, boolean>) => Object.entries(s).map(([id, ok]) => row(id, ok))
  const small = noiseBound(rows({ a: true, b: false, c: true, d: true }), rows({ a: false, b: false, c: true, d: false }), ['a', 'b', 'c', 'd'])
  expect([small.n, small.flips]).toEqual([4, 2])
  expect(small.half).toBeCloseTo(3.182 * Math.sqrt(1 / 3) / Math.SQRT2 / 2, 12)
  // Only ids with a valid run in both passes count.
  expect(noiseBound(rows({ a: true }), [row('a', 'limit')], ['a']).n).toBe(0)
  // 21 rows, 4 pass only in B and 2 only in A (the baseline's flips): sd 0.539, ±0.173
  const ids21 = Array.from({ length: 21 }, (_, i) => `r${i}`)
  const n21 = noiseBound(ids21.map((id, i) => row(id, i >= 4 && i < 6)), ids21.map((id, i) => row(id, i < 4)), ids21)
  expect([n21.n, n21.flips, n21.sd.toFixed(3), n21.half.toFixed(3)]).toEqual([21, 6, '0.539', '0.173'])
  // 65 rows, 6 each way: sd 0.433, ±0.076 (t at 64 df, not fair.py's 1.96)
  const ids65 = Array.from({ length: 65 }, (_, i) => `s${i}`)
  const n65 = noiseBound(ids65.map((id, i) => row(id, i >= 6 && i < 12)), ids65.map((id, i) => row(id, i < 6)), ids65)
  expect([n65.n, n65.flips, n65.sd.toFixed(3), n65.half.toFixed(3)]).toEqual([65, 12, '0.433', '0.076'])
})

test('main: writes compare.md and the per-prompt lines to --out, prints ids and numbers; bad folders exit 2', () => {
  const out = join(tmp, 'cmp')
  const said: string[] = []
  const [log, err] = [console.log, console.error]
  console.log = (...m: unknown[]) => { said.push(m.join(' ')) }
  console.error = (...m: unknown[]) => { said.push(m.join(' ')) }
  try {
    expect(main(['--plain', P1, P2, '--rewritten', R1, R2, '--prompts', prompts, '--out', out])).toBe(0)
    expect(main(['--plain', P1, P2, '--rewritten', P1, P2, '--prompts', prompts, '--out', out])).toBe(2)
    expect(main(['--plain', P1, P2, '--prompts', prompts])).toBe(2)
    expect(main(['--noise', P1, P2, '--prompts', prompts])).toBe(0)
  } finally { [console.log, console.error] = [log, err] }
  expect(readFileSync(join(out, 'paired.tsv'), 'utf8').split('\n')[1]).toBe('b1\tbug_fix\t0.000\t1.000\t1.000\t2\t2')
  expect(said[0]).not.toContain('b1\tbug_fix')   // the per-prompt lines are in the file only
  expect(said.join('\n')).toContain('is a plain pass, given as rewritten')
})
