// Classifier v2 eval (ADR-0010; steps 2 and 3): any classifier arm scored against the confirmed labels, counts only.
//   bun run evals/classifier-eval.ts [--out <dir>]          the free arms on the dev set: pass-through, rules-only, v1 frozen
//   bun run evals/classifier-eval.ts --freeze-v1 [--from evals/runs/classifier-v1b/rows.jsonl]
//                                       once: v1 from the rules plus step 2's recorded Haiku picks, to FROZEN_V1
//   bun run evals/classifier-eval.ts --live [--runs N] [--claude claude]
//                                       the live v1 arm: one Haiku call per prompt per run, one at a time (plan usage);
//                                       with N above 1, the flip rate. Stops when the recorded cost passes STOP_COST_USD
//                                       or after STOP_FAILS failed calls in a row.
// Common: --prompts evals/prompts.jsonl, --out evals/runs/classifier-<stamp>, --frozen FROZEN_V1.
// Every arm gives the v2 output shape (Pred) for every prompt, and score() judges them all alike against the labels
// (task_type and the v2 columns). Each live call goes through a small wrapper (this file with --wrap) that copies the
// call's cost and a coded failure reason, and nothing of the prompt or the reply, to a log. Output is git-ignored and
// holds ids, labels, predictions and text hashes only, never prompt text.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { classify } from '../engine/classifier/index.ts'
import { decide, type PassReason } from '../engine/gate.ts'
import { askHaiku, HAIKU_TIMEOUT_MS } from '../engine/pipeline.ts'
import { rewrite } from '../engine/rewriter.ts'
import type { ClassifierResult, TaskType } from '../engine/types.ts'
import { childEnv, loadPrompts, TASK_TYPES, type EvalPrompt } from './replay.ts'

export const STOP_COST_USD = 1
export const STOP_FAILS = 5
/** v1, frozen once from step 2's run; read only from here afterwards, so v1 needs neither its code nor new calls. */
export const FROZEN_V1 = join(import.meta.dir, 'runs', 'classifier-v1-frozen.jsonl')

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
const wf = (t: TaskType | null) => (t ? WORKFLOW_OF[t] : null)

// ---- The v2 output shape, for the labels and for every arm ----

/** One arm's answer for one prompt. sent_as_typed is set when the arm gave no classification. */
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
/** No classification. `extra` carries a gate pass's reason, or the risk floor an unsure prompt still gets (riskOf). */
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

// From engine/router/index.ts (RISKY_TYPES is not exported; engine/ stays unchanged).
const RISKY_TYPES = new Set<TaskType>(['migration', 'security'])
/** v1's high risk, the conditions of the router's floor (floorOf, plus E38's second job) but for every output, not
 *  only changes, because v2's risk_high is a meaning flag set for every workflow (proposal §3.2; the lead's call):
 *  risk "high", a risky type (migration or security), the security domain, or a risky second type. A test ties it to
 *  route() on change results, so a change to the router's floor fails there. */
export const riskOf = (c: Pick<ClassifierResult, 'risk' | 'task_type' | 'domain' | 'second_type'>) =>
  c.risk === 'high' || RISKY_TYPES.has(c.task_type) || c.domain === 'security' || (!!c.second_type && RISKY_TYPES.has(c.second_type))
/** An unsure prompt goes as typed, but prepare()'s unsure() still routes the rules' result (as a change, with no second
 *  type), so the floor still lifts a risky one to Opus. A test ties it to route() through unsure()'s input. */
export const unsureRisk = (c: ClassifierResult) => riskOf({ ...c, second_type: null })

/** v1's answer on the v2 shape: the type map; an ask when rewrite() returns one (no v2 slot); riskOf; second_type with
 *  no relation; no topic measure. */
export function v1Pred(c: ClassifierResult): Pred {
  return {
    sent_as_typed: null, workflow: WORKFLOW_OF[c.task_type], task_type: c.task_type,
    ask: rewrite({ result: c }).kind === 'ask' ? { slot: null } : null,
    risk_high: riskOf(c),
    second_job: c.second_type ? { task_type: c.second_type, relation: null } : null,
    continues_previous: null,
  }
}

