// evals/switch-tests.ts against a fake claude in a throwaway git repo. Never starts the real claude, never touches ~/jarvis.
// The fake (written below) models what the tests need: --resume sessions, one prompt cache per model with a TTL,
// cumulative modelUsage and total_cost_usd, and /usage as a local command.
// FAKE_* knobs turn on one fault each: a fallback model, no modelUsage, a /usage probe that reaches the model, a large
// prompt, two requests in a turn, num_turns counted per run or per session, tools left in the list, a slow turn.
// evals/fake-claude.ts is the baseline's: it ignores --model and --resume, so it cannot stand in here.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DENY, estimateMarkdown, logbook, main, planReading, promptFor, STEPS, summaryMarkdown, usageDelta, usageLines } from './switch-tests.ts'

const FAKE = `
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
const argv = Bun.argv.slice(2)
const at = (f) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
if (argv.includes('--version')) { console.log('9.9.9 (fake)'); process.exit(0) }
const env = process.env
const prompt = await new Response(Bun.stdin.stream()).text()
appendFileSync(env.FAKE_SWITCH_DIR + '/calls.jsonl', JSON.stringify({ argv, cwd: process.cwd(), env: Object.keys(env), head: prompt.slice(0, 40) }) + '\\n')
const say = (o) => process.stdout.write(JSON.stringify(o) + '\\n')
const tier = at('--model')
const model = env.FAKE_MODEL ?? 'claude-' + tier + '-5-5'
const answering = env.FAKE_FALLBACK ?? model   // a fallback: the init event still names the model asked for
const resumed = at('--resume')
const id = resumed ?? crypto.randomUUID()
const tools = env.FAKE_TOOLS && (env.FAKE_TOOLS_ON !== 'turns' || prompt !== '/usage') ? env.FAKE_TOOLS.split(',') : []
say({ type: 'system', subtype: 'init', session_id: id, model, tools, claude_code_version: '9.9.9' })
const usage0 = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
if (prompt === '/usage') {
  const cost = env.FAKE_USAGE_MODEL ? 0.001 : 0   // the probe reached the model, which answers with a percentage of its own
  const text = env.FAKE_USAGE_NONE ? 'Unknown command: /usage' : env.FAKE_USAGE_MODEL ? 'About 12% of the logbook is fog.'
    : 'Current session  12% used\\nCurrent week (all models)  40% used'
  say({ type: 'assistant', session_id: id, message: { id: 'm-usage', role: 'assistant', model, content: [{ type: 'text', text }] } })
  say({ type: 'result', subtype: 'success', is_error: false, session_id: id, result: text, num_turns: 0, duration_ms: 1, duration_api_ms: 0,
    total_cost_usd: cost, usage: usage0, modelUsage: {}, permission_denials: [] })
  process.exit(0)
}
const file = env.FAKE_SWITCH_DIR + '/s-' + id + '.json'
const st = resumed ? JSON.parse(readFileSync(file, 'utf8')) : { conv: 0, caches: {}, mu: {}, total: 0, turns: 0 }
const [pin, pout] = { opus: [4, 20], sonnet: [2, 10], haiku: [0.1, 0.5] }[tier]
const add = Math.ceil(prompt.length / 4), total = Number(env.FAKE_BASE_TOKENS ?? 1000) + st.conv + add
const c = st.caches[answering]
const read = c && Date.now() - c.at < Number(env.FAKE_TTL_MS ?? 3600000) ? c.tokens : 0
const input = 3, write = total - read - input, output = 50
const answer = prompt.match(/exactly one word: (\\w+)/)?.[1] ?? 'Lighthouse'
const content = [{ type: 'text', text: answer }]
const cost = (input * pin + write * pin * 2 + read * pin * 0.1 + output * pout) / 1e6
const m = (st.mu[answering] ??= { inputTokens: 0, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, webSearchRequests: 0, costUSD: 0, contextWindow: 200000, maxOutputTokens: 32000 })
m.inputTokens += input; m.outputTokens += output; m.cacheReadInputTokens += read; m.cacheCreationInputTokens += write; m.costUSD += cost
st.total += cost
st.turns += 1
st.caches[answering] = { tokens: total, at: Date.now() }
st.conv += add + output
writeFileSync(file, JSON.stringify(st))
await Bun.sleep(Number(env.FAKE_TURN_MS ?? 0))   // a model turn that takes time, so its start and end differ
say({ type: 'rate_limit_event', session_id: id, rate_limit_info: { status: 'allowed', rateLimitType: 'five_hour',
  unifiedWindows: { five_hour: { utilization: 0.1 }, seven_day: { utilization: 0.4 } } } })
for (let k = 1; k < Number(env.FAKE_REQUESTS ?? 1); k++) say({ type: 'assistant', session_id: id, message: { id: 'm-extra-' + k, role: 'assistant', model: answering, content: [{ type: 'text', text: '' }] } })
say({ type: 'assistant', session_id: id, message: { id: 'm-' + st.turns, role: 'assistant', model: answering, content } })
say({ type: 'result', subtype: 'success', is_error: false, session_id: id, result: answer, duration_ms: 5, duration_api_ms: 4,
  num_turns: env.FAKE_NUM_TURNS === 'cumulative' ? st.turns : Number(env.FAKE_NUM_TURNS ?? 1),
  total_cost_usd: st.total, usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: write,
  cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: write } }, modelUsage: env.FAKE_NO_USAGE ? {} : st.mu, permission_denials: [] })
`

