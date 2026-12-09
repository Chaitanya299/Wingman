// Classifier v2 eval (ADR-0010; steps 2 to 5): any classifier arm scored against the confirmed labels, counts only.
//   bun run evals/classifier-eval.ts [--out <dir>]          the free arms on the dev set: pass-through, rules-only, v1 frozen
//   bun run evals/classifier-eval.ts --build-context        each prompt's previous turn, read once from its source session
//   bun run evals/classifier-eval.ts --v2 [--runs N] [--timeout-ms N]   the v2 arm live (one Haiku call a prompt), then all four arms
//   bun run evals/classifier-eval.ts --heldout [--v2 ...]   the locked held-out set (step 6), once every row is confirmed
// Options: --prompts evals/prompts.jsonl, --out evals/runs/classifier-<stamp>, --frozen FROZEN_V1, --frozen-rules FROZEN_RULES,
// --context CONTEXT, --claude <command> (default claude); with --heldout, --prompts HELDOUT, --context HELDOUT_CONTEXT, --log HELDOUT_LOG.
// Every arm gives the v2 output shape (Pred) for every prompt, and score() judges them all alike against the labels
// (task_type and the v2 columns). A live arm (runLive) makes each call through a small wrapper (this file with --wrap)
// that copies the call's cost and a coded failure reason, and nothing of the prompt or the reply, to a log. Output is
// git-ignored and holds ids, labels, predictions and text hashes only, never prompt text. The context file is the one
// exception: it holds the previous turns, so it stays under evals/runs/ (git-ignored) and is never printed.
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { PREVIOUS_CHARS, REPLY_TAIL_CHARS } from '../engine/classifier/index.ts'
import type { PassReason } from '../engine/gate.ts'
import { HAIKU_TIMEOUT_MS, loadConfig, newSession, prepare, type Config, type PrepareOptions, type Prepared } from '../engine/pipeline.ts'
import type { Decision } from '../engine/router/index.ts'
import type { TaskType, Tier } from '../engine/types.ts'
import { typedText } from '../prompt-enhancer/hooks/lib.js'
import { scrub } from './extract.ts'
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
  codebase_question: 'question', concept_question: 'question', progress: 'question',   // progress: ADR-0011, placed by ADR-0012
  design_decision: 'decide_plan', planning: 'decide_plan',
  code_review: 'review',
  writing: 'write', housekeeping: 'write',
}

// ---- The v2 output shape, for the labels and for every arm ----

/** One arm's answer for one prompt. sent_as_typed is set when the arm gave no classification ('needs_model': v1's
 *  rules were unsure, in the frozen rules-only file; v2's 'unsure': the call gave no usable answer, 'unknown': the model
 *  could not tell the workflow, 'error': prepare() hit an engine error). */
export interface Pred {
  sent_as_typed: null | 'pass_through' | 'needs_model' | 'no_answer' | 'unsure' | 'unknown' | 'error'
  pass_reason?: PassReason
  /** v2 only: routed as prepare() routes a first turn with Haiku asked for, Opus or above still came out. A gate pass
   *  is not routed, so it has no floor. Absent: the arm cannot be routed (score() then reports no floor line). */
  floor_applied?: boolean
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
export const passThroughArm = (_p: Row): Pred => asTyped('pass_through')

// v1 and rules-only are read only from their frozen files. The code that made them (v1's rule scoring and its Haiku type
// call, the v2-shape mapping with v1's risk rule, the freeze options and the live v1 arm) was removed before step 4
// deleted v1 from engine/. Both files can be remade from the git tag classifier-v1: there, `--freeze-v1` remakes the v1
// file, and the rules-only file is `{ id, hash: textHash(text), pred: rulesArm(prompt) }` per prompt with the tag's exports.

/** What every arm reads of a prompt: a dev row (EvalPrompt) or a held-out row. */
export type Row = { id: string; text: string }
/** A prompt's text, hashed: ties a frozen prediction to the text it was made from. */
export const textHash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)
export interface Frozen { id: string; hash: string; pred: Pred }
const sameIds = (a: string[], b: string[], what: string) => {
  const [x, y] = [new Set(a), new Set(b)]
  const missing = [...x].filter((i) => !y.has(i)).length, extra = [...y].filter((i) => !x.has(i)).length
  if (missing || extra) throw new Error(`${what}: ${missing} prompt id(s) missing, ${extra} unknown`)
}
export const readJsonl = <T>(path: string): T[] => readFileSync(path, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as T)
export const readFrozen = (path: string) => readJsonl<Frozen>(path)
/** Rows tied to prompt texts by hash, refused unless they cover exactly these prompts with the same texts. */
function checkHashed<T extends { id: string; hash: string }>(prompts: Row[], rows: T[], what: string, since: string): Map<string, T> {
  sameIds(prompts.map((p) => p.id), rows.map((f) => f.id), what)
  const by = new Map(rows.map((f) => [f.id, f]))
  const changed = prompts.filter((p) => by.get(p.id)!.hash !== textHash(p.text)).length
  if (changed) throw new Error(`${what}: ${changed} prompt text(s) changed since the ${since}`)
  return by
}
/** The frozen predictions, refused unless they cover exactly these prompts with the same texts. */
export function checkFrozen(prompts: EvalPrompt[], frozen: Frozen[], what: string): Map<string, Pred> {
  return new Map([...checkHashed(prompts, frozen, what, 'freeze')].map(([id, f]) => [id, f.pred]))
}

