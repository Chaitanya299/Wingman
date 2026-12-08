// Classifier v2 eval (ADR-0010; steps 2 to 4a): any classifier arm scored against the confirmed labels, counts only.
//   bun run evals/classifier-eval.ts [--out <dir>]          the free arms on the dev set: pass-through, rules-only, v1 frozen
// Options: --prompts evals/prompts.jsonl, --out evals/runs/classifier-<stamp>, --frozen FROZEN_V1, --frozen-rules FROZEN_RULES.
// Every arm gives the v2 output shape (Pred) for every prompt, and score() judges them all alike against the labels
// (task_type and the v2 columns). A live arm (runLive) makes each call through a small wrapper (this file with --wrap)
// that copies the call's cost and a coded failure reason, and nothing of the prompt or the reply, to a log. Output is
// git-ignored and holds ids, labels, predictions and text hashes only, never prompt text.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import type { PassReason } from '../engine/gate.ts'
import type { TaskType } from '../engine/types.ts'
import { childEnv, loadPrompts, TASK_TYPES, type EvalPrompt } from './replay.ts'

export const STOP_COST_USD = 1
export const STOP_FAILS = 5
/** v1 and rules-only, each frozen once from today's v1 code (steps 3 and 4a) and read only from here afterwards. */
export const FROZEN_V1 = join(import.meta.dir, 'runs', 'classifier-v1-frozen.jsonl')
export const FROZEN_RULES = join(import.meta.dir, 'runs', 'classifier-rules-frozen.jsonl')

export type Workflow = 'change' | 'diagnose' | 'question' | 'decide_plan' | 'review' | 'write'
export const WORKFLOWS: Workflow[] = ['change', 'diagnose', 'question', 'decide_plan', 'review', 'write']
/** Task type to workflow (handoffs/C2-1-label-columns.md). */
export const WORKFLOW_OF: Record<TaskType, Workflow> = {
  quick_edit: 'change', feature: 'change', ui_change: 'change', api_integration: 'change', refactor: 'change',
  migration: 'change', tests: 'change', data_script: 'change', devops_config: 'change',
  bug_fix: 'diagnose', debug: 'diagnose', performance: 'diagnose', security: 'diagnose',
  codebase_question: 'question', concept_question: 'question',
  design_decision: 'decide_plan', planning: 'decide_plan',
  code_review: 'review',
  writing: 'write', housekeeping: 'write',
}

// ---- The v2 output shape, for the labels and for every arm ----

/** One arm's answer for one prompt. sent_as_typed is set when the arm gave no classification ('needs_model': v1's
 *  rules were unsure, in the frozen rules-only file). */
export interface Pred {
  sent_as_typed: null | 'pass_through' | 'needs_model' | 'no_answer'
  pass_reason?: PassReason
  workflow: Workflow | null
  task_type: TaskType | null
  /** slot null: the arm asks, but has no v2 slot (v1). */
  ask: { slot: string | null } | null
  risk_high: boolean | null
  /** relation null: the arm splits, but gives no v2 relation (v1). */
  second_job: { task_type: TaskType; relation: string | null } | null
  /** null: not measured (v1 sees no previous turn). */
  continues_previous: boolean | null
}
/** No classification. `extra` carries a gate pass's reason, or a risk floor the prompt still gets. */
export const asTyped = (why: Exclude<Pred['sent_as_typed'], null>, extra: Partial<Pred> = {}): Pred => ({
  sent_as_typed: why, workflow: null, task_type: null, ask: null, risk_high: null, second_job: null, continues_previous: null,
  ...extra,
})

export interface Label {
  id: string; task_type: TaskType; workflow: Workflow; ask: { slot: string } | null; risk_high: boolean
  second_job: { task_type: TaskType; relation: string } | null; continues_previous: boolean | null
}
type V2Label = { workflow?: Workflow; ask?: { slot: string } | null; risk_high?: boolean; continues_previous?: boolean
  second_job?: { task_type: TaskType; relation: string } | null }