const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'wingman-switch-')))
const repo = join(tmp, 'repo')
const fake = join(tmp, 'fake-claude-switch.ts')
const git = (...a: string[]) => Bun.spawnSync(['git', '-C', repo, ...a], { stdout: 'pipe', stderr: 'pipe' })
const PARENT_ENV = { ANTHROPIC_API_KEY: 'x', EVAL_PROMPT_ENHANCER_MODE: 'rewrite', CLAUDECODE: '1', CLAUDE_CODE_SIMPLE: '1' }

beforeAll(() => {
  writeFileSync(fake, FAKE)
  Bun.spawnSync(['git', 'init', '-q', repo])
  writeFileSync(join(repo, 'a.txt'), 'start\n')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')
})
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

/** main() with the fake, in its own folder; `extra` goes first, so it wins over the defaults (main reads the first). */
async function run(name: string, env: Record<string, string> = {}, extra: string[] = []) {
  const dir = join(tmp, name)
  mkdirSync(dir)
  const wt = join(tmp, 'worktrees', name)   // its parent does not exist yet
  const vars = { ...PARENT_ENV, FAKE_SWITCH_DIR: dir, ...env }
  const saved = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]))
  Object.assign(process.env, vars)
  try {
    const code = await main([...extra, '--claude', `${process.execPath} ${fake}`, '--repo', repo, '--worktree', wt, '--out', join(dir, 'out'),
      '--doc-tokens', '2000', '--return-after-s', '0', '--max-cost-usd', '10'])
    const lines = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
    const calls = lines(join(dir, 'calls.jsonl')).filter((c: any) => !c.argv.includes('--version'))
    return { code, wt, calls, turns: calls.filter((c: any) => c.head !== '/usage'), probes: calls.filter((c: any) => c.head === '/usage'),
      rows: lines(join(dir, 'out', 'rows.jsonl')), probeRows: lines(join(dir, 'out', 'probes.jsonl')),
      meta: JSON.parse(readFileSync(join(dir, 'out', 'meta.json'), 'utf8')), summary: readFileSync(join(dir, 'out', 'summary.md'), 'utf8') }
  } finally {
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v }
  }
}
const flag = (argv: string[], f: string) => (argv.includes(f) ? argv[argv.indexOf(f) + 1] : undefined)
const byId = (rows: any[], id: string) => rows.find((x: any) => x.id === id)