// ---- The arms ----

/** The floor any classifier must beat: every prompt as typed. */
export const passThroughArm = (_p: EvalPrompt): Pred => asTyped('pass_through')

/** The gate and rules alone (`decide(text, {})`); an unsure rule result goes as typed. */
export function rulesArm(p: EvalPrompt): Pred {
  const d = decide(p.text, {})
  if ('pass_through' in d) return asTyped('pass_through', { pass_reason: d.pass_through.reason })
  return d.classified.decided_by === 'rules' ? v1Pred(d.classified) : asTyped('needs_model', { risk_high: unsureRisk(d.classified) })
}

/** A prompt's text, hashed: ties a frozen prediction to the text it was made from. */
export const textHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
type HaikuPick = { task_type: TaskType | null; second_type?: TaskType | null }
export interface Frozen { id: string; hash: string; pred: Pred }
const sameIds = (a: string[], b: string[], what: string) => {
  const [x, y] = [new Set(a), new Set(b)]
  const missing = [...x].filter((i) => !y.has(i)).length, extra = [...y].filter((i) => !x.has(i)).length
  if (missing || extra) throw new Error(`${what}: ${missing} prompt id(s) missing, ${extra} unknown`)
}

/** v1 from the rules plus recorded Haiku picks (`classify(text, { ...pick })`); no pick goes as typed, as v1 does.
 *  `picks` must hold every prompt's id and no other (a partial step-2 file is refused, not read as timeouts). */
export function freezeV1(prompts: EvalPrompt[], picks: Map<string, HaikuPick>): Frozen[] {
  sameIds(prompts.map((p) => p.id), [...picks.keys()], 'the recorded picks')
  return prompts.map((p) => {
    const frozen = (pred: Pred) => ({ id: p.id, hash: textHash(p.text), pred })
    const d = decide(p.text, {})
    if ('pass_through' in d) return frozen(asTyped('pass_through', { pass_reason: d.pass_through.reason }))
    if (d.classified.decided_by === 'rules') return frozen(v1Pred(d.classified))
    const pick = picks.get(p.id)!
    return frozen(pick.task_type ? v1Pred(classify(p.text, { task_type: pick.task_type, second_type: pick.second_type ?? null }))
      : asTyped('no_answer', { risk_high: unsureRisk(d.classified) }))
  })
}
export function readFrozenV1(path = FROZEN_V1): Frozen[] {
  return readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Frozen)
}
/** The frozen predictions, refused unless they cover exactly these prompts with the same texts. */
export function checkFrozen(prompts: EvalPrompt[], frozen: Frozen[]): Map<string, Pred> {
  sameIds(prompts.map((p) => p.id), frozen.map((f) => f.id), 'the frozen v1 file')
  const by = new Map(frozen.map((f) => [f.id, f]))
  const changed = prompts.filter((p) => by.get(p.id)!.hash !== textHash(p.text)).length
  if (changed) throw new Error(`the frozen v1 file: ${changed} prompt text(s) changed since the freeze`)
  return new Map(frozen.map((f) => [f.id, f.pred]))
}
// The v2 arm (step 4) joins here: a function from a prompt and its previous turn to a Pred, scored by score() like the
// others. It is live, so it runs through liveRuns() and gets the latency and flip rate too.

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