// ---- The v2 arm (step 5): prepare() itself, on one turn ----

/** The context file: each prompt's previous turn, built once by --build-context and git-ignored. */
export const CONTEXT = join(import.meta.dir, 'runs', 'classifier-context.jsonl')
/** One prompt's previous turn. found false: the session or the prompt was not found, so the context is empty. */
export interface ContextRow {
  id: string; hash: string; found: boolean; previous_prompt: string | null; last_reply: string | null; context_hash: string
}
const contextHash = (previous: string | null, reply: string | null) => textHash(JSON.stringify([previous, reply]))

type Turn = { kind: 'user' | 'assistant' | 'summary' | 'brief'; text: string }
const blockText = (c: unknown): string | null => {
  if (typeof c === 'string') return c
  if (!Array.isArray(c) || c.some((x) => x?.type === 'tool_result')) return null
  const t = c.filter((x) => x?.type === 'text').map((x) => String(x.text))
  return t.length ? t.join('\n') : null
}
/** A session's typed prompts and Claude's texts, in order, scrubbed (the C2-1 rules that decided continues_previous). */
function sessionTurns(file: string): Turn[] {
  const turns: Turn[] = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    let r: any
    try { r = JSON.parse(line) } catch { continue }
    const t = r?.isSidechain ? null : blockText(r?.message?.content)
    if (!t) continue
    if (r.type === 'assistant') { turns.push({ kind: 'assistant', text: scrub(t) }); continue }
    if (r.type !== 'user' || r.isMeta || r.toolUseResult || (r.origin?.kind && r.origin.kind !== 'human') || r.promptSource === 'system') continue
    const typed = scrub(typedText(t).trim())
    if (/^<local-command-(stdout|stderr|caveat)>|^\[Request interrupted by user/.test(typed)) continue   // output, not a turn
    if (/^<command-name>\/(model|effort|fast|config|status|cost|usage)<\/command-name>/.test(typed)) continue   // a setting
    const kind = typed.slice(0, 400).includes('This session is being continued from a previous conversation') ? 'summary'
      : typed.startsWith('Background (from the session that started this one)') ? 'brief' : 'user'
    turns.push({ kind, text: typed })
  }
  return turns
}

/** A row the context is built for. `occurrence`: which match of the text in its session (0, the first, by default), for
 *  a short message such as "yes" that a session holds more than once. */
export type ContextFor = { id: string; text: string; source_session: string; occurrence?: number }
/** Each prompt's previous turn from its source session under `root`, read only: the typed prompt before it and the end
 *  of Claude's last reply, scrubbed, then cut to the classifier's own caps. No session or no match: empty context. */
export function buildContext(prompts: ContextFor[], root = join(homedir(), '.claude', 'projects')): ContextRow[] {
  const folders = existsSync(root) ? readdirSync(root) : []
  return prompts.map((p) => {
    const file = folders.map((f) => join(root, f, `${p.source_session}.jsonl`)).find((f) => existsSync(f))
    const turns = file ? sessionTurns(file) : []
    let seen = -1
    const i = turns.findIndex((t) => t.kind === 'user' && t.text === p.text && ++seen === (p.occurrence ?? 0))
    let previous: string | null = null, reply: string | null = null
    for (let j = i - 1; i > 0 && j >= 0; j--) {
      const t = turns[j]!
      if (reply === null && t.kind === 'assistant') reply = t.text
      if (t.kind === 'user') { previous = t.text; break }
    }
    const previous_prompt = previous?.slice(0, PREVIOUS_CHARS) ?? null, last_reply = reply?.slice(-REPLY_TAIL_CHARS) ?? null
    return { id: p.id, hash: textHash(p.text), found: i >= 0, previous_prompt, last_reply, context_hash: contextHash(previous_prompt, last_reply) }
  })
}
/** The context file, refused unless it covers exactly these prompts, with the same texts, as it was built. */
export function checkContext(prompts: Row[], rows: ContextRow[]): Map<string, ContextRow> {
  const by = checkHashed(prompts, rows, 'the context file', 'build')
  const edited = rows.filter((r) => r.context_hash !== contextHash(r.previous_prompt, r.last_reply)).length
  if (edited) throw new Error(`the context file: ${edited} row(s) changed since the build`)
  return by
}
/** Counts only, and one hash of the whole file, so two runs' summaries show whether they had the same context. */
export function contextLine(rows: ContextRow[]): string {
  const found = rows.filter((r) => r.found)
  return `Context (the previous turn, read from each prompt's source session; file ${textHash(rows.map((r) => r.context_hash).join())}): ` +
    `${found.length} of ${rows.length} found, ${found.filter((r) => r.previous_prompt === null).length} of them first in their session; ` +
    `${rows.length - found.length} with no context (session or prompt not found).`
}