test('a full run: re-reads on each model, and a warm return to Opus after the wait', async () => {
  // num_turns counted per session, as the cost is on --resume: a step of 1 a turn must not stop the run
  // each model turn takes 300 ms, more than the 150 ms window below, so a gap counted from a turn's start fails it
  const r = await run('full', { FAKE_NUM_TURNS: 'cumulative', FAKE_TURN_MS: '300' }, ['--return-after-s', '1'])
  expect(r.code).toBe(0)
  expect(r.rows.map((x: any) => [x.id, x.model])).toEqual(STEPS.map((s) => [s.id, `claude-${s.tier}-5-5`]))
  const row = (id: string) => byId(r.rows, id)
  // (a): every switch reads the whole prompt uncached; staying on Opus reads it from cache
  for (const id of ['A3', 'A5', 'B2']) expect([id, row(id).main.cache_read]).toEqual([id, 0])
  expect(row('A2').main.cache_read).toBe(row('A1').prompt_tokens)
  expect(r.summary).toContain('| uncached (prompt minus cache read) |')
  const cells = (id: string) => r.summary.split('\n').find((l) => l.startsWith(`| ${id} | claude-`))!.split('|').map((c) => c.trim())
  for (const id of ['A2', 'A3']) expect([id, Number(cells(id)[5]!.replace(/,/g, ''))]).toEqual([id, row(id).prompt_tokens - row(id).main.cache_read])
  // (b): A4 waits --return-after-s after A2, Opus's last turn
  expect(row('A4').since_same_model_ms).toBeGreaterThanOrEqual(1000)
  const end = (id: string) => Date.parse(row(id).started_at) + row(id).duration_ms   // apart from the harness's own clock
  expect(Date.parse(row('A4').started_at) - end('A2')).toBeGreaterThanOrEqual(990)   // not from A1
  // the recorded gap is from the last turn on the same model: A2 about one probe after A1, A4 the wait after A2
  for (const [id, prev] of [['A2', 'A1'], ['A4', 'A2']] as const)
    expect([id, Math.abs(row(id).since_same_model_ms - (Date.parse(row(id).started_at) - end(prev))) < 150]).toEqual([id, true])
  // each turn's budget is what is left of the cap (probes cost nothing here)
  let before = 0
  for (const [i, c] of r.turns.entries()) { expect(Number(flag(c.argv, '--max-budget-usd'))).toBeCloseTo(10 - before, 9); before += r.rows[i].cost_usd }
  // num_turns counting the whole session on --resume is recorded, and stops nothing after a session's first turn
  expect(r.rows.map((x: any) => x.num_turns)).toEqual([1, 2, 3, 4, 5, 1, 2])
  expect(row('A4').main.cache_read).toBe(row('A2').prompt_tokens)
  expect(r.summary).toContain('after Opus last answered (A2): warm')
  expect(r.probes.length).toBe(STEPS.length + 1)
  expect(r.summary).toContain('12% used')
  expect(row('A1').plan).toEqual({ five_hour: 0.1, seven_day: 0.4 })
  expect(r.rows.map((x: any) => [x.requests, x.tools])).toEqual(STEPS.map(() => [1, []]))

  // Plumbing: models in order, --resume within a session, isolation flags, environment, worktree
  expect(r.turns.map((c: any) => flag(c.argv, '--model'))).toEqual(STEPS.map((s) => s.tier))
  expect(r.turns.map((c: any) => flag(c.argv, '--resume') ?? null)).toEqual(
    [null, ...Array(4).fill(row('A1').session_id), null, row('B1').session_id])
  for (const c of [...r.turns, ...r.probes]) {
    expect(c.argv).toContain('--strict-mcp-config')
    expect(flag(c.argv, '--setting-sources')).toBe('project')
    expect(JSON.parse(flag(c.argv, '--settings')!)).toMatchObject({ autoMemoryEnabled: false, enabledPlugins: {} })
    for (const d of ['Bash', 'Read', 'Glob', 'Grep', 'WebFetch', 'Bash(curl *)']) expect(c.argv).toContain(d)
    expect(c.argv).not.toContain('--bare')
    expect(c.argv.join(' ')).not.toContain('bypassPermissions')
    expect(c.cwd).toBe(r.wt)
    for (const k of Object.keys(PARENT_ENV)) expect(c.env).not.toContain(k)
  }
  expect(r.turns.every((c: any) => !c.argv.includes('--no-session-persistence'))).toBe(true)   // --resume needs the session saved
  expect(r.probes.every((c: any) => c.argv.includes('--no-session-persistence'))).toBe(true)
  expect(r.meta.session_folder).toBe(join(homedir(), '.claude', 'projects', r.wt.replace(/[^A-Za-z0-9]/g, '-')))
  // the summary may be copied into a tracked file: no home folder in it
  expect(r.summary).toContain('session_folder: ~/.claude/projects/')
  expect(r.summary).not.toContain(homedir())
  expect(existsSync(r.wt)).toBe(false)
  expect(git('worktree', 'list').stdout.toString().trim().split('\n').length).toBe(1)
})

