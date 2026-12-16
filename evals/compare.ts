// The Phase 1 comparison (evals/CONTRACT.md, "The Phase 1 gate"): two plain passes against two rewritten passes.
//   bun run evals/compare.ts --plain <p1> <p2> --rewritten <r1> <r2> [--prompts evals/prompts.jsonl] [--out <dir>]
//   bun run evals/compare.ts --noise <passA> <passB> [--prompts evals/prompts.jsonl]   one arm's run-to-run half-width
// Reads run folders only; starts nothing. Within an arm the folders must combine under replay.ts --summarize (so
// harness_hash is compared there); across arms, ACROSS must match. Printed output holds ids and numbers only; the
// per-prompt lines go to <out>/paired.tsv, under the git-ignored evals/runs/ by default.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { armOf, loadPrompts, median, NOT_RUN, pct, summarizeDirs, type DecisionRecord, type RunRow } from './replay.ts'

/** t(0.975, df). df 1 to 30: prompt-enhancer/evals/fair.py's T975. Above that fair.py uses 1.96; here the
 *  Cornish-Fisher series in z gives the real quantile (1.998 at df 64, within 1e-4), which the lead's ±0.076 over 65
 *  prompts uses. */
const T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
  2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042]
export function t975(df: number): number {
  if (df <= T975.length) return T975[df - 1]!
  const z = 1.959964, v = df
  return z + (z ** 3 + z) / (4 * v) + (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * v ** 2) +
    (3 * z ** 7 + 19 * z ** 5 + 17 * z ** 3 - 15 * z) / (384 * v ** 3)
}

const sd = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0
}

export interface Paired { n: number; mean: number; lo: number; hi: number; wins: number; ties: number; losses: number }
/** Ported from prompt-enhancer/evals/fair.py paired(): the mean of per-prompt differences with a paired-t 95% range,
 *  and wins, ties and losses. Its sign-test p is left out: the contract does not use it. */
export function paired(diffs: number[]): Paired {
  const n = diffs.length
  const mean = n ? diffs.reduce((a, b) => a + b, 0) / n : NaN
  const half = n > 1 ? t975(n - 1) * sd(diffs) / Math.sqrt(n) : Infinity
  return { n, mean, lo: mean - half, hi: mean + half, wins: diffs.filter((d) => d > 1e-9).length,
    ties: diffs.filter((d) => Math.abs(d) <= 1e-9).length, losses: diffs.filter((d) => d < -1e-9).length }
}

/** A run that counts: it ran (not budget, limit, api_error, setup_error or interrupted) and its check is not flaky. */
const valid = (r: RunRow) => !NOT_RUN.includes(r.status) && !r.check_flaky
/** Mean success over a prompt's valid runs in one set of rows, by id. */
function means(rows: RunRow[]): Map<string, { mean: number; runs: number }> {
  const by = new Map<string, boolean[]>()
  for (const r of rows.filter(valid)) by.set(r.id, [...(by.get(r.id) ?? []), r.success])
  return new Map([...by].map(([id, s]) => [id, { mean: s.filter(Boolean).length / s.length, runs: s.length }]))
}

/** The half-width that run-to-run noise alone gives a paired Δ over these ids, from two passes of one arm (lead's
 *  formula, P1-7): t(0.975, n−1) × sd(pass B − pass A) / √2 / √n. Only ids with a valid run in both passes count. */
export function noiseBound(passA: RunRow[], passB: RunRow[], ids: string[]) {
  const a = means(passA), b = means(passB)
  const d = ids.filter((id) => a.has(id) && b.has(id)).map((id) => b.get(id)!.mean - a.get(id)!.mean)
  const n = d.length
  return { n, sd: sd(d), flips: d.filter((x) => x !== 0).length, half: n > 1 ? t975(n - 1) * sd(d) / Math.SQRT2 / Math.sqrt(n) : Infinity }
}