/** v2's summary line: what its type lines score. */
export const V2_NOTE = 'fine type, second job and continues previous below are the model\'s own reading: config trusts no type yet, so combine() keeps none'
const opusOrAbove = (t: Tier) => t === 'opus' || t === 'fable'
/** prepare()'s answer as a Pred, with the decision it was routed to (an Ask's once answered; none for a gate pass).
 *  The type, the second job and continues are the model's own reading: config trusts no type yet, so combine() keeps
 *  none (ClassifierResult.reading has them). Workflow, ask and risk_high are combine()'s. */
export function predOf(r: Prepared, routed: Decision | null): Pred {
  const floor_applied = routed !== null && opusOrAbove(routed.session_model)
  if (r.kind === 'ready' && !r.classified) {
    if (r.reason === 'unsure') return asTyped('unsure', { risk_high: floor_applied, floor_applied })   // the keyword floor
    if (r.reason === 'error' || r.reason === 'raw') return asTyped('error', { floor_applied })
    return asTyped('pass_through', { pass_reason: r.reason as PassReason, floor_applied })
  }
  const c = r.classified!
  const m = c.reading
  if (c.workflow === 'unknown') return asTyped('unknown', { risk_high: c.risk_high, floor_applied, continues_previous: m.continues_previous })
  return {
    sent_as_typed: null, workflow: c.workflow, task_type: m.task_type, ask: c.ask ? { slot: c.ask.slot } : null, risk_high: c.risk_high,
    second_job: m.second_job ? { task_type: m.second_job.task_type, relation: m.second_job.relation } : null,
    continues_previous: m.continues_previous, floor_applied,
  }
}

/** v2 as the wingman command runs it: prepare() on a first turn with this prompt's previous turn, Haiku asked for (so
 *  only the floor keeps Opus), and the arm's wrapped claude as the classifier call. */
export const v2Arm = (config: Config, context: Map<string, ContextRow>, env?: Record<string, string | undefined>): LiveArm =>
  async (p, o) => {
    const c = context.get(p.id)
    const state = { ...newSession(), previous_prompt: c?.previous_prompt ?? null, last_reply: c?.last_reply ?? null }
    const opts: PrepareOptions = { config, requested: 'haiku', haiku: { claude: o.claude, timeout_ms: o.timeout_ms, env } }
    const r = await prepare(p.text, state, opts)
    if (r.kind === 'ready') return predOf(r, r.decision)
    // An Ask has no decision until it is answered: answer every slot with nothing, as runOnce does. Passing its
    // classification back makes no second call.
    const skipped = Object.fromEntries(r.questions.map((q) => [q.slot, '']))
    const answered = await prepare(p.text, state, { ...opts, answers: skipped, classified: r.classified, call: r.call })
    return predOf(r, answered.kind === 'ready' ? answered.decision : null)
  }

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