export function labelOf(p: EvalPrompt): Label {
  const v = (p as EvalPrompt & { v2?: V2Label }).v2 ?? {}
  return { id: p.id, task_type: p.task_type, workflow: v.workflow ?? WORKFLOW_OF[p.task_type], ask: v.ask ? { slot: v.ask.slot } : null,
    risk_high: v.risk_high ?? false, second_job: v.second_job ?? null, continues_previous: v.continues_previous ?? null }
}

// ---- The arms ----

/** The floor any classifier must beat: every prompt as typed. */
export const passThroughArm = (_p: EvalPrompt): Pred => asTyped('pass_through')

// v1 and rules-only are read only from their frozen files. The code that made them (v1's rule scoring and its Haiku type
// call, the v2-shape mapping with v1's risk rule, the freeze options and the live v1 arm) was removed before step 4
// deleted v1 from engine/. Both files can be remade from the git tag classifier-v1: there, `--freeze-v1` remakes the v1
// file, and the rules-only file is `{ id, hash: textHash(text), pred: rulesArm(prompt) }` per prompt with the tag's exports.

/** A prompt's text, hashed: ties a frozen prediction to the text it was made from. */
export const textHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
export interface Frozen { id: string; hash: string; pred: Pred }
const sameIds = (a: string[], b: string[], what: string) => {
  const [x, y] = [new Set(a), new Set(b)]
  const missing = [...x].filter((i) => !y.has(i)).length, extra = [...y].filter((i) => !x.has(i)).length
  if (missing || extra) throw new Error(`${what}: ${missing} prompt id(s) missing, ${extra} unknown`)
}
export function readFrozen(path: string): Frozen[] {
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Frozen)
}
/** The frozen predictions, refused unless they cover exactly these prompts with the same texts. */
export function checkFrozen(prompts: EvalPrompt[], frozen: Frozen[], what: string): Map<string, Pred> {
  sameIds(prompts.map((p) => p.id), frozen.map((f) => f.id), what)
  const by = new Map(frozen.map((f) => [f.id, f]))
  const changed = prompts.filter((p) => by.get(p.id)!.hash !== textHash(p.text)).length
  if (changed) throw new Error(`${what}: ${changed} prompt text(s) changed since the freeze`)
  return new Map(frozen.map((f) => [f.id, f.pred]))
}
// The v2 arm (step 5) joins here: a LiveArm from a prompt (and its previous turn) to a Pred, run through runLive(), so
// it is scored by score() like the others and gets the latency, the flip rate and the stop rules too.

// ---- Scoring ----

const EDIT = new Set<Workflow>(['change', 'diagnose'])
const NON_EDIT = new Set<Workflow>(['question', 'decide_plan', 'review'])
/** The cost of reading a prompt of workflow `label` as `pred` (null: sent as typed). PROPOSED weights (CONTRACT.md):
 *  3 a non-edit request read as an edit (Claude may edit when asked to answer); 2 an edit read as a non-edit (the work
 *  is not done); 1 within edit, within non-edit, write mixed with either, and sent as typed (the safe fallback). */
export function weight(label: Workflow, pred: Workflow | null): number {
  if (pred === null) return 1
  if (pred === label) return 0
  if (NON_EDIT.has(label) && EDIT.has(pred)) return 3
  if (EDIT.has(label) && NON_EDIT.has(pred)) return 2
  return 1
}

export interface Live { ms: number[]; timeouts: number }
/** A type routes only with enough rows and both rates at the bar (PROPOSED, CONTRACT.md). */
export const TYPE_MIN_N = 5
export const TYPE_BAR = 0.8
export interface ArmScore {
  arm: string; n: number
  workflow: { right: number; as_typed: number }
  /** n: rows labelled this type; predicted: rows the arm gave this type; right: both. */
  types: { type: TaskType; right: number; n: number; predicted: number }[]
  ask: { tp: number; fp: number; fn: number; slot_right: number; slots: boolean }
  risk: { tp: number; fn: number; fp: number; negatives: number }
  second: { tp: number; fp: number; fn: number; rel_right: number; relations: boolean }
  continues: { right: number; n: number }
  control: Record<string, number>
  weighted: { total: number; cells: Record<string, Record<string, number>> }
  live?: Live
}

