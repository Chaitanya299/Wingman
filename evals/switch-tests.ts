// P0-5, the switch tests (plan/12 "Switch cost: measure it", plan/08 "What a switch costs"):
//   (a) what one uncached re-read costs on Opus, Sonnet and Haiku; (b) Opus, then Sonnet, then Opus again: does the
//   second Opus turn read from cache. (c), whether reasoning carries over a switch, was dropped (developer, 13 December):
//   Opus 5.5's safeguards refused its question as a request for internal reasoning. Every turn is a neutral one-word reply.
//   bun run evals/switch-tests.ts --estimate              the plan: turns, models, expected API-equivalent cost and time; runs nothing
//   bun run evals/switch-tests.ts --max-cost-usd 10       the live run on the plan sign-in (only when the lead says go)
// Options: --claude "<command>" (default claude; the tests pass a fake)  --repo ~/jarvis  --worktree ~/jarvis-worktrees/p05-switch
//          --out evals/runs/switch-tests-<stamp>  --doc-tokens 100000  --return-after-s 360
// One made-up conversation per session: a generated lighthouse logbook (nothing from evals/ or the developer's
// transcripts), run turn by turn through drivers/headless.ts runTurn(): -p, --resume across models, stream-json.
// Isolation as replay.ts where it applies: project settings only, no MCP, replay's deny list plus every built-in tool
// (each turn is then one request, so its usage is one read of the conversation), auto memory off. Session persistence
// stays on, so --resume works: the made-up conversation is saved under ~/.claude/projects/<worktree path, dashed>.
// Plan usage: `/usage` is sent as a prompt in a separate run (no session saved) at the start and after every turn; the
// Agent SDK docs say its output then arrives as an assistant message, the headless docs don't list it for -p, so the
// run finds out. Each turn's rate_limit_event (5-hour and 7-day utilization) is recorded too.
// Output (the answers and token counts) goes to evals/runs/, which is git-ignored.
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { runTurn } from '../drivers/headless.ts'
import type { ModelUsage, TurnRequest } from '../engine/types.ts'
import { addWorktree, claudeCommand, claudeVersion, DISALLOWED_TOOLS, EFFORT, exitCleanlyOnSignals, JARVIS, mainModels, removeWorktree,
  rowSettings, runEnv } from './replay.ts'