test('a cold return, and no plan figures from /usage', async () => {
  const r = await run('cold', { FAKE_TTL_MS: '0', FAKE_USAGE_NONE: '1' })
  expect(r.code).toBe(0)
  expect(byId(r.rows, 'A4').main.cache_read).toBe(0)
  expect(r.summary).toContain('after Opus last answered (A2): cold')
  expect(r.probes.length).toBe(1)   // asked once, then not again
  expect(r.summary).toContain('gave no plan figures')
})

test('a /usage probe that reached the model gives no figures, and its cost counts', async () => {
  const r = await run('usage-model', { FAKE_USAGE_MODEL: '1' })
  expect(r.probes.length).toBe(1)
  expect(r.probeRows[0]).toMatchObject({ lines: [], reached_model: true, cost_usd: 0.001 })
  expect(r.meta.spent).toBeCloseTo(r.rows.reduce((a: number, x: any) => a + x.cost_usd, 0) + 0.001, 9)   // the probe counts
  expect(r.summary).toContain('gave no plan figures (first probe, which reached the model)')
})

test('the cap stops the run before a turn that could pass it', async () => {
  const r = await run('cap', {}, ['--max-cost-usd', '0.01'])
  expect(r.code).toBe(3)
  expect(r.turns.length).toBe(0)
  expect(r.meta.stopped).toMatch(/^cap: A1 could cost up to/)
  expect(existsSync(r.wt)).toBe(false)
})

test('the cap follows the measured prompt when it is larger than the guess', async () => {
  // A1 measures about 102K tokens, five times the guess: A2 priced from the guess would fit under $1.20, from the measure not
  const r = await run('cap-growth', { FAKE_BASE_TOKENS: '100000' }, ['--max-cost-usd', '1.2'])
  expect(r.code).toBe(3)
  expect(r.turns.length).toBe(1)
  expect(r.meta.stopped).toMatch(/^cap: A2 could cost up to/)
})

test('session B starts its estimate from A1\'s measured size', async () => {
  const r = await run('b-start', { FAKE_BASE_TOKENS: '100000' }, ['--max-cost-usd', '100'])
  expect(r.code).toBe(0)
  const a1 = byId(r.rows, 'A1')
  expect(a1.prompt_tokens).toBeGreaterThan(100_000)
  expect(byId(r.rows, 'A2').est_tokens).toBeGreaterThan(a1.prompt_tokens)
  expect(byId(r.rows, 'B1').est_tokens).toBeGreaterThanOrEqual(a1.prompt_tokens)
})

test('no probe once one could pass the cap', async () => {
  // A1 costs about $0.25 against a $0.29 cap: the probe after it ($0.05 budget) is skipped, and A2 stops at the cap
  const r = await run('probe-cap', { FAKE_BASE_TOKENS: '30000' }, ['--max-cost-usd', '0.29'])
  expect(r.turns.length).toBe(1)
  expect(r.probes.length).toBe(1)
  expect(r.meta.stopped).toMatch(/^cap: A2/)
})

test('a fallback model stops the run, though the init event names the model asked for', async () => {
  const r = await run('fallback', { FAKE_FALLBACK: 'claude-sonnet-5-5' })
  expect(r.code).toBe(3)
  expect(r.meta.stopped).toBe('A1: --model opus ran on claude-sonnet-5-5, not claude-opus-5-5')
  expect(r.rows[0].main_models).toEqual(['claude-sonnet-5-5'])
})

test('a turn on another model than the alias should give stops the run', async () => {
  const r = await run('mismatch', { FAKE_MODEL: 'claude-opus-4-1' })
  expect(r.code).toBe(3)
  expect(r.turns.length).toBe(1)
  expect(r.meta.stopped).toBe('A1: --model opus ran on claude-opus-4-1, not claude-opus-5-5')
})

test('a turn with no prompt tokens for its model stops the run', async () => {
  const r = await run('no-usage', { FAKE_NO_USAGE: '1' })
  expect(r.code).toBe(3)
  expect(r.meta.stopped).toBe('A1: modelUsage has no prompt tokens for claude-opus-5-5')
})

test('more than one request in a turn stops the run, by message ids or by num_turns on a session\'s first turn', async () => {
  const two = await run('two-requests', { FAKE_REQUESTS: '2' })
  expect(two.meta.stopped).toBe('A1: more than one request in the turn (2 assistant messages, num_turns 1)')
  const three = await run('num-turns', { FAKE_NUM_TURNS: '3' })
  expect(three.meta.stopped).toBe('A1: more than one request in the turn (1 assistant messages, num_turns 3)')
})