/** Over the rows that made a classifier call only: a gate pass makes none, and its ~0 ms would flatter the model. */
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
  /** The floor that was applied (v2 only), on the same rows as risk; a string says why the arm is not comparable. */
  floor?: { tp: number; fn: number; fp: number; negatives: number } | string
  /** One line under the heading on where this arm's answers come from (v2's type). */
  note?: string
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
  const floor = { tp: 0, fn: 0, fp: 0, negatives: 0 }
  let floors = labels.length > 0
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
    if (p.floor_applied === undefined) floors = false
    else if (l.risk_high) { if (p.floor_applied) floor.tp++; else floor.fn++ } else { floor.negatives++; if (p.floor_applied) floor.fp++ }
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
  if (floors) s.floor = floor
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
    ...(s.note ? [`- ${s.note}`] : []),
    `- workflow right ${rate(s.workflow.right, s.n)}; sent as typed ${s.workflow.as_typed} (counted wrong)`,
    `- fine type, per labelled or predicted type: ${routing.join('; ')}`,
    `- ask: precision ${rate(s.ask.tp, s.ask.tp + s.ask.fp)}, recall ${rate(s.ask.tp, s.ask.tp + s.ask.fn)}; slot right when both ask ` +
      (s.ask.slots || !s.ask.tp ? rate(s.ask.slot_right, s.ask.tp) : `not comparable (this arm has no v2 slots; ${s.ask.tp} both ask)`),
    `- risk: high-risk recall ${rate(s.risk.tp, s.risk.tp + s.risk.fn)}, false positives ${frac(s.risk.fp, s.risk.negatives)}`,
    ...(s.floor === undefined ? [] : [`- floor applied (Opus or above on a first turn with Haiku asked for): ` + (typeof s.floor === 'string' ? s.floor
      : `high-risk recall ${rate(s.floor.tp, s.floor.tp + s.floor.fn)}, false positives ${frac(s.floor.fp, s.floor.negatives)}`)]),
    `- second job: precision ${rate(s.second.tp, s.second.tp + s.second.fp)}, recall ${rate(s.second.tp, s.second.tp + s.second.fn)}; relation right ` +
      (s.second.relations || !s.second.tp ? rate(s.second.rel_right, s.second.tp) : `not comparable (this arm gives no relation; ${s.second.tp} both split)`),
    `- continues previous: ${s.continues.n ? `right ${rate(s.continues.right, s.continues.n)}` : 'not measured'}`,
    `- gate passes: ${Object.entries(s.control).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'}`,
    ...(s.live ? [`- latency over the ${s.live.ms.length} rows that made a classifier call (ms): median ${pct(s.live.ms, 0.5) ?? '-'}, ` +
      `90th ${pct(s.live.ms, 0.9) ?? '-'}, 95th ${pct(s.live.ms, 0.95) ?? '-'}; ` +
      `timeout rate ${rate(s.live.timeouts, s.live.ms.length)}`] : []),
    `- cost-weighted workflow confusion (PROPOSED weights): total ${s.weighted.total}, average ${(s.weighted.total / (s.n || 1)).toFixed(2)} per prompt`,
    '',
    `| label \\ predicted | ${cols.join(' | ')} |`,
    `|---|${cols.map(() => '---').join('|')}|`,
    ...WORKFLOWS.map((l) => `| ${l} | ${cols.map((c) => s.weighted.cells[l]?.[c] ?? 0).join(' | ')} |`),
    '',
  ].join('\n')
}

/** Why the floor applied cannot be scored for the free arms, in the four-arm summary. */
const NO_FLOOR = {
  pass: 'not comparable (not routed: every prompt keeps the session\'s model)',
  frozen: 'not comparable (the frozen predictions lack the output kind and the domain the router\'s floor reads)',
}

/** The free arms on the dev set: pass-through, rules-only and v1, both frozen. Also the too-long rows, reported apart.
 *  With `v2` (a live run's summary and its context line), the four-arm summary: the free arms then show the floor line. */
export function freeArms(prompts: EvalPrompt[], v1Rows: Frozen[], rulesRows: Frozen[], v2?: { md: string; context: string }) {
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
  const shown = v2 ? scores.map((s, i) => ({ ...s, floor: i ? NO_FLOOR.frozen : NO_FLOOR.pass })) : scores
  const md = [`# Classifier eval: ${v2 ? 'four arms' : 'free arms'} on the dev set (${labels.length} prompts)`, '',
    `Labels: ${labels.filter((l) => l.risk_high).length} high-risk, ${labels.filter((l) => l.ask).length} asks, ` +
      `${labels.filter((l) => l.second_job).length} second jobs, ${labels.filter((l) => l.continues_previous).length} continue the previous turn.`,
    `Too long for v1's gate (sent as typed by rules-only and v1): ${tooLong.length}, labelled ${byWf.map(([w, n]) => `${w} ${n}`).join(', ') || '-'}.`,
    ...(v2 ? [v2.context] : []), '', ...shown.map(scoreMarkdown), ...(v2 ? [v2.md] : [])].join('\n')
  return { scores, md, tooLong: tooLong.length }
}

// ---- Live arms, with runs ----

/** A live arm: one classifier call for one prompt, made with `o.claude` (Claude Code, wrapped so the call's cost is
 *  logged). It spawns that command itself, with childEnv, and kills it after `o.timeout_ms`. null: no usable answer. */
export type LiveArm = (p: Row, o: { claude: string[]; timeout_ms: number }) => Promise<Pred | null>
/** One row of a live run: ids and predictions only. */
export interface LiveRow { id: string; pred: Pred; outcome: 'ok' | 'timeout' | 'error'; ms: number; cost_usd: number | null }
export interface LiveOptions {
  /** The command that starts Claude Code. Default `claude`. */
  claude?: string[]
  timeout_ms: number
  runs?: number
  /** One line for the summary, under the arm's heading. */
  note?: string
  /** The labels run 1 is scored against. Default: each prompt's own (a dev row); the held-out set passes its task rows'. */
  labels?: Label[]
}

/** One call's command: this file as a wrapper around `claude`. --no-env-file: a .env in the working folder never
 *  reaches the wrapper (and wrap() filters with childEnv as well). */