/** Every metric for one arm against the labels. */
export function score(arm: string, labels: Label[], preds: Map<string, Pred>, live?: Live): ArmScore {
  const s: ArmScore = {
    arm, n: labels.length, workflow: { right: 0, as_typed: 0 }, types: [], ask: { tp: 0, fp: 0, fn: 0, slot_right: 0, slots: false },
    risk: { tp: 0, fn: 0, fp: 0, negatives: 0 }, second: { tp: 0, fp: 0, fn: 0, rel_right: 0, relations: false },
    continues: { right: 0, n: 0 }, control: {}, weighted: { total: 0, cells: {} }, ...(live ? { live } : {}),
  }
  const byType = new Map<TaskType, { right: number; n: number; predicted: number }>()
  const typeRow = (t: TaskType) => byType.get(t) ?? byType.set(t, { right: 0, n: 0, predicted: 0 }).get(t)!
  for (const l of labels) {
    const p = preds.get(l.id)
    if (!p) throw new Error(`${arm}: no prediction for ${l.id}`)
    if (p.sent_as_typed) s.workflow.as_typed++
    if (p.workflow === l.workflow) s.workflow.right++
    typeRow(l.task_type).n++
    if (p.task_type) typeRow(p.task_type).predicted++
    if (p.task_type === l.task_type) typeRow(l.task_type).right++
    if (p.ask && l.ask) { s.ask.tp++; if (p.ask.slot === l.ask.slot) s.ask.slot_right++ } else if (p.ask) s.ask.fp++; else if (l.ask) s.ask.fn++
    if (p.ask?.slot) s.ask.slots = true
    if (l.risk_high) { if (p.risk_high) s.risk.tp++; else s.risk.fn++ } else { s.risk.negatives++; if (p.risk_high) s.risk.fp++ }
    if (p.second_job && l.second_job) {
      s.second.tp++
      if (p.second_job.relation === l.second_job.relation) s.second.rel_right++
    } else if (p.second_job) s.second.fp++; else if (l.second_job) s.second.fn++
    if (p.second_job?.relation) s.second.relations = true
    if (p.continues_previous !== null && l.continues_previous !== null) { s.continues.n++; if (p.continues_previous === l.continues_previous) s.continues.right++ }
    if (p.pass_reason) s.control[p.pass_reason] = (s.control[p.pass_reason] ?? 0) + 1
    const col = p.workflow ?? 'as typed'
    s.weighted.total += weight(l.workflow, p.workflow)
    s.weighted.cells[l.workflow] ??= {}
    s.weighted.cells[l.workflow]![col] = (s.weighted.cells[l.workflow]![col] ?? 0) + 1
  }
  s.types = TASK_TYPES.filter((t) => byType.has(t)).map((t) => ({ type: t, ...byType.get(t)! }))
  return s
}

/** Prompts whose workflow, ask or risk answer differs between runs of a live arm. */
export function flipRate(runs: Map<string, Pred>[]) {
  const ids = [...(runs[0]?.keys() ?? [])].filter((id) => runs.every((r) => r.has(id)))
  const flips = (key: (p: Pred) => unknown) => ids.filter((id) => new Set(runs.map((r) => JSON.stringify(key(r.get(id)!)))).size > 1).length
  return { n: ids.length, workflow: flips((p) => p.workflow), ask: flips((p) => p.ask), risk: flips((p) => p.risk_high) }
}

const pct = (xs: number[], q: number) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]!
}
const frac = (n: number, d: number) => `${n}/${d}`
const rate = (n: number, d: number) => (d ? `${n}/${d} (${Math.round((100 * n) / d)}%)` : `${n}/0 (-)`)