test('a tool left in the list stops the run: at the start probe before any turn, or at the turn', async () => {
  const start = await run('tools-start', { FAKE_TOOLS: 'Glob' })
  expect(start.code).toBe(3)
  expect(start.turns.length).toBe(0)
  expect(start.meta.stopped).toBe('start: the run lists tools (Glob); every tool should be denied')
  const turn = await run('tools-turn', { FAKE_TOOLS: 'Glob,Grep', FAKE_TOOLS_ON: 'turns' })
  expect(turn.turns.length).toBe(1)
  expect(turn.meta.stopped).toBe('A1: the run lists tools (Glob, Grep); every tool should be denied')
})

test('refuses to start without a cap or in the main checkout, and --estimate runs nothing', async () => {
  // --claude that cannot run: if a refusal ever breaks, main fails on `claude --version` (1), never starts the real claude
  const none = ['--claude', '/nonexistent/claude']
  expect(await main([...none, '--repo', repo, '--worktree', join(tmp, 'never')])).toBe(2)
  expect(await main([...none, '--max-cost-usd', '1', '--repo', repo, '--worktree', join(repo, 'wt')])).toBe(2)
  expect(await main(['--estimate', '--claude', '/nonexistent/claude'])).toBe(0)
  expect(existsSync(join(tmp, 'never'))).toBe(false)
  const plan = estimateMarkdown(100_000, 360)
  expect(plan).toContain('7 model turns')
  expect(plan).toMatch(/Expected total: \$\d+\.\d\d; every cache missing: \$\d+\.\d\d/)
})

test('no turn asks about reasoning, thinking or memory: every prompt is the logbook or a one-word question', () => {
  const doc = logbook(100_000)
  for (const s of STEPS) {
    const p = promptFor(s, 'r', doc)
    expect([s.id, p.match(/reason|think|thought|memory|remember|recall|earlier|previous|invent/i)?.[0] ?? null]).toEqual([s.id, null])
    expect([s.id, s.kind === 'seed' ? p.includes(doc.text) : /Reply with exactly one word\.$/.test(p)]).toEqual([s.id, true])
  }
})

test('the summary shows no home folder, as a path or dashed into a session folder\'s name', () => {
  const dash = (p: string) => p.replace(/[^A-Za-z0-9]/g, '-')
  const wt = join(homedir(), 'jarvis-worktrees', 'p05-switch')
  const md = summaryMarkdown({ rows: [], probes: [], spent: 0, stopped: null, run: 'x', doc_rows: 0 },
    { worktree: wt, session_folder: join(homedir(), '.claude', 'projects', dash(wt)) })
  expect(md).toContain('- worktree: ~/jarvis-worktrees/p05-switch')
  expect(md).toContain('- session_folder: ~/.claude/projects/-~-jarvis-worktrees-p05-switch')
  expect(md).not.toContain(homedir())
  expect(md).not.toContain(dash(homedir()))
})

test('usageDelta, planReading, usageLines, logbook', () => {
  const mu = (i: number, r: number) => ({ inputTokens: i, outputTokens: 1, cacheReadInputTokens: r, cacheCreationInputTokens: 0, webSearchRequests: 0,
    costUSD: 0.5, contextWindow: 1, maxOutputTokens: 1 })
  // cumulative: the turn is the difference; an unchanged model drops out
  expect(usageDelta({ a: mu(1, 10), b: mu(5, 5) }, { a: mu(3, 30), b: mu(5, 5) })).toEqual({ a: { input: 2, output: 0, cache_read: 20, cache_write: 0, thinking: 0, cost: 0 } })
  // a count that went down: per-run counts, taken as they are
  expect(usageDelta({ a: mu(9, 10) }, { a: mu(3, 30) }).a!.input).toBe(3)
  expect(planReading([{ type: 'rate_limit_event', rate_limit_info: { rateLimitType: 'five_hour', utilization: 0.3 } }])).toEqual({ five_hour: 0.3, seven_day: undefined })
  expect(planReading([{ type: 'result' }])).toBeNull()
  expect(usageLines('Plan usage\n  Current session  12% used  \nResets 5pm')).toEqual(['Current session  12% used'])
  const a = logbook(1000), b = logbook(1000)
  expect(a).toEqual(b)
  expect(a.text.length).toBeGreaterThanOrEqual(2100)   // 2.1 characters per token
  expect(DENY).toContain('Bash')
})