export const wrapped = (log: string, id: string, claude: string[]) =>
  [process.execPath, '--no-env-file', import.meta.path, '--wrap', log, id, ...claude]

type Logged = { id: string; cost_usd: number | null; is_error: boolean | null }
function loggedCalls(log: string): Logged[] {
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Logged) : []
}

async function liveRow(arm: LiveArm, p: Row, log: string, o: LiveOptions): Promise<LiveRow> {
  const t0 = performance.now()
  const pred = await arm(p, { claude: wrapped(log, p.id, o.claude ?? ['claude']), timeout_ms: o.timeout_ms })
  const ms = Math.round(performance.now() - t0)
  const logged = loggedCalls(log).find((c) => c.id === p.id)
  // No answer (v2: sent as typed after a failed call or an engine error, its floor kept): the wrapper logs a call that
  // finished (an error or an unreadable reply); a killed call logs nothing.
  const failed = !pred || pred.sent_as_typed === 'unsure' || pred.sent_as_typed === 'error'
  const outcome = !failed ? 'ok' : !logged && ms >= o.timeout_ms - 50 ? 'timeout' : 'error'
  return { id: p.id, pred: pred ?? asTyped('no_answer'), outcome, ms, cost_usd: logged?.cost_usd ?? null }
}

/** Refuses a used output folder: an old call log (costs, failures) would mix into the run's rows, and a held-out
 *  report would be overwritten. The held-out CLI checks this before it logs a run. */
export function checkOut(out: string) {
  const old = existsSync(out) ? readdirSync(out).filter((f) => /^((rows|calls).*\.jsonl|heldout\.md)$/.test(f)) : []
  if (old.length) throw new Error(`${out} already holds ${old.length} rows, calls or held-out file(s): use a new --out`)
}

/** A live arm on all prompts, `runs` times, one call at a time, with the stop rules (over all runs). Rows are written
 *  as they finish: run 1 to rows.jsonl and calls.jsonl, run k to rows-r<k>.jsonl and calls-r<k>.jsonl. */
export async function runLive(name: string, arm: LiveArm, prompts: Row[], out: string, o: LiveOptions) {
  checkOut(out)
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
  const labels = (o.labels ?? (prompts as EvalPrompt[]).map(labelOf)).filter((l) => rows.some((r) => r.id === l.id))
  const called = rows.filter((r) => r.pred.sent_as_typed !== 'pass_through')
  const live: Live = { ms: called.map((r) => r.ms), timeouts: called.filter((r) => r.outcome === 'timeout').length }
  const costs = rows.map((r) => r.cost_usd).filter((c): c is number => c !== null)
  const flips = all.length > 1 ? flipRate(all.map((rs) => new Map(rs.map((r) => [r.id, r.pred])))) : null
  const md = scoreMarkdown({ ...score(`${name} (live, run 1)`, labels, new Map(rows.map((r) => [r.id, r.pred])), live), ...(o.note ? { note: o.note } : {}) }) +
    `- answered ${rows.filter((r) => r.outcome === 'ok').length}, timed out ${live.timeouts}, other failure ${rows.filter((r) => r.outcome === 'error').length}\n` +
    `- classifier call limit: ${o.timeout_ms} ms\n` +
    `- cost (run 1): ${costs.length ? `$${costs.reduce((a, b) => a + b, 0).toFixed(4)} over ${costs.length} of ${rows.length} calls (a killed call logs no cost)` : 'not measured'}\n` +
    (flips ? `- flip rate over ${all.length} runs: workflow ${rate(flips.workflow, flips.n)}, ask ${rate(flips.ask, flips.n)}, risk ${rate(flips.risk, flips.n)}\n` : '') +
    (stopped ? `\nStopped after ${all.length} run(s), ${all.at(-1)!.length} of ${prompts.length} rows in the last: ${stopped}.\n` : '')
  writeFileSync(join(out, 'summary.md'), md)
  return { rows, all, flips, stopped, md }
}

// ---- The held-out set (step 6): locked, never tuned on, run once per release ----

/** The held-out rows and their previous turns (git-ignored: both hold prompt text), and the log of its runs. */
export const HELDOUT = join(import.meta.dir, 'set', 'heldout.jsonl')
export const HELDOUT_CONTEXT = join(import.meta.dir, 'set', 'heldout-context.jsonl')
export const HELDOUT_LOG = join(import.meta.dir, 'runs', 'heldout-runs.jsonl')
export const HELDOUT_SETS = ['random', 'ask', 'high_risk', 'control'] as const
/** A held-out row: classifier-only, so no check and no commit. `set` is the set it was drawn for and `found_by` the
 *  signal that found it; v2.control true means not a task (sent as typed), and then the task fields stay empty. */