/** One arm's metrics as markdown, counts only. */
export function scoreMarkdown(s: ArmScore): string {
  const cols = [...WORKFLOWS, 'as typed']
  const verdict = (t: ArmScore['types'][number]) => t.n < TYPE_MIN_N ? `not judged (n < ${TYPE_MIN_N})`
    : t.right / t.n >= TYPE_BAR && t.right / t.predicted >= TYPE_BAR ? 'usable' : 'not usable for routing'
  const routing = s.types.map((t) => `${t.type} recall ${rate(t.right, t.n)}, precision ${rate(t.right, t.predicted)}, ${verdict(t)}`)
  return [
    `## ${s.arm}`,
    `- workflow right ${rate(s.workflow.right, s.n)}; sent as typed ${s.workflow.as_typed} (counted wrong)`,
    `- fine type, per labelled or predicted type: ${routing.join('; ')}`,
    `- ask: precision ${rate(s.ask.tp, s.ask.tp + s.ask.fp)}, recall ${rate(s.ask.tp, s.ask.tp + s.ask.fn)}; slot right when both ask ` +
      (s.ask.slots || !s.ask.tp ? rate(s.ask.slot_right, s.ask.tp) : `not comparable (this arm has no v2 slots; ${s.ask.tp} both ask)`),
    `- risk: high-risk recall ${rate(s.risk.tp, s.risk.tp + s.risk.fn)}, false positives ${frac(s.risk.fp, s.risk.negatives)}`,
    `- second job: precision ${rate(s.second.tp, s.second.tp + s.second.fp)}, recall ${rate(s.second.tp, s.second.tp + s.second.fn)}; relation right ` +
      (s.second.relations || !s.second.tp ? rate(s.second.rel_right, s.second.tp) : `not comparable (this arm gives no relation; ${s.second.tp} both split)`),
    `- continues previous: ${s.continues.n ? `right ${rate(s.continues.right, s.continues.n)}` : 'not measured'}`,
    `- gate passes: ${Object.entries(s.control).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    ...(s.live ? [`- latency (ms): median ${pct(s.live.ms, 0.5) ?? '-'}, 90th ${pct(s.live.ms, 0.9) ?? '-'}, 95th ${pct(s.live.ms, 0.95) ?? '-'}; ` +
      `timeout rate ${rate(s.live.timeouts, s.live.ms.length)}`] : []),
    `- cost-weighted workflow confusion (PROPOSED weights): total ${s.weighted.total}, average ${(s.weighted.total / (s.n || 1)).toFixed(2)} per prompt`,
    '',
    `| label \\ predicted | ${cols.join(' | ')} |`,
    `|---|${cols.map(() => '---').join('|')}|`,
    ...WORKFLOWS.map((l) => `| ${l} | ${cols.map((c) => s.weighted.cells[l]?.[c] ?? 0).join(' | ')} |`),
    '',
  ].join('\n')
}

/** The free arms on the dev set: pass-through, rules-only and v1, both frozen. Also the too-long rows, reported apart. */
export function freeArms(prompts: EvalPrompt[], v1Rows: Frozen[], rulesRows: Frozen[]) {
  const v1 = checkFrozen(prompts, v1Rows, 'the frozen v1 file')
  const rules = checkFrozen(prompts, rulesRows, 'the frozen rules-only file')
  const labels = prompts.map(labelOf)
  const scores = [
    score('pass-through', labels, new Map(prompts.map((p) => [p.id, passThroughArm(p)]))),
    score('rules-only', labels, rules),
    score('v1 (frozen)', labels, v1),
  ]
  const tooLong = labels.filter((l) => rules.get(l.id)?.pass_reason === 'too-long')
  const byWf = WORKFLOWS.map((w) => [w, tooLong.filter((l) => l.workflow === w).length] as const).filter(([, n]) => n)
  const md = [`# Classifier eval: free arms on the dev set (${labels.length} prompts)`, '',
    `Labels: ${labels.filter((l) => l.risk_high).length} high-risk, ${labels.filter((l) => l.ask).length} asks, ` +
      `${labels.filter((l) => l.second_job).length} second jobs, ${labels.filter((l) => l.continues_previous).length} continue the previous turn.`,
    `Too long for v1's gate (sent as typed by rules-only and v1): ${tooLong.length}, labelled ${byWf.map(([w, n]) => `${w} ${n}`).join(', ') || '-'}.`,
    '', ...scores.map(scoreMarkdown)].join('\n')
  return { scores, md, tooLong: tooLong.length }
}