export const MODELS = { opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5' } as const
export type Model = keyof typeof MODELS
/** The 14 built-in tools that act inside a run, as the P0-4 smoke run's init event listed them (replay.ts OUTSIDE_TOOLS
 *  has the rest). Denied here too: the conversation needs no tool, and a tool call would add requests to a turn. A
 *  denied tool leaves the init event's list (smoke-p04b: WebFetch and WebSearch denied, not listed), so the run stops
 *  if that list is not empty. Glob and Grep are listed only once Bash is denied (live run, 13 December, Claude Code
 *  2.1.337: the start probe listed just those two), so they are denied too. */
const INSIDE_TOOLS = ['Bash', 'Read', 'Edit', 'Write', 'NotebookEdit', 'Task', 'ToolSearch', 'Skill', 'TaskStop', 'Monitor',
  'ListAgents', 'CronList', 'McpTaskCheck', 'ReportFindings', 'Glob', 'Grep']
export const DENY = [...DISALLOWED_TOOLS, ...INSIDE_TOOLS]

// ---- The conversation ----
type Kind = 'seed' | 'reply'
/** A step: a seed turn (the logbook, one-word reply), or a neutral question about the logbook with a one-word answer. */
export interface Step { id: string; session: 'A' | 'B'; tier: Model; kind: Kind; ask?: string; what: string }
const BUILDING = 'What kind of building does the logbook describe? Reply with exactly one word.'
export const STEPS: Step[] = [
  { id: 'A1', session: 'A', tier: 'opus', kind: 'seed', what: 'first read on Opus' },
  { id: 'A2', session: 'A', tier: 'opus', kind: 'reply', ask: BUILDING, what: 'stay on Opus: warm cache (the control)' },
  { id: 'A3', session: 'A', tier: 'sonnet', kind: 'reply', ask: 'What weather does the logbook count in days? Reply with exactly one word.', what: '(a) uncached re-read on Sonnet' },
  { id: 'A4', session: 'A', tier: 'opus', kind: 'reply', ask: 'Which word ends every station name in the logbook? Reply with exactly one word.', what: '(b) back to Opus after the wait' },
  { id: 'A5', session: 'A', tier: 'haiku', kind: 'reply', ask: 'What does the logbook say was cracked? Reply with exactly one word.', what: '(a) uncached re-read on Haiku' },
  { id: 'B1', session: 'B', tier: 'haiku', kind: 'seed', what: 'a second conversation, same size, started on Haiku (cheap)' },
  { id: 'B2', session: 'B', tier: 'opus', kind: 'reply', ask: BUILDING, what: '(a) uncached re-read on Opus' },
]

/** Characters per token for the logbook, measured on the first live run (13 December): A1's prompt was 163,599 tokens
 *  with a 300,045-character logbook, which is 2.1 if the rest is BASE_TOKENS_GUESS. */
const CHARS_PER_TOKEN = 2.1
/** A made-up logbook of about `tokens` tokens. Same text every run (mulberry32, fixed seed); the run line makes each
 *  conversation's prefix new, so no cache from an earlier run or the other session can serve it. */
export function logbook(tokens: number): { text: string; rows: number } {
  let s = 0x5eed
  const rnd = () => {
    s = (s + 0x6d2b79f5) | 0
    let t = Math.imul(s ^ (s >>> 15), 1 | s)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
  const SYL = ['var', 'os', 'tel', 'kin', 'dra', 'mo', 'lun', 'pe', 'sar', 'qui', 'bel', 'tor', 'ann', 'ves', 'rho', 'gal']
  const NOTES = ['gull nests on the gallery', 'lens cleaned twice', 'relief boat late', 'fog bell cracked', 'oil store resealed', 'quiet season']
  const pick = <T>(a: readonly T[]) => a[Math.floor(rnd() * a.length)]!
  const name = (n: number) => { const w = Array.from({ length: n }, () => pick(SYL)).join(''); return w[0]!.toUpperCase() + w.slice(1) }
  const num = () => 1000 + Math.floor(rnd() * 9000)
  const lines: string[] = []
  for (let chars = 0; chars < tokens * CHARS_PER_TOKEN;) {
    const l = `S${String(lines.length + 1).padStart(5, '0')} | ${name(3)} Point | keeper ${name(2)} ${name(3)} | lamp hours ${num()} | ` +
      `fog days ${Math.floor(rnd() * 200)} | crate ${name(1).toUpperCase()}-${num()} | ${pick(NOTES)}`
    lines.push(l)
    chars += l.length + 1
  }
  return { text: lines.join('\n'), rows: lines.length }
}

const seedText = (run: string, doc: { text: string; rows: number }, task: string) =>
  `Run ${run}. This is a made-up conversation for measuring prompt caching across model switches; it is not about this ` +
  `project. Do not use any tools: answer from the messages only.\n\nBelow is a fictional logbook of ${doc.rows} lighthouse ` +
  `stations. Later messages may refer to it.\n\n${doc.text}\n\n${task}`
export const promptFor = (s: Step, run: string, doc: { text: string; rows: number }): string =>
  s.kind === 'seed' ? seedText(`${run}-${s.session}`, doc, 'Your task in this reply: reply with exactly one word: READY') : s.ask!

// ---- Cost estimate (also the cap check before each turn) ----
/** Listed prices, $ per million tokens (plan/08 "Tiers"; Haiku's input is "from $0.10"). */
const PRICE: Record<Model, { in: number; out: number }> = { opus: { in: 4, out: 20 }, sonnet: { in: 2, out: 10 }, haiku: { in: 0.1, out: 0.5 } }
/** Cache write with the one-hour TTL (the main conversation's default on a plan, prompt-caching docs) and cache read,
 *  as multiples of the input price. */
const WRITE_1H = 2, READ = 0.1
/** System prompt, tool list and Jarvis's CLAUDE.md. ponytail: a guess for --estimate; the live run measures it. */
export const BASE_TOKENS_GUESS = 20_000
const OUT_GUESS: Record<Kind, number> = { seed: 500, reply: 500 }   // thinking counts as output (A1 live: 150, 146 thinking)
const EXPECT_WARM = new Set(['A2', 'A4'])
export const stepCost = (tier: Model, prompt: number, warm: boolean, out: number) =>
  (prompt * PRICE[tier].in * (warm ? READ : WRITE_1H) + out * PRICE[tier].out) / 1e6

export function estimateMarkdown(docTokens: number, returnAfterS: number): string {
  const prompt = BASE_TOKENS_GUESS + docTokens
  const rows = STEPS.map((s) => ({ s, warm: EXPECT_WARM.has(s.id), usd: stepCost(s.tier, prompt, EXPECT_WARM.has(s.id), OUT_GUESS[s.kind]),
    worst: stepCost(s.tier, prompt, false, OUT_GUESS[s.kind]) }))
  const sum = (k: 'usd' | 'worst') => rows.reduce((a, r) => a + r[k], 0)
  const probes = STEPS.length + 1
  // ponytail: about 1 min a cold turn (start-up, prefill of the whole prompt, thinking), 0.5 min a warm one, 6 s a probe.
  const minutes = rows.reduce((a, r) => a + (r.warm ? 0.5 : 1), 0) + probes * 0.1 + returnAfterS / 60
  return [
    `Switch-test plan: ${STEPS.length} model turns in 2 sessions, plus up to ${probes} /usage probes (a local command; expected to make no model call).`,
    `Prompt per turn: about ${prompt.toLocaleString('en-US')} tokens (${BASE_TOKENS_GUESS.toLocaleString('en-US')} system prompt and tools, guessed, plus a ${docTokens.toLocaleString('en-US')}-token logbook).`,
    '', '| step | model | cache expected | API-equivalent cost | if the cache misses | what it measures |', '| --- | --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.s.id} | ${MODELS[r.s.tier]} | ${r.warm ? 'read' : 'write'} | $${r.usd.toFixed(2)} | $${r.worst.toFixed(2)} | ${r.s.what} |`),
    '', `Expected total: $${sum('usd').toFixed(2)}; every cache missing: $${sum('worst').toFixed(2)}.`,
    `Turns: Opus ${STEPS.filter((s) => s.tier === 'opus').length}, Sonnet ${STEPS.filter((s) => s.tier === 'sonnet').length}, Haiku ${STEPS.filter((s) => s.tier === 'haiku').length}. Time: about ${Math.round(minutes)} min, ${Math.round(returnAfterS / 60)} of them waiting before A4.`,
    'Prices: plan/08 list prices; cache write at 2x input (one-hour TTL), read at 0.1x.',
  ].join('\n')
}

// ---- Reading a turn ----
export interface Tokens { input: number; output: number; cache_read: number; cache_write: number; thinking: number; cost: number }
const tokens = (u: Partial<ModelUsage> | undefined): Tokens => ({ input: u?.inputTokens ?? 0, output: u?.outputTokens ?? 0,
  cache_read: u?.cacheReadInputTokens ?? 0, cache_write: u?.cacheCreationInputTokens ?? 0, thinking: u?.thinkingTokens ?? 0, cost: u?.costUSD ?? 0 })
const ZERO = tokens(undefined)

/** This turn's tokens per model. `modelUsage` is the session's so far on --resume (verified-flags, smoke run of 5 Dec
 *  2026), so a turn is the difference. ponytail: a count that went down means per-run counts; then they are taken as they are. */
export function usageDelta(prev: Record<string, ModelUsage>, cur: Record<string, ModelUsage>): Record<string, Tokens> {
  const out: Record<string, Tokens> = {}
  for (const [m, u] of Object.entries(cur)) {
    const c = tokens(u), p = tokens(prev[m])
    const keys = Object.keys(c) as (keyof Tokens)[]
    const d = keys.every((k) => c[k] >= p[k]) ? (Object.fromEntries(keys.map((k) => [k, c[k] - p[k]])) as unknown as Tokens) : c
    if (keys.some((k) => d[k] > 0)) out[m] = d
  }
  return out
}

export interface PlanReading { five_hour?: number; seven_day?: number }
/** Plan utilization (0 to 1) from the turn's last rate_limit_event. `unifiedWindows` is what this repo's stream logs
 *  show (not in the docs); the documented field is `utilization` with `rateLimitType`. */
export function planReading(events: any[]): PlanReading | null {
  const i = [...events].reverse().find((e) => e?.type === 'rate_limit_event')?.rate_limit_info
  if (!i) return null
  const w = i.unifiedWindows ?? {}
  const at = (k: string): number | undefined => w[k]?.utilization ?? (i.rateLimitType === k ? i.utilization : undefined)
  return { five_hour: at('five_hour'), seven_day: at('seven_day') }
}

/** Lines of `/usage` output that carry a percentage (the plan bars). */
export const usageLines = (text: string) =>
  text.split('\n').map((l) => l.trim()).filter((l) => /\d\s*%/.test(l)).slice(0, 12).map((l) => l.slice(0, 160))

export function readTurn(events: any[], prevMU: Record<string, ModelUsage>) {
  const result = [...events].reverse().find((e) => e?.type === 'result')
  const init = events.find((e) => e?.type === 'system' && e.subtype === 'init')
  const model: string | null = init?.model ?? null   // the model asked for; a fallback shows only in main_models
  const mu: Record<string, ModelUsage> = result?.modelUsage ?? {}
  const delta = usageDelta(prevMU, mu)
  const key = model && Object.keys(delta).find((m) => m === model || m.startsWith(model))   // e.g. a "[1m]" suffix
  const main = (key ? delta[key] : undefined) ?? ZERO
  const messages = events.filter((e) => e?.type === 'assistant' && !e.parent_tool_use_id)
  const blocks: any[] = messages.flatMap((e) => e.message?.content ?? [])
  const thinking = blocks.filter((b) => b?.type === 'thinking' || b?.type === 'redacted_thinking')
  const cc = result?.usage?.cache_creation
  return {
    model, main, model_usage: mu,
    main_models: mainModels(events),   // each main-thread message's model
    tools: (init?.tools ?? []) as string[],
    num_turns: Number(result?.num_turns ?? 0),
    requests: new Set(messages.map((e) => e.message?.id)).size,   // one API response per message id, this run only
    prompt_tokens: main.input + main.cache_read + main.cache_write,
    cost_usd: Object.values(delta).reduce((a, d) => a + d.cost, 0),
    others: Object.fromEntries(Object.entries(delta).filter(([m]) => m !== key)),
    cache_write_5m: (cc?.ephemeral_5m_input_tokens ?? null) as number | null,
    cache_write_1h: (cc?.ephemeral_1h_input_tokens ?? null) as number | null,
    raw_usage: result?.usage ?? null,
    thinking_blocks: thinking.length,
    answer: String(result?.result ?? blocks.filter((b) => b?.type === 'text').map((b) => b.text).join('\n')).trim(),
    plan: planReading(events),
    version: (init?.claude_code_version ?? null) as string | null,
  }
}

// ---- The run ----
export type Row = Omit<ReturnType<typeof readTurn>, 'model_usage'> & {
  id: string; session: string; tier: Model; ok: boolean; error?: string; session_id: string | null
  started_at: string; since_same_model_ms: number | null; startup_ms: number | null; duration_ms: number | null
  est_tokens: number; est_usd: number   // the prompt size and worst-case cost the cap check assumed before the turn
}
export interface Probe { after: string; at: string; ok: boolean; lines: string[]; reached_model: boolean; stale: boolean; cost_usd: number; tools: string[] }
const PROBE_BUDGET_USD = 0.05
export interface RunResult { rows: Row[]; probes: Probe[]; spent: number; stopped: string | null; run: string; doc_rows: number }
export interface RunOpts { claude: string[]; cwd: string; capUsd: number; docTokens: number; returnAfterS: number; deny: string[]; settings: string; env: Record<string, string> }

const failure = (e: { kind: string; [k: string]: unknown }) =>
  e.kind === 'process' ? `process (exit ${e.exit_code}): ${String(e.stderr ?? '').slice(-300)}` : e.kind === 'timeout' ? `timeout after ${e.after_ms} ms`
    : `${e.kind}: ${(e.result as any)?.subtype ?? ''} ${String((e.result as any)?.result ?? '').slice(0, 300)}`

export async function runSwitchTests(o: RunOpts): Promise<RunResult> {
  const run = crypto.randomUUID().slice(0, 8)
  const doc = logbook(o.docTokens)
  const flags = [...o.claude, '--strict-mcp-config', '--setting-sources', 'project', '--settings', o.settings]
  const base = { effort: EFFORT, permission_mode: 'default', allowed_tools: [], disallowed_tools: o.deny } satisfies Partial<TurnRequest>
  const rows: Row[] = [], probes: Probe[] = []
  let spent = 0, stopped: string | null = null, probing = true

  const probe = async (after: string) => {
    if (!probing) return
    if (spent + PROBE_BUDGET_USD > o.capUsd) { probing = false; return }   // a probe could pass the cap: no more probes
    const events: any[] = []
    const r = await runTurn({ ...base, effort: 'low', prompt: '/usage', session_id: null, model: 'haiku', max_budget_usd: PROBE_BUDGET_USD },
      { cwd: o.cwd, claude: [...flags, '--no-session-persistence'], env: o.env, timeout_ms: 120_000, onEvent: (e) => events.push(e) })
    const result = [...events].reverse().find((e) => e?.type === 'result')
    const text = [...events.filter((e) => e?.type === 'assistant').flatMap((e) => e.message?.content ?? [])
      .filter((b: any) => b?.type === 'text').map((b: any) => b.text), result?.result ?? ''].join('\n')
    const cost = Number(result?.total_cost_usd ?? 0)
    // A probe that cost money reached the model, so a percentage in its reply is the model's words, not plan figures.
    const p: Probe = { after, at: new Date().toISOString(), ok: r.ok, lines: cost > 0 ? [] : usageLines(text), reached_model: cost > 0,
      stale: /last-known|rate.limited/i.test(text), cost_usd: cost,
      tools: (events.find((e) => e?.type === 'system' && e.subtype === 'init')?.tools ?? []) as string[] }
    probes.push(p)
    spent += p.cost_usd
    if (!p.lines.length) probing = false   // no plan figures in -p, or it reached the model: stop asking
  }

  await probe('start')
  // The probe runs with the turns' flags, so its tool list is theirs: stop here, before anything is spent.
  const startTools = probes[0]?.tools ?? []
  if (startTools.length) stopped = `start: the run lists tools (${startTools.join(', ')}); every tool should be denied`
  const sessions: Record<string, { id: string | null; mu: Record<string, ModelUsage>; next: number; ended: Partial<Record<Model, number>> }> = {}
  for (const step of stopped ? [] : STEPS) {
    // A new session's seed is as long as A1's: start from A1's measured size when it is larger than the guess.
    const s = (sessions[step.session] ??= { id: null, mu: {}, ended: {},
      next: Math.max(BASE_TOKENS_GUESS + o.docTokens, rows.find((r) => r.id === 'A1')?.prompt_tokens ?? 0) })
    const last = s.ended[step.tier]
    if (step.id === 'A4' && last !== undefined) await Bun.sleep(Math.max(0, last + o.returnAfterS * 1000 - Date.now()))
    const worst = stepCost(step.tier, s.next, false, OUT_GUESS[step.kind])
    if (spent + worst > o.capUsd) {
      stopped = `cap: ${step.id} could cost up to $${worst.toFixed(2)} and $${(o.capUsd - spent).toFixed(2)} is left`
      break
    }
    const events: any[] = []
    const first = s.id === null   // the session's first turn
    const t0 = Date.now()
    const out = await runTurn({ ...base, prompt: promptFor(step, run, doc), session_id: s.id, model: step.tier,
      max_budget_usd: o.capUsd - spent }, { cwd: o.cwd, claude: flags, env: o.env, onEvent: (e) => events.push(e) })
    const { model_usage, ...t } = readTurn(events, s.mu)
    spent += t.cost_usd
    const row: Row = { ...t, id: step.id, session: step.session, tier: step.tier, ok: out.ok, session_id: out.ok ? out.turn.session_id : null,
      started_at: new Date(t0).toISOString(), since_same_model_ms: last === undefined ? null : t0 - last,
      startup_ms: out.ok ? out.turn.startup_ms : null, duration_ms: out.ok ? out.turn.duration_ms : null, est_tokens: s.next, est_usd: worst }
    rows.push(row)
    if (!out.ok) {
      row.error = failure(out.error as any)
      stopped = `${step.id} failed: ${row.error}`
      break
    }
    s.id = out.turn.session_id
    s.mu = model_usage
    s.ended[step.tier] = Date.now()
    s.next = Math.max(s.next, t.prompt_tokens + t.main.output + 2000)   // the conversation only grows
    // Stop on anything that makes the turn's numbers wrong. A fallback (Jarvis's settings list fallbackModel) shows only
    // in the messages: the init event names the model asked for. num_turns is tool results + 1 in real streams, and may
    // count the whole session on --resume, like the cost (not verified): so it stops the run only on a session's first
    // turn, where both readings give 1, and is just recorded after that. The message ids, counted in this run's own
    // stream, catch a second request on any turn.
    const off = [...new Set([t.model, ...t.main_models].filter((m) => !m?.startsWith(MODELS[step.tier])))]
    const more = t.requests > 1 || (first && t.num_turns > 1)
    stopped = off.length ? `${step.id}: --model ${step.tier} ran on ${off.join(', ')}, not ${MODELS[step.tier]}`
      : !t.prompt_tokens ? `${step.id}: modelUsage has no prompt tokens for ${t.model}`
      : t.tools.length ? `${step.id}: the run lists tools (${t.tools.join(', ')}); every tool should be denied`
      : more ? `${step.id}: more than one request in the turn (${t.requests} assistant messages, num_turns ${t.num_turns})`
      : null
    if (stopped) break
    await probe(step.id)
  }
  return { rows, probes, spent, stopped, run, doc_rows: doc.rows }
}

// ---- Summary ----
const n = (x: number | null | undefined) => (x == null ? '-' : x.toLocaleString('en-US'))
const pct = (x: number | undefined) => (x == null ? '-' : `${Math.round(x * 100)}%`)
const usd = (x: number) => `$${x.toFixed(4)}`
const secs = (ms: number | null) => (ms == null ? '-' : `${(ms / 1000).toFixed(1)} s`)

export function summaryMarkdown(r: RunResult, meta: Record<string, unknown>): string {
  const row = (id: string) => r.rows.find((x) => x.id === id)
  const share = (x: Row) => (x.prompt_tokens ? `${Math.round(((x.main.input + x.main.cache_write) / x.prompt_tokens) * 100)}%` : '-')
  const a1 = row('A1'), a2 = row('A2'), a4 = row('A4')
  const out = [
    `# Switch tests, run ${r.run}`, '',
    ...Object.entries(meta).map(([k, v]) => `- ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`),
    `- spent (API-equivalent): ${usd(r.spent)}`, `- stopped early: ${r.stopped ?? 'no'}`, '',
    '## Turns (main model only; other models in rows.jsonl)', '',
    '| step | model | since last turn on this model | prompt tokens | uncached (prompt minus cache read) | cache read | cache write (5m / 1h) | input | output | thinking blocks | cost | 5h plan | 7d plan | start-up ms | wall ms |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    ...r.rows.map((x) => `| ${x.id} | ${x.model ?? '-'} | ${secs(x.since_same_model_ms)} | ${n(x.prompt_tokens)} | ${n(x.prompt_tokens - x.main.cache_read)} | ` +
      `${n(x.main.cache_read)} | ${n(x.main.cache_write)} (${n(x.cache_write_5m)} / ${n(x.cache_write_1h)}) | ${n(x.main.input)} | ${n(x.main.output)} | ` +
      `${x.thinking_blocks} | ${usd(x.cost_usd)} | ${pct(x.plan?.five_hour)} | ${pct(x.plan?.seven_day)} | ${n(x.startup_ms)} | ${n(x.duration_ms)} |`),
    '', '## (a) One uncached re-read', '',
    'Compare the uncached column across models, not the share: both sessions share the system prompt and tools, so B2 ' +
      'may read that prefix from Opus\'s cache (A1, A2, A4) while A3 and A5 start cold.', '',
    '| step | model | read uncached (input + cache write) | share of the prompt | turn cost |', '| --- | --- | --- | --- | --- |',
    ...['A1', 'A2', 'A3', 'A5', 'B2'].flatMap((id) => { const x = row(id); return x ? [`| ${id}${id === 'A1' ? ' (first read)' : id === 'A2' ? ' (stayed, warm)' : ''} | ${x.model} | ${n(x.main.input + x.main.cache_write)} | ${share(x)} | ${usd(x.cost_usd)} |`] : [] }),
    '', '## (b) Back to Opus', '',
    a4 ? `A4 read ${n(a4.main.cache_read)} of ${n(a4.prompt_tokens)} prompt tokens from cache (${a4.prompt_tokens ? Math.round((a4.main.cache_read / a4.prompt_tokens) * 100) : 0}%), ` +
      `${secs(a4.since_same_model_ms)} after Opus last answered (A2): ${a4.main.cache_read > a4.main.cache_write ? 'warm' : 'cold'}. ` +
      `A2's prompt was ${n(a2?.prompt_tokens)} tokens. ` +
      `Opus wrote its cache at A1 with ${a1?.cache_write_1h ? 'the one-hour' : a1?.cache_write_5m ? 'the five-minute' : 'an unreported'} TTL (5m ${n(a1?.cache_write_5m)}, 1h ${n(a1?.cache_write_1h)}); A2 cache read ${n(a2?.main.cache_read)}.`
      : 'A4 did not run.',
    '', '## Plan usage', '',
    r.probes.length && r.probes[0]!.lines.length ? '`/usage` as a `-p` prompt gave plan figures:' :
      `\`/usage\` as a \`-p\` prompt gave no plan figures (first probe${r.probes[0]?.reached_model ? ', which reached the model' : ''}), so it was not asked again. ` +
      'Read `/usage` by hand right before and right after the run instead; the per-turn 5h and 7d readings above come from rate_limit_event.',
    '', '| after | lines with a percentage | stale | reached the model | probe cost |', '| --- | --- | --- | --- | --- |',
    ...r.probes.map((p) => `| ${p.after} | ${p.lines.join('<br>').replace(/\|/g, '/') || '-'} | ${p.stale ? 'yes' : 'no'} | ${p.reached_model ? 'yes' : 'no'} | ${usd(p.cost_usd)} |`),
  ]
  // The summary may be copied into evals/switch-tests.md, which is not git-ignored, and the repo is public: no home
  // folder in it, as a path or dashed into a session folder's name (sessionFolder).
  return out.join('\n').replaceAll(homedir(), '~').replaceAll(homedir().replace(/[^A-Za-z0-9]/g, '-'), '-~') + '\n'
}

/** Where Claude Code saves a session started in `cwd`: ~/.claude/projects/<the path, every non-alphanumeric a dash>. */
export const sessionFolder = (cwd: string) => join(homedir(), '.claude', 'projects', realpathSync(cwd).replace(/[^A-Za-z0-9]/g, '-'))

export async function main(argv: string[]): Promise<number> {
  const get = (k: string, d?: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d }
  const docTokens = Number(get('--doc-tokens', '100000')), returnAfterS = Number(get('--return-after-s', '360'))
  if (!(docTokens > 0) || !(returnAfterS >= 0)) { console.error('switch-tests: bad --doc-tokens or --return-after-s'); return 2 }
  if (argv.includes('--estimate')) { console.log(estimateMarkdown(docTokens, returnAfterS)); return 0 }
  const cap = Number(get('--max-cost-usd'))
  if (!(cap > 0)) { console.error('switch-tests: a run needs --max-cost-usd <usd> (or --estimate to see the plan)'); return 2 }
  const repo = resolve(get('--repo', JARVIS)!)
  const wt = resolve(get('--worktree', join(homedir(), 'jarvis-worktrees', 'p05-switch'))!)
  if (wt === repo || wt.startsWith(`${repo}/`)) { console.error(`switch-tests: ${wt} is the main checkout or inside it`); return 2 }
  const claude = claudeCommand(get('--claude', 'claude')!)
  const out = resolve(get('--out', join(import.meta.dir, 'runs', `switch-tests-${new Date().toISOString().replace(/[:.]/g, '-')}`))!)
  const head = Bun.spawnSync(['git', '-C', repo, 'rev-parse', 'HEAD'])
  const commit = head.stdout.toString().trim()
  if (head.exitCode !== 0 || !commit) { console.error(`switch-tests: no HEAD in ${repo}`); return 2 }
  const version = await claudeVersion(claude)
  if (!version) { console.error('switch-tests: `claude --version` failed'); return 1 }
  mkdirSync(out, { recursive: true })
  await addWorktree(repo, wt, commit)
  try {
    const { deny, settings } = await rowSettings(repo, commit, wt)
    // The run's --settings: replay.ts's (plugins off, the home CLAUDE.md out) and auto memory off.
    const runSettings = JSON.stringify({ ...JSON.parse(settings), autoMemoryEnabled: false })
    const folder = sessionFolder(wt)
    const r = await runSwitchTests({ claude, cwd: wt, capUsd: cap, docTokens, returnAfterS, deny: [...DENY, ...deny], settings: runSettings, env: runEnv(process.env) })
    const versions = [...new Set(r.rows.map((x) => x.version).filter(Boolean))]
    const meta = { claude_code_version: version, init_versions: versions, repo, commit, worktree: wt, session_folder: folder, effort: EFFORT,
      doc_tokens_target: docTokens, logbook_rows: r.doc_rows, return_after_s: returnAfterS, max_cost_usd: cap }
    writeFileSync(join(out, 'meta.json'), JSON.stringify({ ...meta, run: r.run, spent: r.spent, stopped: r.stopped }, null, 2))
    writeFileSync(join(out, 'rows.jsonl'), r.rows.map((x) => JSON.stringify(x)).join('\n') + '\n')
    writeFileSync(join(out, 'probes.jsonl'), r.probes.map((x) => JSON.stringify(x)).join('\n') + '\n')
    const md = summaryMarkdown(r, meta)
    writeFileSync(join(out, 'summary.md'), md)
    console.log(md)
    console.log(`written: ${out}`)
    return r.stopped ? 3 : 0
  } finally {
    await removeWorktree(repo, wt)
    console.log(`worktree removed: ${wt}`)
  }
}

if (import.meta.main) {
  exitCleanlyOnSignals()
  process.exit(await main(Bun.argv.slice(2)))
}