export interface HeldoutRow extends Row {
  source_session: string; repo: string; occurrence?: number
  set: (typeof HELDOUT_SETS)[number]; found_by: string; blind: boolean; confirmed: boolean
  /** high_risk rows: the position in the seeded order the set was read in (the capped line keeps the first 3 per session). */
  seeded_rank?: number
  task_type: TaskType | null
  v2: { workflow: Workflow | null; ask: { slot: string; question?: string } | null; risk_high: boolean | null
    second_job: { task_type: TaskType; relation: string } | null; continues_previous: boolean | null; control: boolean | null }
}
const isBool = (v: unknown) => typeof v === 'boolean'
const oneOf = (xs: readonly unknown[], v: unknown) => xs.includes(v)
/** The held-out file, checked. A row still to confirm may have empty labels; a confirmed row must have them all. */
export function loadHeldout(path: string): HeldoutRow[] {
  const rows = readJsonl<HeldoutRow>(path)
  const ids = new Set<string>()
  for (const r of rows) {
    const bad = (why: string) => new Error(`held-out row ${r.id ?? '?'}: ${why}`)
    for (const k of ['id', 'text', 'source_session', 'repo', 'found_by'] as const) if (typeof r[k] !== 'string' || !r[k]) throw bad(`missing ${k}`)
    if (!oneOf(HELDOUT_SETS, r.set)) throw bad(`unknown set ${r.set}`)
    if (!isBool(r.blind) || !isBool(r.confirmed)) throw bad('blind and confirmed must be true or false')
    if (r.occurrence !== undefined && !(Number.isInteger(r.occurrence) && r.occurrence >= 0)) throw bad('occurrence must be a whole number')
    if (r.set === 'high_risk' && !(Number.isInteger(r.seeded_rank) && r.seeded_rank! >= 0)) throw bad('a high_risk row needs its seeded_rank')
    if (ids.has(r.id)) throw new Error(`duplicate held-out id ${r.id}`)
    ids.add(r.id)
    // A blind row stays empty until the developer fills and confirms it: no proposal may reach the skims.
    if (r.blind && !r.confirmed && (r.task_type != null || Object.values(r.v2 ?? {}).some((x) => x != null))) throw bad('a blind row has a value before it is confirmed')
    if (!r.confirmed) continue
    const v = r.v2
    if (!v || !isBool(v.control)) throw bad('control must be true or false')
    if (v.control) continue
    if (!oneOf(TASK_TYPES, r.task_type)) throw bad(`unknown task_type ${r.task_type}`)
    if (!oneOf(WORKFLOWS, v.workflow)) throw bad(`unknown workflow ${v.workflow}`)
    if (!isBool(v.risk_high)) throw bad('risk_high must be true or false')
    if (v.ask !== null && typeof v.ask?.slot !== 'string') throw bad('ask must be null or have a slot')
    if (v.second_job !== null && !(oneOf(TASK_TYPES, v.second_job?.task_type) && typeof v.second_job?.relation === 'string')) {
      throw bad('second_job must be null or a task_type and a relation')
    }
    if (v.continues_previous !== null && !isBool(v.continues_previous)) throw bad('continues_previous must be true, false or null')
  }
  return rows
}
/** Refuses the set while any row waits for the developer: the held-out labels are confirmed before any arm sees them. */
export function checkConfirmed(rows: HeldoutRow[]) {
  const open = rows.filter((r) => !r.confirmed).length
  if (open) throw new Error(`${open} of ${rows.length} held-out rows are not confirmed: the developer confirms every row before a held-out run`)
}
/** A confirmed task row's label, as score() reads it. Control rows have none: they are scored by controlCounts(). */
const heldoutLabel = (r: HeldoutRow): Label => ({
  id: r.id, task_type: r.task_type!, workflow: r.v2.workflow!, ask: r.v2.ask ? { slot: r.v2.ask.slot } : null, risk_high: r.v2.risk_high!,
  second_job: r.v2.second_job, continues_previous: r.v2.continues_previous,
})
export const heldoutLabels = (rows: HeldoutRow[]) => rows.filter((r) => !r.v2.control).map(heldoutLabel)
/** Gate passes for a reason other than control: a secret, a paste, a long prompt or an image is sent as typed, but the
 *  gate did not judge it a control message. */
const NOT_CONTROL = new Set<PassReason>(['secret', 'paste', 'too-long', 'image'])
/** The arm sent the row as a control message: a gate pass for a control reason, or (pass-through) everything as typed.
 *  A failed call sent as typed ("unsure", "error") is fail-open, not a control decision. */