// ---- Live arms, with runs ----

/** A live arm: one classifier call for one prompt, made with `o.claude` (Claude Code, wrapped so the call's cost is
 *  logged). It spawns that command itself, with childEnv, and kills it after `o.timeout_ms`. null: no usable answer. */
export type LiveArm = (p: EvalPrompt, o: { claude: string[]; timeout_ms: number }) => Promise<Pred | null>
/** One row of a live run: ids and predictions only. */
export interface LiveRow { id: string; pred: Pred; outcome: 'ok' | 'timeout' | 'error'; ms: number; cost_usd: number | null }
export interface LiveOptions {
  /** The command that starts Claude Code. Default `claude`. */
  claude?: string[]
  timeout_ms: number
  runs?: number
}

/** One call's command: this file as a wrapper around `claude`. --no-env-file: a .env in the working folder never
 *  reaches the wrapper (and wrap() filters with childEnv as well). */
export const wrapped = (log: string, id: string, claude: string[]) =>
  [process.execPath, '--no-env-file', import.meta.path, '--wrap', log, id, ...claude]

type Logged = { id: string; cost_usd: number | null; is_error: boolean | null }
function loggedCalls(log: string): Logged[] {
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Logged) : []
}

async function liveRow(arm: LiveArm, p: EvalPrompt, log: string, o: LiveOptions): Promise<LiveRow> {
  const t0 = performance.now()
  const pred = await arm(p, { claude: wrapped(log, p.id, o.claude ?? ['claude']), timeout_ms: o.timeout_ms })
  const ms = Math.round(performance.now() - t0)
  const logged = loggedCalls(log).find((c) => c.id === p.id)
  // No answer: the wrapper logs a call that finished (an error or an unreadable reply); a killed call logs nothing.
  const outcome = pred ? 'ok' : !logged && ms >= o.timeout_ms - 50 ? 'timeout' : 'error'
  return { id: p.id, pred: pred ?? asTyped('no_answer'), outcome, ms, cost_usd: logged?.cost_usd ?? null }
}

/** A live arm on all prompts, `runs` times, one call at a time, with the stop rules (over all runs). Rows are written
 *  as they finish: run 1 to rows.jsonl and calls.jsonl, run k to rows-r<k>.jsonl and calls-r<k>.jsonl. */