const rowsOf = (dir: string) => readFileSync(join(dir, 'runs.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as RunRow)
const metaOf = (dir: string) => JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf8'))
/** Must match across arms (evals/CONTRACT.md, "What is compared"). harness_hash is compared within an arm only. */
export const ACROSS = ['model', 'effort', 'claude_version', 'args', 'jobs', 'prompts_hash', 'cases_hash'] as const

/** One arm's passes, checked as --summarize checks them, with their run numbers kept apart. */
function loadArm(dirs: string[], arm: 'plain' | 'rewritten') {
  if (dirs.length < 1) throw new Error(`no ${arm} folders`)
  summarizeDirs(dirs)   // throws on anything that keeps these passes from combining: harness, versions, arm, ids
  const meta = metaOf(dirs[0]!)
  if (armOf(meta) !== arm) throw new Error(`${dirs[0]} is a ${armOf(meta)} pass, given as ${arm}`)
  let offset = 0
  const rows = dirs.flatMap((d) => {
    const own = rowsOf(d).map((r) => ({ ...r, run: r.run + offset }))
    offset = Math.max(offset, ...own.map((r) => r.run))
    return own
  })
  const decisions = arm === 'rewritten' ? dirs.flatMap((d) => {
    try { return readFileSync(join(d, 'decisions.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as DecisionRecord) }
    catch { throw new Error(`${join(d, 'decisions.jsonl')} is missing`) }
  }) : []
  return { meta, rows, decisions }
}

export const BRIEF_MEDIAN = 1200, BRIEF_MAX = 4000, RULES_P95_MS = 50, TIMEOUT_SHARE = 0.05
/** Part A from the rewritten arm's decision records. A brief is a text the rewriter wrote (reason facts or brief);
 *  with every workflow on "pass" there are none, and the line says so. */
export function partA(recs: DecisionRecord[]) {
  const rules = recs.map((r) => r.rules_ms).filter((x): x is number => typeof x === 'number')
  const calls = recs.filter((r) => r.classifier_call)
  const out = (o: string) => calls.filter((r) => r.classifier_call!.outcome === o).length
  const briefs = recs.filter((r) => r.reason === 'facts' || r.reason === 'brief').map((r) => r.sent_chars)
  const fallbacks = recs.filter((r) => ['unsure', 'unknown', 'brief too long', 'rewrite refused', 'error'].includes(r.reason)).length
  const p95 = pct(rules, 0.95), share = calls.length ? out('timeout') / calls.length : null
  const bMed = median(briefs), bMax = briefs.length ? Math.max(...briefs) : null
  const met = { rules: p95 !== null && p95 < RULES_P95_MS, timeouts: share !== null && share <= TIMEOUT_SHARE,
    briefs: !briefs.length || (bMed! <= BRIEF_MEDIAN && bMax! <= BRIEF_MAX) }
  const sent = recs.map((r) => r.sent_chars)
  return { records: recs.length, rules_n: rules.length, rules_p95_ms: p95, classified: calls.length, timeouts: out('timeout'),
    errors: out('error'), invalid: out('invalid'), timeout_share: share, fallbacks, briefs: briefs.length, brief_median: bMed,
    brief_max: bMax, sent_median: median(sent), sent_max: sent.length ? Math.max(...sent) : null,
    pass: met.rules && met.timeouts && met.briefs, met }
}

export type Outcome = 'BEATS' | 'CLEARLY WORSE' | 'NOT PROVEN'
/** evals/CONTRACT.md Part B outcomes, in decide_rewrite()'s order: worse first. */
export function outcome(g: { bf: Paired; bug: Paired; feat: Paired; all: Paired }, cost: { plain: number | null; rewritten: number | null }): Outcome {
  const worse = (p: Paired) => p.n > 0 && p.mean <= -0.05 && p.hi < 0
  if (worse(g.bf) || worse(g.all)) return 'CLEARLY WORSE'
  const cheap = cost.plain !== null && cost.rewritten !== null && cost.rewritten <= 1.10 * cost.plain
  if (g.bf.mean >= 0.10 && g.bf.lo > 0 && g.bug.mean >= 0 && g.feat.mean >= 0 && g.all.mean >= 0 && cheap) return 'BEATS'
  return 'NOT PROVEN'
}

const BF = ['bug_fix', 'feature']
/** Cost per completed task over valid runs of these ids, Wingman's own calls included. */
function costPerCompleted(rows: RunRow[], ids: Set<string>) {
  const rs = rows.filter((r) => valid(r) && ids.has(r.id))
  const passed = rs.filter((r) => r.success).length
  return { runs: rs.length, passed, usd: passed ? rs.reduce((a, r) => a + r.total_cost_usd + (r.wingman_cost_usd ?? 0), 0) / passed : null }
}

export function compareArms(plainDirs: string[], rewrittenDirs: string[], promptsPath: string) {
  const P = loadArm(plainDirs, 'plain'), R = loadArm(rewrittenDirs, 'rewritten')
  for (const k of ACROSS) {
    if (JSON.stringify(P.meta[k]) !== JSON.stringify(R.meta[k])) throw new Error(`${k} differs between the arms: ${plainDirs[0]} and ${rewrittenDirs[0]}`)
  }
  const pIds = new Set(P.rows.map((r) => r.id)), rIds = new Set(R.rows.map((r) => r.id))
  const odd = [...pIds].filter((id) => !rIds.has(id)).concat([...rIds].filter((id) => !pIds.has(id)))
  if (odd.length) throw new Error(`row ids differ between the arms: ${odd.length} (${odd.slice(0, 5).join(', ')})`)
  const type = new Map(loadPrompts(promptsPath).map((p) => [p.id, p.task_type as string]))   // current labels, by id
  const unknown = [...pIds].filter((id) => !type.has(id))
  if (unknown.length) throw new Error(`ids not in ${promptsPath}: ${unknown.slice(0, 5).join(', ')}`)

  const pm = means(P.rows), rm = means(R.rows)
  const excluded: string[] = [], dropped: string[] = []
  const lines: { id: string; type: string; plain: number; rewritten: number; diff: number; runs: [number, number] }[] = []
  for (const id of [...pIds].sort()) {
    const p = pm.get(id), r = rm.get(id)
    if (!p || !r || p.runs < 2 || r.runs < 2) { excluded.push(`${id} (valid runs: plain ${p?.runs ?? 0}, rewritten ${r?.runs ?? 0})`); continue }
    if (p.mean === 0 && r.mean === 0) { dropped.push(id); continue }
    lines.push({ id, type: type.get(id)!, plain: p.mean, rewritten: r.mean, diff: r.mean - p.mean, runs: [p.runs, r.runs] })
  }
  const over = (f: (t: string) => boolean) => paired(lines.filter((l) => f(l.type)).map((l) => l.diff))
  const groups = { bf: over((t) => BF.includes(t)), bug: over((t) => t === 'bug_fix'), feat: over((t) => t === 'feature'), all: over(() => true) }
  const byType = Object.fromEntries([...new Set(lines.map((l) => l.type))].sort().map((t) => [t, over((x) => x === t)]))
  const bfIds = new Set([...pIds].filter((id) => BF.includes(type.get(id)!))), allIds = new Set(pIds)
  const cost = { bf: { plain: costPerCompleted(P.rows, bfIds), rewritten: costPerCompleted(R.rows, bfIds) },
    all: { plain: costPerCompleted(P.rows, allIds), rewritten: costPerCompleted(R.rows, allIds) } }
  const a = partA(R.decisions)
  const b = outcome(groups, { plain: cost.bf.plain.usd, rewritten: cost.bf.rewritten.usd })
  const side = [...new Set(R.decisions.filter((d) => d.side || d.added.some((t) => t === 'delegate' || t === 'side_job')).map((d) => d.id))].sort()
  const passThrough = [...new Set(R.decisions.filter((d) => d.pass_through).map((d) => d.id))].length
  return { harness: { plain: P.meta.harness_hash, rewritten: R.meta.harness_hash }, groups, byType, cost, partA: a, outcome: b,
    gate: a.pass && b === 'BEATS', excluded, dropped, lines, side, passThrough,
    replies: { gate: R.rows.filter((r) => r.replied_gate).length, plain_main: P.rows.filter((r) => r.replied_main).length,
      rewritten_main: R.rows.filter((r) => r.replied_main).length } }
}

const f = (x: number | null | undefined, d = 3) => (x === null || x === undefined || !Number.isFinite(x) ? '-' : x.toFixed(d))
const line = (name: string, p: Paired) => `| ${name} | ${p.n} | ${f(p.mean)} | ${f(p.lo)} to ${f(p.hi)} | ${p.wins}/${p.ties}/${p.losses} |`

export function report(c: ReturnType<typeof compareArms>): string {
  const a = c.partA
  return [
    `harness_hash: plain ${c.harness.plain}, rewritten ${c.harness.rewritten}` +
      (c.harness.plain === c.harness.rewritten ? '' : ' (differ: the lead reads the replay.ts diff, CONTRACT "Harness changed between arms")'),
    '', '## Part B: success (Δ = rewritten − plain, per-prompt mean over valid runs)', '',
    '| prompts | n | Δ | 95% range | wins/ties/losses |', '|---|---|---|---|---|',
    line('bug_fix + feature', c.groups.bf), line('bug_fix', c.groups.bug), line('feature', c.groups.feat), line('all', c.groups.all),
    ...Object.entries(c.byType).map(([t, p]) => line(t, p)), '',
    `Cost per completed task, bug_fix + feature: plain ${f(c.cost.bf.plain.usd)} (${c.cost.bf.plain.passed}/${c.cost.bf.plain.runs} runs passed), ` +
      `rewritten ${f(c.cost.bf.rewritten.usd)} (${c.cost.bf.rewritten.passed}/${c.cost.bf.rewritten.runs}); limit 1.10 × plain = ${f(c.cost.bf.plain.usd === null ? null : 1.1 * c.cost.bf.plain.usd)}`,
    `Cost per completed task, all: plain ${f(c.cost.all.plain.usd)} (${c.cost.all.plain.passed}/${c.cost.all.plain.runs}), ` +
      `rewritten ${f(c.cost.all.rewritten.usd)} (${c.cost.all.rewritten.passed}/${c.cost.all.rewritten.runs})`,
    `Excluded, under 2 valid runs in an arm: ${c.excluded.length}${c.excluded.length ? `: ${c.excluded.join(', ')}` : ''}`,
    `Dropped, failed every run in both arms: ${c.dropped.length}${c.dropped.length ? `: ${c.dropped.join(', ')}` : ''}`,
    `Replies: Wingman's question answered in ${c.replies.gate} rewritten runs; a main-session question answered in ${c.replies.plain_main} plain and ${c.replies.rewritten_main} rewritten runs`,
    `Rewritten runs passed through as typed: ${c.passThrough} prompts; side route or delegate/side_job line: ${c.side.length}${c.side.length ? `: ${c.side.join(', ')}` : ''}`,
    '', `**Part B outcome: ${c.outcome}**`, '',
    '## Part A: budgets (rewritten decision records)', '',
    `- gate and rules p95: ${f(a.rules_p95_ms, 1)} ms over ${a.rules_n} records (under ${RULES_P95_MS}): ${a.met.rules ? 'met' : 'NOT met'}`,
    `- classifier timeouts: ${a.timeouts}/${a.classified} classified (${f(a.timeout_share === null ? null : 100 * a.timeout_share, 1)}%, at most ${100 * TIMEOUT_SHARE}%): ` +
      `${a.met.timeouts ? 'met' : 'NOT met'}; errors ${a.errors}, invalid ${a.invalid}, fallbacks ${a.fallbacks}`,
    `- brief size: ${a.briefs ? `median ${a.brief_median}, max ${a.brief_max} chars over ${a.briefs} briefs (median ≤ ${BRIEF_MEDIAN}, none over ${BRIEF_MAX})` :
      'no brief written (no row had reason facts or brief)'}: ${a.met.briefs ? 'met' : 'NOT met'}; sent text over all ${a.records} records: median ${a.sent_median}, max ${a.sent_max} chars`,
    '', `**Part A: ${a.pass ? 'PASS' : 'FAIL'}**`, '', `**Phase 1 gate: ${c.gate ? 'PASS' : 'FAIL'}** (Part A and Part B BEATS both needed)`, '',
  ].join('\n')
}

function args(argv: string[], flag: string): string[] {
  const i = argv.indexOf(flag)
  if (i < 0) return []
  const out: string[] = []
  for (let j = i + 1; j < argv.length && !argv[j]!.startsWith('--'); j++) out.push(argv[j]!)
  return out
}

/** Exit codes: 0 done, 2 bad arguments or folders that cannot be compared. */
export function main(argv: string[]): number {
  const promptsPath = args(argv, '--prompts')[0] ?? join(import.meta.dir, 'prompts.jsonl')
  try {
    if (argv.includes('--noise')) {
      const [a, b] = args(argv, '--noise')
      if (!a || !b) { console.error('--noise needs two pass folders'); return 2 }
      summarizeDirs([a, b])   // two passes of one arm that combine
      const type = new Map(loadPrompts(promptsPath).map((p) => [p.id, p.task_type as string]))
      const A = rowsOf(a), B = rowsOf(b), ids = [...new Set(A.map((r) => r.id))]
      for (const [name, set] of [['bug_fix + feature', ids.filter((id) => BF.includes(type.get(id) ?? ''))], ['all', ids]] as const) {
        const n = noiseBound(A, B, set)
        console.log(`${name}: n ${n.n}, sd ${f(n.sd)}, ${n.flips} of ${n.n} flipped, noise half-width ±${f(n.half)}`)
      }
      return 0
    }
    const plain = args(argv, '--plain'), rewritten = args(argv, '--rewritten')
    if (!plain.length || !rewritten.length) { console.error('usage: --plain <p1> <p2> --rewritten <r1> <r2> [--prompts f] [--out dir], or --noise <a> <b>'); return 2 }
    const c = compareArms(plain, rewritten, promptsPath)
    const out = resolve(args(argv, '--out')[0] ?? join(import.meta.dir, 'runs', `compare-${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')}`))
    mkdirSync(out, { recursive: true })
    const md = report(c)
    writeFileSync(join(out, 'compare.md'), md)
    writeFileSync(join(out, 'paired.tsv'), ['id\ttask_type\tplain\trewritten\tdiff\tplain_runs\trewritten_runs',
      ...c.lines.map((l) => [l.id, l.type, f(l.plain), f(l.rewritten), f(l.diff), ...l.runs].join('\t'))].join('\n') + '\n')
    console.log(`${md}\n-> ${join(out, 'compare.md')}, per prompt: ${join(out, 'paired.tsv')}`)
    return 0
  } catch (e) {
    console.error(`compare: ${(e as Error).message}`)
    return 2
  }
}

if (import.meta.main) process.exit(main(Bun.argv.slice(2)))