export const predictsControl = (p: Pred) => p.sent_as_typed === 'pass_through' && !(p.pass_reason && NOT_CONTROL.has(p.pass_reason))
export function controlCounts(rows: HeldoutRow[], preds: Map<string, Pred>) {
  const c = { tp: 0, fp: 0, fn: 0 }
  for (const r of rows) {
    const p = preds.get(r.id)
    if (!p) throw new Error(`no prediction for ${r.id}`)
    const want = r.v2.control === true, got = predictsControl(p)
    if (want && got) c.tp++; else if (got) c.fp++; else if (want) c.fn++
  }
  return c
}
/** One arm on the held-out set: control over every row reached (a stopped run scores fewer), one line per set (each launch target reads from its own
 *  set), high-risk again with at most 3 rows per session (the first 3 in seeded order), then every metric over all task
 *  rows (`whole`: a live run's own summary of them, with its latency). */
export function heldoutMarkdown(arm: string, rows: HeldoutRow[], preds: Map<string, Pred>, whole?: string): string {
  const control = (c: ReturnType<typeof controlCounts>) => `control precision ${rate(c.tp, c.tp + c.fp)}, recall ${rate(c.tp, c.tp + c.fn)}`
  const line = (name: string, rs: HeldoutRow[]) => {
    const s = score(arm, heldoutLabels(rs), preds)
    const floor = s.floor && typeof s.floor !== 'string' ? `; floor applied recall ${rate(s.floor.tp, s.floor.tp + s.floor.fn)}, false positives ${frac(s.floor.fp, s.floor.negatives)}` : ''
    return `- ${name} (${rs.length} rows, ${s.n} tasks): workflow right ${rate(s.workflow.right, s.n)}; ` +
      `ask precision ${rate(s.ask.tp, s.ask.tp + s.ask.fp)}, recall ${rate(s.ask.tp, s.ask.tp + s.ask.fn)}; ` +
      `high-risk recall ${rate(s.risk.tp, s.risk.tp + s.risk.fn)}, false positives ${frac(s.risk.fp, s.risk.negatives)}${floor}; ${control(controlCounts(rs, preds))}`
  }
  const perSession = new Map<string, number>()
  const capped = rows.filter((r) => r.set === 'high_risk').sort((a, b) => a.seeded_rank! - b.seeded_rank!)
    .filter((r) => perSession.set(r.source_session, (perSession.get(r.source_session) ?? 0) + 1).get(r.source_session)! <= 3)
  const perSet = HELDOUT_SETS.flatMap((set) => [line(set, rows.filter((r) => r.set === set)),
    ...(set === 'high_risk' ? [line('high_risk, at most 3 rows per session', capped)] : [])])
  return [`## ${arm}: control, then per set`, `- control, over every row reached: ${control(controlCounts(rows, preds))}`, ...perSet, '',
    whole ?? scoreMarkdown(score(`${arm}: every task row`, heldoutLabels(rows), preds))].join('\n')
}
/** Appends one run to the held-out run log (ids of nothing: the time, the file's hash, the arms, the output folder) and
 *  says how many runs the log holds, of this file and in all. */