export async function runLive(name: string, arm: LiveArm, prompts: EvalPrompt[], out: string, o: LiveOptions) {
  // A reused folder would mix an old call log (costs, failures) into this run's rows.
  const old = existsSync(out) ? readdirSync(out).filter((f) => /^(rows|calls).*\.jsonl$/.test(f)) : []
  if (old.length) throw new Error(`${out} already holds ${old.length} rows or calls file(s): use a new --out`)
  mkdirSync(out, { recursive: true })
  const all: LiveRow[][] = []
  let fails = 0, cost = 0, stopped: string | null = null
  for (let k = 1; k <= (o.runs ?? 1) && !stopped; k++) {
    const suffix = k === 1 ? '' : `-r${k}`
    const rows: LiveRow[] = []
    all.push(rows)
    for (const p of prompts) {
      const r = await liveRow(arm, p, join(out, `calls${suffix}.jsonl`), o)
      rows.push(r)
      writeFileSync(join(out, `rows${suffix}.jsonl`), rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
      fails = r.outcome === 'ok' ? 0 : fails + 1
      cost += r.cost_usd ?? 0
      if (cost > STOP_COST_USD) { stopped = `the recorded cost passed $${STOP_COST_USD}`; break }
      if (fails >= STOP_FAILS) { stopped = `${STOP_FAILS} calls in a row failed`; break }
    }
  }
  const rows = all[0]!
  const labels = prompts.filter((p) => rows.some((r) => r.id === p.id)).map(labelOf)
  const live: Live = { ms: rows.map((r) => r.ms), timeouts: rows.filter((r) => r.outcome === 'timeout').length }
  const costs = rows.map((r) => r.cost_usd).filter((c): c is number => c !== null)
  const flips = all.length > 1 ? flipRate(all.map((rs) => new Map(rs.map((r) => [r.id, r.pred])))) : null
  const md = scoreMarkdown(score(`${name} (live, run 1)`, labels, new Map(rows.map((r) => [r.id, r.pred])), live)) +
    `- answered ${rows.filter((r) => r.outcome === 'ok').length}, timed out ${live.timeouts}, other failure ${rows.filter((r) => r.outcome === 'error').length}\n` +
    `- cost (run 1): ${costs.length ? `$${costs.reduce((a, b) => a + b, 0).toFixed(4)} over ${costs.length} of ${rows.length} calls (a killed call logs no cost)` : 'not measured'}\n` +
    (flips ? `- flip rate over ${all.length} runs: workflow ${rate(flips.workflow, flips.n)}, ask ${rate(flips.ask, flips.n)}, risk ${rate(flips.risk, flips.n)}\n` : '') +
    (stopped ? `\nStopped after ${all.length} run(s), ${all.at(-1)!.length} of ${prompts.length} rows in the last: ${stopped}.\n` : '')
  writeFileSync(join(out, 'summary.md'), md)
  return { rows, all, flips, stopped, md }
}

/** --wrap <log> <id> <command...>: runs the command with this process's stdin and stdout, then logs the call's cost. */
async function wrap(argv: string[]) {
  const [log, id, ...cmd] = argv
  const input = await new Response(Bun.stdin.stream()).arrayBuffer()
  const p = Bun.spawn(cmd, { stdin: new Blob([input]), stdout: 'pipe', stderr: 'ignore', env: childEnv(process.env) })
  const out = await new Response(p.stdout).text()
  const code = await p.exited
  process.stdout.write(out)
  let d: { total_cost_usd?: unknown; is_error?: unknown; subtype?: unknown; result?: unknown } = {}
  try { d = JSON.parse(out) } catch { /* unreadable: logged with no cost */ }
  appendFileSync(log!, JSON.stringify({ id, cost_usd: typeof d.total_cost_usd === 'number' ? d.total_cost_usd : null,
    is_error: typeof d.is_error === 'boolean' ? d.is_error : null, subtype: typeof d.subtype === 'string' ? d.subtype : null,
    reason: d.is_error === true ? failReason(String(d.result ?? '')) : null, exit: code }) + '\n')
  process.exit(code)
}
/** Why a call failed, as a code: the reply's text is never logged (it may echo the prompt). */
export const failReason = (text: string) =>
  /authenticat|oauth|log ?in|sign ?in|credential/i.test(text) ? 'sign_in'
  : /usage limit|rate limit|limit reached|quota/i.test(text) ? 'usage_limit' : 'other'

if (import.meta.main) {
  const argv = Bun.argv.slice(2)
  if (argv[0] === '--wrap') await wrap(argv.slice(1))
  else {
    const arg = (k: string, d: string) => (argv.includes(k) ? argv[argv.indexOf(k) + 1]! : d)
    const refuse = (why: string) => { console.error(why); process.exit(2) }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
    const out = resolve(arg('--out', join(import.meta.dir, 'runs', `classifier-${stamp}`)))
    const v1Path = resolve(arg('--frozen', FROZEN_V1))
    const rulesPath = resolve(arg('--frozen-rules', FROZEN_RULES))
    try {
      const prompts = loadPrompts(arg('--prompts', join(import.meta.dir, 'prompts.jsonl')))
      for (const f of [v1Path, rulesPath]) if (!existsSync(f)) refuse(`no ${f}: remake it from the git tag classifier-v1`)
      const { md } = freeArms(prompts, readFrozen(v1Path), readFrozen(rulesPath))
      mkdirSync(out, { recursive: true })
      writeFileSync(join(out, 'summary.md'), md)
      console.log(`${md}\n-> ${join(out, 'summary.md')}`)
    } catch (e) { refuse(String((e as Error).message)) }
  }
}