/** The free arms on the dev set: pass-through, rules-only and v1 frozen. Also the too-long rows, reported apart. */
export function freeArms(prompts: EvalPrompt[], frozenRows: Frozen[]) {
  const frozen = checkFrozen(prompts, frozenRows)
  const labels = prompts.map(labelOf)
  const rules = new Map(prompts.map((p) => [p.id, rulesArm(p)]))
  const scores = [
    score('pass-through', labels, new Map(prompts.map((p) => [p.id, passThroughArm(p)]))),
    score('rules-only', labels, rules),
    score('v1 (frozen)', labels, frozen),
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

// ---- The live v1 arm (step 2's measurement), with runs ----

/** One row of a live run: ids, labels and predictions only. */
export interface EvalRow {
  id: string
  label: { task_type: TaskType; workflow: Workflow; continues: boolean | null }
  rules: { pass_through: PassReason | null; task_type: TaskType | null; decided_by: string | null }
  haiku: { task_type: TaskType | null; second_type?: TaskType | null; outcome: 'ok' | 'timeout' | 'error'; ms: number; cost_usd: number | null }
  /** Today's real result on the v2 shape. */
  v1: Pred
}

export interface EvalOptions {
  /** The command that starts Claude Code, wrapped so each call's cost is logged. Default `claude`. */
  claude?: string[]
  /** The wrapper's log (one JSON line per finished call). */
  log: string
  env?: Record<string, string | undefined>
  timeout_ms?: number
}

/** The real gate, rules and Haiku call on one row. */
export async function evalRow(p: EvalPrompt, o: EvalOptions): Promise<EvalRow> {
  const l = labelOf(p)
  const row: EvalRow = {
    id: p.id, label: { task_type: l.task_type, workflow: l.workflow, continues: l.continues_previous },
    rules: { pass_through: null, task_type: null, decided_by: null },
    haiku: { task_type: null, outcome: 'error', ms: 0, cost_usd: null }, v1: asTyped('no_answer'),
  }
  const d = decide(p.text, {})
  if ('pass_through' in d) row.rules.pass_through = d.pass_through.reason
  else row.rules = { pass_through: null, task_type: d.classified.task_type, decided_by: d.classified.decided_by }

  // --no-env-file: a .env in the working folder never reaches the wrapper (and wrap() filters with childEnv as well).
  const claude = [process.execPath, '--no-env-file', import.meta.path, '--wrap', o.log, p.id, ...(o.claude ?? ['claude'])]
  const t0 = performance.now()
  const pick = await askHaiku(p.text, { claude, env: o.env, timeout_ms: o.timeout_ms })
  const ms = Math.round(performance.now() - t0)
  const logged = loggedCalls(o.log).find((c) => c.id === p.id)
  row.haiku = {
    task_type: pick?.task_type ?? null, second_type: pick?.second_type ?? null, ms, cost_usd: logged?.cost_usd ?? null,
    // No answer: the wrapper logs a call that finished (an error or an unreadable reply); a killed call logs nothing.
    outcome: pick ? 'ok' : !logged && ms >= (o.timeout_ms ?? HAIKU_TIMEOUT_MS) - 50 ? 'timeout' : 'error',
  }

  if ('pass_through' in d) row.v1 = asTyped('pass_through', { pass_reason: d.pass_through.reason })
  else if (d.classified.decided_by === 'rules') row.v1 = v1Pred(d.classified)
  else if (pick) row.v1 = v1Pred(classify(p.text, { ...pick }))
  else row.v1 = asTyped('no_answer', { risk_high: unsureRisk(d.classified) })
  return row
}

type Logged = { id: string; cost_usd: number | null; is_error: boolean | null }
function loggedCalls(log: string): Logged[] {
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Logged) : []
}

/** Step 2's counts for one live run, as markdown. No prompt text. */
export function report(rows: EvalRow[]): string {
  const n = rows.length
  const decidedByRules = rows.filter((r) => r.rules.decided_by === 'rules')
  const answered = rows.filter((r) => r.haiku.outcome === 'ok')
  const right = (rs: EvalRow[], get: (r: EvalRow) => TaskType | null) => ({
    type: rs.filter((r) => get(r) === r.label.task_type).length,
    workflow: rs.filter((r) => wf(get(r)) === r.label.workflow).length,
  })
  const ruleRight = right(decidedByRules, (r) => r.rules.task_type)
  const haikuRight = right(answered, (r) => r.haiku.task_type)
  const v1Right = right(rows, (r) => r.v1.task_type)
  const ms = rows.map((r) => r.haiku.ms)
  const costs = rows.map((r) => r.haiku.cost_usd).filter((c): c is number => c !== null)
  const split = (cont: boolean) => {
    const rs = answered.filter((r) => r.label.continues === cont)
    return frac(rs.filter((r) => wf(r.haiku.task_type) === r.label.workflow).length, rs.length)
  }
  const cols: (Workflow | 'none')[] = [...WORKFLOWS, 'none']
  const cell = (l: Workflow, c: Workflow | 'none') => rows.filter((r) => r.label.workflow === l && (wf(r.haiku.task_type) ?? 'none') === c).length
  return [
    `# Classifier v1 against the confirmed labels (${n} rows)`,
    '',
    '## Rules (`decide(text, {})`)',
    `- pass through: ${rows.filter((r) => r.rules.pass_through).length}` +
      ` (${Object.entries(count(rows.map((r) => r.rules.pass_through).filter(Boolean) as string[])).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'})`,
    `- decide alone: ${decidedByRules.length}; need the model: ${rows.filter((r) => r.rules.decided_by === 'needs_model').length}`,
    `- where the rules decide: type right ${frac(ruleRight.type, decidedByRules.length)}, workflow right ${frac(ruleRight.workflow, decidedByRules.length)}`,
    '',
    '## Haiku on every row (`askHaiku(text)`)',
    `- answered ${answered.length}, timed out ${rows.filter((r) => r.haiku.outcome === 'timeout').length}, other failure ${rows.filter((r) => r.haiku.outcome === 'error').length}`,
    `- on the answered rows: type right ${frac(haikuRight.type, answered.length)}, workflow right ${frac(haikuRight.workflow, answered.length)}`,
    `- latency (ms, all calls): median ${pct(ms, 0.5) ?? '-'}, 90th percentile ${pct(ms, 0.9) ?? '-'}, max ${ms.length ? Math.max(...ms) : '-'}`,
    `- workflow right where the prompt continues the previous turn ${split(true)}, where it does not ${split(false)}`,
    '',
    '## Today\'s v1, end to end',
    `- type right ${frac(v1Right.type, n)}, workflow right ${frac(v1Right.workflow, n)}`,
    `- sent as typed (wrong for both): ${rows.filter((r) => r.v1.sent_as_typed).length}` +
      ` (control message ${rows.filter((r) => r.v1.sent_as_typed === 'pass_through').length}, rules unsure and no Haiku answer ${rows.filter((r) => r.v1.sent_as_typed === 'no_answer').length})`,
    '',
    '## Type-map ceiling',
    `- the label's task_type maps to the label's workflow: ${frac(rows.filter((r) => WORKFLOW_OF[r.label.task_type] === r.label.workflow).length, n)}`,
    '',
    '## Haiku workflow confusion (rows: label, columns: predicted; none = no answer)',
    `| label | ${cols.join(' | ')} |`,
    `|---|${cols.map(() => '---').join('|')}|`,
    ...WORKFLOWS.map((l) => `| ${l} | ${cols.map((c) => cell(l, c)).join(' | ')} |`),
    '',
    '## Cost',
    costs.length ? `- total $${costs.reduce((a, b) => a + b, 0).toFixed(4)} over ${costs.length} of ${n} calls (a killed call logs no cost)` : '- not measured',
    '',
  ].join('\n')
}
const count = (xs: string[]) => xs.reduce<Record<string, number>>((a, x) => ((a[x] = (a[x] ?? 0) + 1), a), {})

/** All rows, `runs` times, one call at a time, with the stop rules (over all runs). Rows are written as they finish:
 *  run 1 to rows.jsonl and calls.jsonl, run k to rows-r<k>.jsonl and calls-r<k>.jsonl. */
export async function run(prompts: EvalPrompt[], out: string, o: Omit<EvalOptions, 'log'> & { runs?: number } = {}) {
  // A reused folder would mix an old call log (costs, failures) into this run's rows.
  const old = existsSync(out) ? readdirSync(out).filter((f) => /^(rows|calls).*\.jsonl$/.test(f)) : []
  if (old.length) throw new Error(`${out} already holds ${old.length} rows or calls file(s): use a new --out`)
  mkdirSync(out, { recursive: true })
  const all: EvalRow[][] = []
  let fails = 0, cost = 0, stopped: string | null = null
  for (let k = 1; k <= (o.runs ?? 1) && !stopped; k++) {
    const suffix = k === 1 ? '' : `-r${k}`
    const log = join(out, `calls${suffix}.jsonl`)
    const rows: EvalRow[] = []
    all.push(rows)
    for (const p of prompts) {
      const r = await evalRow(p, { ...o, log })
      rows.push(r)
      writeFileSync(join(out, `rows${suffix}.jsonl`), rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
      fails = r.haiku.outcome === 'ok' ? 0 : fails + 1
      cost += r.haiku.cost_usd ?? 0
      if (cost > STOP_COST_USD) { stopped = `the recorded cost passed $${STOP_COST_USD}`; break }
      if (fails >= STOP_FAILS) { stopped = `${STOP_FAILS} calls in a row failed`; break }
    }
  }
  const rows = all[0]!
  const labels = prompts.filter((p) => rows.some((r) => r.id === p.id)).map(labelOf)
  const live = (rs: EvalRow[]): Live => ({ ms: rs.map((r) => r.haiku.ms), timeouts: rs.filter((r) => r.haiku.outcome === 'timeout').length })
  const flips = all.length > 1 ? flipRate(all.map((rs) => new Map(rs.map((r) => [r.id, r.v1])))) : null
  const md = report(rows) + '\n' + scoreMarkdown(score('v1 (live, run 1)', labels, new Map(rows.map((r) => [r.id, r.v1])), live(rows))) +
    (flips ? `\n- flip rate over ${all.length} runs: workflow ${rate(flips.workflow, flips.n)}, ask ${rate(flips.ask, flips.n)}, risk ${rate(flips.risk, flips.n)}\n` : '') +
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
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
    const out = resolve(arg('--out', join(import.meta.dir, 'runs', `classifier-${stamp}`)))
    const prompts = loadPrompts(arg('--prompts', join(import.meta.dir, 'prompts.jsonl')))
    const frozenPath = resolve(arg('--frozen', FROZEN_V1))
    const refuse = (why: string) => { console.error(why); process.exit(2) }
    try {
      if (argv.includes('--freeze-v1')) {
        if (existsSync(frozenPath)) refuse(`${frozenPath} exists: v1 is frozen once`)
        const from = arg('--from', join(import.meta.dir, 'runs', 'classifier-v1b', 'rows.jsonl'))
        const rows = readFileSync(from, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as EvalRow)
        const frozen = freezeV1(prompts, new Map(rows.map((r) => [r.id, r.haiku])))
        writeFileSync(frozenPath, frozen.map((r) => JSON.stringify(r)).join('\n') + '\n')
        console.log(`v1 frozen for ${frozen.length} prompts from ${from} -> ${frozenPath}`)
      } else if (argv.includes('--live')) {
        const { stopped, md } = await run(prompts, out, { claude: arg('--claude', 'claude').split(' ').filter(Boolean), runs: Number(arg('--runs', '1')) })
        console.log(`${md}\n-> ${out}`)
        process.exit(stopped ? 3 : 0)
      } else {
        if (!existsSync(frozenPath)) refuse(`no ${frozenPath}: run --freeze-v1 once first`)
        const { md } = freeArms(prompts, readFrozenV1(frozenPath))
        mkdirSync(out, { recursive: true })
        writeFileSync(join(out, 'summary.md'), md)
        console.log(`${md}\n-> ${join(out, 'summary.md')}`)
      }
    } catch (e) { refuse(String((e as Error).message)) }
  }
}