export function logHeldoutRun(log: string, file: string, entry: { arms: string[]; out: string }) {
  const file_hash = textHash(readFileSync(file, 'utf8'))
  const past = existsSync(log) ? readJsonl<{ file_hash: string }>(log) : []
  mkdirSync(dirname(log), { recursive: true })
  appendFileSync(log, JSON.stringify({ at: new Date().toISOString(), file_hash, ...entry }) + '\n')
  return { this_file: past.filter((p) => p.file_hash === file_hash).length + 1, all: past.length + 1 }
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
    // Every printed path is relative to the repo, so the output names no local folder.
    const ROOT = resolve(import.meta.dir, '..')
    const show = (p: string) => relative(ROOT, p)
    const refuse = (why: string) => { console.error(why.replaceAll(ROOT + sep, '')); process.exit(2) }
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
    const heldout = argv.includes('--heldout')
    const out = resolve(arg('--out', join(import.meta.dir, 'runs', `classifier-${heldout ? 'heldout-' : ''}${stamp}`)))
    const v1Path = resolve(arg('--frozen', FROZEN_V1))
    const rulesPath = resolve(arg('--frozen-rules', FROZEN_RULES))
    const ctxPath = resolve(arg('--context', heldout ? HELDOUT_CONTEXT : CONTEXT))
    const ignored = (p: string) => Bun.spawnSync(['git', '-C', ROOT, 'check-ignore', '-q', p]).exitCode === 0
    /** The v2 arm's options, refused before any call: the context file, --runs and --timeout-ms. */
    const v2Options = (): LiveOptions => {
      if (!existsSync(ctxPath)) refuse(`no ${show(ctxPath)}: build it first with --build-context`)
      const runs = Number(arg('--runs', '1'))
      if (!Number.isInteger(runs) || runs < 1) refuse('--runs takes a whole number from 1')
      // Step 5b: a longer limit measures the call's real latency. The pipeline's own limit stays HAIKU_TIMEOUT_MS.
      const timeout_ms = Number(arg('--timeout-ms', String(HAIKU_TIMEOUT_MS)))
      if (!Number.isInteger(timeout_ms) || timeout_ms < 1000 || timeout_ms > 30000) refuse('--timeout-ms takes a whole number from 1000 to 30000')
      return { claude: arg('--claude', 'claude').split(' '), timeout_ms, runs, note: V2_NOTE }
    }
    try {
      // The context holds previous turns: it may live only where git ignores it (the default is under evals/runs/).
      const usesContext = argv.includes('--build-context') || argv.includes('--v2')
      if (usesContext && !ignored(ctxPath)) refuse(`${show(ctxPath)} is not git-ignored: keep the context under evals/runs/`)
      if (heldout) {
        // Step 6: the locked set. Every row confirmed first; every run logged, so "once per release" can be seen.
        if (argv.includes('--build-context')) refuse('the held-out context is built once, with the set (step 6); --build-context is for the dev set')
        const file = resolve(arg('--prompts', HELDOUT))
        const rows = loadHeldout(file)
        checkConfirmed(rows)
        const log = resolve(arg('--log', HELDOUT_LOG))
        if (!ignored(log)) refuse(`${show(log)} is not git-ignored: keep the run log under evals/runs/`)
        const v2 = argv.includes('--v2') ? { o: v2Options(), ctxRows: readJsonl<ContextRow>(ctxPath) } : null
        const arm = v2 ? v2Arm(await loadConfig(), checkContext(rows, v2.ctxRows)) : null
        checkOut(out)   // a refused or reused --out is never logged
        const n = logHeldoutRun(log, file, { arms: ['pass-through', ...(v2 ? ['v2'] : [])], out: show(out) })
        const sets = HELDOUT_SETS.map((s) => `${s} ${rows.filter((r) => r.set === s).length}`).join(', ')
        const parts = [`# Classifier eval: the held-out set (${rows.length} rows: ${sets}; ${rows.filter((r) => r.v2.control).length} control messages)`, '',
          `Held-out run ${n.this_file} of this file (${n.all} in the run log). The held-out set is run once per release.`,
          'rules-only and v1 (frozen): not scored here; their files are frozen on the dev set only (remake them from the git tag classifier-v1).', '',
          heldoutMarkdown('pass-through', rows, new Map(rows.map((r) => [r.id, passThroughArm(r)])))]
        if (v2 && arm) {
          const live = await runLive('v2', arm, rows, out, { ...v2.o, labels: heldoutLabels(rows) })
          // Scored over the rows run 1 reached: a stop rule may end it early (live.md ends with the stopped line).
          const reached = rows.filter((r) => live.rows.some((x) => x.id === r.id))
          parts.push(contextLine(v2.ctxRows), '', heldoutMarkdown('v2 (live, run 1)', reached, new Map(live.rows.map((r) => [r.id, r.pred])), live.md))
        }
        const md = parts.join('\n')
        mkdirSync(out, { recursive: true })
        writeFileSync(join(out, 'heldout.md'), md)
        console.log(`${md}\n-> ${show(join(out, 'heldout.md'))}`)
        process.exit(0)
      }
      const prompts = loadPrompts(arg('--prompts', join(import.meta.dir, 'prompts.jsonl')))
      if (argv.includes('--build-context')) {
        // Built once: a later run uses this same context or refuses (checkContext).
        if (existsSync(ctxPath)) refuse(`${show(ctxPath)} exists: runs must share one context; remove it only to start over`)
        const rows = buildContext(prompts)
        mkdirSync(dirname(ctxPath), { recursive: true })
        writeFileSync(ctxPath, rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
        console.log(`${contextLine(rows)}\n-> ${show(ctxPath)}`)
        process.exit(0)
      }
      for (const f of [v1Path, rulesPath]) if (!existsSync(f)) refuse(`no ${show(f)}: remake it from the git tag classifier-v1`)
      const [v1Rows, rulesRows] = [readFrozen(v1Path), readFrozen(rulesPath)]
      let { md } = freeArms(prompts, v1Rows, rulesRows)   // also checks both frozen files before any paid call
      if (argv.includes('--v2')) {
        const o = v2Options()
        const ctxRows = readJsonl<ContextRow>(ctxPath)
        const arm = v2Arm(await loadConfig(), checkContext(prompts, ctxRows))
        const live = await runLive('v2', arm, prompts, out, o)
        md = freeArms(prompts, v1Rows, rulesRows, { md: live.md, context: contextLine(ctxRows) }).md
        writeFileSync(join(out, 'combined.md'), md)
        console.log(`${md}\n-> ${show(join(out, 'combined.md'))}`)
      } else {
        mkdirSync(out, { recursive: true })
        writeFileSync(join(out, 'summary.md'), md)
        console.log(`${md}\n-> ${show(join(out, 'summary.md'))}`)
      }
    } catch (e) { refuse(String((e as Error).message)) }
  }
}
