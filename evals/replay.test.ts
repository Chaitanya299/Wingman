// evals/ tests: the replay harness end to end against fake-claude.ts in a throwaway git repo, plus the pure helpers.
// Never starts the real claude and never touches ~/jarvis or another repo.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { addWorktree, asks, checkBaseline, childEnv, claudeArgs, DISALLOWED_TOOLS, leftoverWorktrees, loadPrompts, mainModels,
  newStamp, removeWorktree, repoSnapshot, rowSettings, runEnv, SAMPLE_MS, worktreePath, main, parseStream, perRun, replay, runCheck,
  summaryMarkdown, usageTotals, type EvalPrompt, type RunRow } from './replay.ts'
import { promptsFrom, scrub, stillSecret } from './extract.ts'

const FAKE = [process.execPath, join(import.meta.dir, 'fake-claude.ts')]
const tmp = mkdtempSync(join(tmpdir(), 'wingman-evals-'))
const repo = join(tmp, 'repo')
const cases = join(tmp, 'cases')
const wt = join(tmp, 'wt')
const git = (...a: string[]) => Bun.spawnSync(['git', '-C', repo, ...a], { stdout: 'pipe', stderr: 'pipe' })
const worktreeCount = () => git('worktree', 'list').stdout.toString().trim().split('\n').length - 1
let commit = ''

const PARENT_ENV = {
  ANTHROPIC_API_KEY: 'x', ANTHROPIC_AUTH_TOKEN: 'x', ANTHROPIC_PROFILE: 'x', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop',
  CLAUDE_CODE_SIMPLE: '1', CLAUDECODE: '1', CLAUDE_CODE_OAUTH_TOKEN: 'kept', EVAL_PROMPT_ENHANCER_MODE: 'rewrite',
  PWD: '/harness/dir', OLDPWD: '/harness/evals/cases', INIT_CWD: '/harness',
}
const saved: Record<string, string | undefined> = {}

beforeAll(() => {
  Bun.spawnSync(['git', 'init', '-q', repo])
  writeFileSync(join(repo, 'a.txt'), 'start\n')
  git('add', '.')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')
  commit = git('rev-parse', 'HEAD').stdout.toString().trim()
  for (const [k, v] of Object.entries(PARENT_ENV)) { saved[k] = process.env[k]; process.env[k] = v }
})
afterAll(() => {
  for (const k of Object.keys(PARENT_ENV)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k] }
  rmSync(tmp, { recursive: true, force: true })
})

/** Sets FAKE_CLAUDE_* for one block. */
async function withFake<T>(env: Record<string, string>, f: () => Promise<T>): Promise<T> {
  Object.assign(process.env, env)
  try { return await f() } finally { for (const k of Object.keys(env)) delete process.env[k] }
}
const prompt = (id: string, check: string, extra: Partial<EvalPrompt> = {}): EvalPrompt => ({ id, text: `task ${id}: make the change`,
  task_type: 'feature', source_session: 's', repo, commit, check, ...extra })
const opts = (out: string, extra = {}) => ({ out: join(tmp, out), cases, worktrees: wt, claude: FAKE, runs: 1, jobs: 1,
  maxCostUsd: 10, log: () => {}, ...extra })
const promptsFile = (name: string, ps: EvalPrompt[]) => {
  const f = join(tmp, name)
  writeFileSync(f, ps.map((p) => JSON.stringify(p)).join('\n') + '\n')
  return f
}
const logLines = (f: string) => (existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])

test('childEnv drops keys, CLAUDE* (but the OAuth token) and EVAL_*', () => {
  const e = childEnv({ ...PARENT_ENV, PATH: '/bin', HOME: '/h', FAKE_CLAUDE_X: '1' })
  expect(Object.keys(e).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'FAKE_CLAUDE_X', 'HOME', 'INIT_CWD', 'OLDPWD', 'PATH', 'PWD'])
  const r = runEnv({ ...PARENT_ENV, PATH: '/bin', HOME: '/h' })   // the claude run also loses the harness's paths, gains three
  expect(Object.keys(r).sort()).toEqual(['CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_OAUTH_TOKEN', 'HOME', 'PATH', 'PYTEST_ADDOPTS',
    'PYTHONDONTWRITEBYTECODE', 'npm_config_offline'])
  expect(r.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1')   // set after childEnv() drops CLAUDE*, so it survives
})

test('flags: headless stream-json, pinned model and effort, narrow tools, never bare, never bypass', () => {
  const a = claudeArgs().join(' ')
  expect(a).toContain('-p --output-format stream-json --verbose')
  expect(a).toContain('--model claude-opus-5-5 --effort xhigh')
  expect(a).toContain('Bash(python3 tests/test_*)')
  expect(a).not.toContain('Bash(python3 tests/*)')   // would match tests/router-eval/run_eval.py (nested claude runs)
  expect(a).not.toMatch(/--bare|bypassPermissions|dangerously/)
  expect(claudeArgs()).toContain('--strict-mcp-config')          // no MCP in any eval run
  expect(claudeArgs()).toContain('--no-session-persistence')     // nothing saved under ~/.claude/projects
  expect(a).toContain('--setting-sources project')               // only the repo's tracked .claude/settings.json
  const args = claudeArgs()
  expect(args.filter((x) => x === '--settings').length).toBe(1)   // every run-time setting in one argument
  expect(JSON.parse(args[args.indexOf('--settings') + 1]!)).toEqual({ enabledPlugins: {}, claudeMdExcludes: [join(homedir(), 'CLAUDE.md')] })
  expect(claudeArgs({ extraDeny: ['Read(//x/**)'] }).join(' ')).toContain(`${DISALLOWED_TOOLS.join(',')},Read(//x/**)`)
  expect(claudeArgs({ allowedTools: [] })).not.toContain('--allowedTools')
  expect(claudeArgs({ budgetUsd: 2.5 }).join(' ')).toContain('--max-budget-usd 2.5')
  // the deny list (the developer's rtk hook approves curl and pip install by itself, so deny rules must stop them)
  const deny = claudeArgs()[claudeArgs().indexOf('--disallowedTools') + 1]!.split(',')
  const lead = ['curl', 'wget', 'pip install', 'pip3 install', 'python3 -m pip', 'npm install', 'npm i', 'npm ci', 'bun install',
    'bun add', 'npx -y', 'npx --yes', 'brew', 'git push', 'git clone', 'git fetch', 'git pull']
  for (const c of lead) for (const r of [`Bash(${c} *)`, `Bash(rtk ${c} *)`]) expect(deny).toContain(r)
  for (const r of ['Bash(rtk proxy *)', 'WebFetch', 'WebSearch', 'mcp__claude-flow__*']) expect(deny).toContain(r)
  // no space before the *: they must match what the developer's allow rules `Bash(npx claude-flow*)` and
  // `Bash(npx @claude-flow*)` match, such as `npx claude-flow@alpha` and `npx @claude-flow/cli@latest`
  for (const r of ['Bash(npx claude-flow*)', 'Bash(npx @claude-flow*)', 'Bash(rtk npx claude-flow*)', 'Bash(rtk npx @claude-flow*)',
    'Bash(ollama pull*)', 'Bash(tailscale*)']) expect(deny).toContain(r)
  // what Jarvis's and portfolio's tracked project settings pre-approve: speech, notices, network, other repos' git, any JS
  for (const c of ['./scripts/proactive.py', './scripts/look.sh', './scripts/project-status.sh', 'node .claude/']) {
    for (const r of [`Bash(${c}*)`, `Bash(rtk ${c}*)`]) expect(deny).toContain(r)
  }
  for (const r of ['mcp__voicemode__*', 'mcp__brain__*']) expect(deny).toContain(r)
  // built-in tools that act outside the run (names as the smoke run's init event lists them), bare tool-name rules
  for (const t of ['PushNotification', 'RemoteTrigger', 'CronCreate', 'CronDelete', 'ScheduleWakeup', 'PublishPlugin',
    'ShareOnboardingGuide', 'DesignSync', 'SendMessage', 'EnterWorktree', 'ExitWorktree', 'Workflow']) expect(deny).toContain(t)
  // and the ones that act inside it are not denied as a whole (Bash keeps its narrower command rules)
  for (const t of ['Bash', 'Read', 'Edit', 'Write', 'NotebookEdit', 'Task', 'ToolSearch', 'Skill', 'TaskStop', 'Monitor',
    'ListAgents', 'CronList', 'McpTaskCheck', 'ReportFindings']) expect(deny).not.toContain(t)
  expect(deny.every((r) => !r.includes(','))).toBe(true)
})

test('parseStream and usageTotals read the result event; modelUsage sums every model', async () => {
  const p = Bun.spawnSync([...FAKE], { stdin: new Blob(['hi']), stdout: 'pipe' })
  const { events, result } = parseStream(p.stdout.toString() + 'not json\n')
  expect(events.length).toBe(3)
  expect(result!.num_turns).toBe(3)
  expect(usageTotals(result!)).toEqual({ cache_read: 21000, cache_write: 5200, input: 15, output: 380 })
  expect(usageTotals({ ...result!, modelUsage: {} }).cache_read).toBe(20000)   // falls back to usage
})

test('asks: a question outside code', () => {
  expect(asks('Should I also update the tests?')).toBe(true)
  expect(asks('Done. `a?b` and\n```\nwhy?\n```')).toBe(false)
})

test('loadPrompts rejects a bad row', () => {
  const bad = (row: object) => () => loadPrompts(promptsFile('bad.jsonl', [row as EvalPrompt]))
  expect(bad({ ...prompt('x', 'true'), task_type: 'chores' })).toThrow(/unknown task_type/)
  expect(bad({ ...prompt('x', 'true'), check: '' })).toThrow(/missing check/)
  expect(bad(prompt('../x', 'true'))).toThrow(/id must match/)
  expect(bad(prompt('x', 'true', { allowed_tools: ['Bash(claude -p *)'] }))).toThrow(/allowed_tools/)
  expect(loadPrompts(promptsFile('ok.jsonl', [prompt('armor-0a1b', 'true')])).length).toBe(1)
})

test('scrub removes secrets and keeps paths and names', () => {
  const t = 'use sk-ant-abcdefghijklmnopqrstuv and password=hunter2xyz in /Users/me/some/very/long/path/to/file_name_here.py'
  const s = scrub(t)
  expect(s).not.toContain('sk-ant-')
  expect(s).not.toContain('hunter2xyz')
  expect(s).toContain('/Users/me/some/very/long/path/to/file_name_here.py')
  expect(stillSecret(s)).toBe(false)
  expect(scrub('call test_the_wake_word_listener_handles_long_silence_ok')).toContain('test_the_wake_word')
  // key=value with a prefix on the name (finding 4)
  for (const kv of ['DB_PASSWORD=supersecret123', 'GITHUB_TOKEN=abc123def456ghi', 'AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMIK7MDENG']) {
    expect(scrub(`set ${kv} now`)).toBe(`set ${kv.split('=')[0]}=[REDACTED] now`)
  }
  // a slashy key is not a path unless it starts with /, ~ or .
  expect(scrub('the key wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY99 leaked')).toBe('the key [REDACTED] leaked')
  for (const p of ['./src/components/very/deep/folder/structure/Thing.tsx', '~/projects/some/very/deep/folder/structure/x.ts']) {
    expect(scrub(`see ${p}`)).toBe(`see ${p}`)
  }
})

test('promptsFrom keeps typed prompts only', () => {
  const u = (content: unknown, extra = {}) => JSON.stringify({ type: 'user', sessionId: 's1', cwd: '/r', timestamp: 't', message: { content }, ...extra })
  const lines = [
    u('fix the wake word test in tests/test_wakeword.py'),
    u('yes'), u('option 2'), u('/review now please'),
    u('This session is being continued from a previous conversation that ran out of context. blah'),
    u('Background (from the session that started this one): build the thing we discussed'),
    u([{ type: 'tool_result', content: 'x' }]),
    u('a peer message that is long enough', { origin: { kind: 'peer' } }),
    u('sidechain prompt that is long enough', { isSidechain: true }),
    u('a headless run prompt that is long enough', { entrypoint: 'sdk-cli' }),
  ]
  expect(promptsFrom(lines, 'f', 'x.jsonl').map((r) => r.text)).toEqual(['fix the wake word test in tests/test_wakeword.py'])
})

test('replay end to end against the fake claude: worktrees, env, setup, checks, numbers', async () => {
  const log = join(tmp, 'fake.log')
  const out = join(tmp, 'out1')
  const rows = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_WRITE: 'made.txt', FAKE_CLAUDE_DELAY_MS: String(3 * SAMPLE_MS),
    FAKE_CLAUDE_CHILD: '1', FAKE_CLAUDE_DETACHED: '1' }, () =>
    replay([
      prompt('pass', 'test -f made.txt && test -f from-setup && test "$(basename "$CASE")" = pass && test "$PYTHONDONTWRITEBYTECODE" = 1',
        { setup: 'touch from-setup && test -n "$REPO"', allowed_tools: ['Bash(npx vitest run *)'] }),
      prompt('fail', 'grep -q nope "$ANSWER"'),
    ], { ...opts('out1'), runs: 2, jobs: 2, maxCostUsd: 20 }))
  expect(rows.length).toBe(4)
  expect(rows.every((r) => r.strict_mcp)).toBe(true)
  expect(rows.map((r) => [r.other_models, r.off_model])).toEqual(Array(4).fill([['claude-haiku-5-5'], false]))   // the fake's helper model
  for (const r of rows) {
    expect(r.status).toBe('ok')
    expect(r.success).toBe(r.id === 'pass')
    expect([r.check_flaky, r.check_runs]).toEqual([false, 2])
    expect(r.num_turns).toBe(3)
    expect(r.total_cost_usd).toBe(0.0425)
    expect([r.cache_read_tokens, r.cache_write_tokens]).toEqual([21000, 5200])
    expect(r.startup_ms!).toBeGreaterThanOrEqual(3 * SAMPLE_MS)
    expect(r.wall_ms).toBeGreaterThanOrEqual(r.startup_ms!)
  }
  expect(worktreeCount()).toBe(0)
  expect(readFileSync(join(out, 'runs.jsonl'), 'utf8').trim().split('\n').length).toBe(4)
  expect(existsSync(join(out, 'pass-r1.stream.jsonl'))).toBe(true)
  const calls = logLines(log)
  expect(calls.length).toBe(4)
  for (const c of calls) {
    expect(c.env).toContain('CLAUDE_CODE_OAUTH_TOKEN')
    for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_PROFILE', 'CLAUDE_CODE_ENTRYPOINT',
      'CLAUDE_CODE_SIMPLE', 'CLAUDECODE', 'EVAL_PROMPT_ENHANCER_MODE']) expect(c.env).not.toContain(k)
    expect(c.argv).not.toContain('--bare')
    expect(c.argv.join(' ')).toContain('--max-budget-usd 5')
    expect(c.argv[c.argv.indexOf('--disallowedTools') + 1]).toBe(DISALLOWED_TOOLS.join(','))
    expect(c.argv).toContain('--strict-mcp-config')
    expect(c.argv).toContain('--no-session-persistence')
    expect(c.argv[c.argv.indexOf('--setting-sources') + 1]).toBe('project')
    expect(c.vars).toEqual({ CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1', PYTHONDONTWRITEBYTECODE: '1', PYTEST_ADDOPTS: '-p no:cacheprovider',
      npm_config_offline: 'true' })
    expect(c.argv.filter((x: string) => x === '--settings').length).toBe(1)
    expect(JSON.parse(c.argv[c.argv.indexOf('--settings') + 1])).toEqual({ enabledPlugins: {}, claudeMdExcludes: [join(homedir(), 'CLAUDE.md')] })
    for (const k of ['PWD', 'OLDPWD', 'INIT_CWD']) expect(c.env).not.toContain(k)   // the run can't learn the harness's paths
    expect(c.prompt).toMatch(/^task (pass|fail): make the change$/)
    expect(c.cwd).toContain(wt)
    expect(c.argv.join(' ')).toContain(c.prompt.includes('pass') ? 'Bash(npx vitest run *)' : 'Bash(python3 tests/test_*)')
  }
  // normal end: the child in claude's group and the detached one in a group of its own are both gone
  for (const c of calls) for (const pid of [c.child, c.detached]) expect(() => process.kill(pid, 0)).toThrow()
  const md = summaryMarkdown(rows)
  expect(md).toContain('| success rate | 0.500 | 0.500 | 0.500 | 0.000 |')
  expect(md).toContain('| cost per completed task (USD) | 0.085 | 0.085 | 0.085 | 0.000 |')
  expect(md).toContain('0 ran the main session on a model other than claude-opus-5-5')
})

test('a fallback model is recorded and counted, never passed off as the pinned one', async () => {
  const rows = await withFake({ FAKE_CLAUDE_MODEL: 'claude-sonnet-5-5' }, () => replay([prompt('fb', 'true'), ], opts('out-fb')))
  expect(rows[0]!.status).toBe('ok')
  expect(rows[0]!.off_model).toBe(true)
  expect(rows[0]!.other_models.sort()).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-5'])
  expect(summaryMarkdown(rows)).toContain('1 ran the main session on a model other than claude-opus-5-5')
  // only the main session's own answers count: a subagent's model and Claude Code's <synthetic> messages do not
  const a = (model: string, extra = {}) => ({ type: 'assistant', message: { model }, ...extra })
  expect(mainModels([a('claude-opus-5-5'), a('claude-haiku-5-5', { parent_tool_use_id: 'toolu_1' }), a('<synthetic>'), { type: 'result' }]))
    .toEqual(['claude-opus-5-5'])
})

test('no ps on the PATH: the walk notes nothing and throws nothing; the run still finishes', async () => {
  const bin = join(tmp, 'bin-no-ps')
  mkdirSync(bin, { recursive: true })
  for (const t of ['git', 'sh', 'bash']) symlinkSync(Bun.which(t)!, join(bin, t))
  const path = process.env.PATH
  process.env.PATH = bin
  try {
    const rows = await withFake({ FAKE_CLAUDE_DELAY_MS: String(3 * SAMPLE_MS) }, () => replay([prompt('nops', 'true')], opts('out-nops')))
    expect(rows.map((r) => [r.status, r.success, r.error])).toEqual([['ok', true, undefined]])
  } finally {
    process.env.PATH = path
  }
  expect(worktreeCount()).toBe(0)
})

test('default --claude from a folder holding a claude/ folder runs the bare `claude` from PATH, not that folder', async () => {
  // The repo root has a claude/ folder. PATH here holds only a stub `claude` (the fake) and the tools a run needs, so the
  // real CLI can never be found.
  const here = join(tmp, 'has-claude-dir')
  mkdirSync(join(here, 'claude'), { recursive: true })
  const bin = join(tmp, 'bin-stub-claude')
  mkdirSync(bin, { recursive: true })
  for (const t of ['git', 'sh', 'bash', 'ps']) symlinkSync(Bun.which(t)!, join(bin, t))
  writeFileSync(join(bin, 'claude'), `#!/bin/sh\nexec ${FAKE.map((a) => `'${a}'`).join(' ')} "$@"\n`, { mode: 0o755 })
  const log = join(tmp, 'fake-default.log')
  const out = join(tmp, 'out-default')
  const f = promptsFile('default.jsonl', [prompt('d', 'true')])
  const [cwd, path] = [process.cwd(), process.env.PATH]
  process.chdir(here)
  process.env.PATH = bin
  try {
    const code = await withFake({ FAKE_CLAUDE_LOG: log }, () =>
      main(['--prompts', f, '--cases', cases, '--worktrees', wt, '--runs', '1', '--max-cost-usd', '10', '--out', out]))
    expect(code).toBe(0)
  } finally {
    process.chdir(cwd)
    process.env.PATH = path
  }
  expect(JSON.parse(readFileSync(join(out, 'meta.json'), 'utf8')).claude).toEqual(['claude'])
  const rows = readFileSync(join(out, 'runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  expect(rows.map((r) => [r.status, r.success])).toEqual([['ok', true]])
  expect(logLines(log).length).toBe(1)   // the stub ran
  expect(worktreeCount()).toBe(0)
})

test('no home path in a tracked evals file (paths and plugin names are read at run time)', () => {
  for (const f of ['replay.ts', 'replay.test.ts', 'fake-claude.ts', 'extract.ts', 'copy-hidden.sh']) {
    expect(readFileSync(join(import.meta.dir, f), 'utf8')).not.toContain(homedir())
  }
})

test('budget gate: each run reserves its whole --max-budget-usd, never more than the cap left', async () => {
  const none = await replay([prompt('a', 'true')], opts('out2', { maxCostUsd: 0.4 }))
  expect(none.map((r) => r.status)).toEqual(['budget'])
  // A run with no result keeps its reservation, so the next one only gets what is left of the cap.
  const log = join(tmp, 'fake-budget.log')
  const rows = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_NO_RESULT: '1' }, () =>
    replay([prompt('a', 'true'), prompt('b', 'true'), prompt('c', 'true')], opts('out2b', { maxCostUsd: 6.2 })))
  expect(rows.map((r) => [r.status, r.budget_usd])).toEqual([['process', 5], ['process', 1.2], ['budget', 0]])
  expect(rows[0]!.error).toContain('fake claude: crashed')
  expect(logLines(log).map((c) => c.argv[c.argv.indexOf('--max-budget-usd') + 1])).toEqual(['5', '1.2'])
  expect(worktreeCount()).toBe(0)
})

test('usage limit: the row that hits it is marked limit, nothing after it runs, main exits 3', async () => {
  const f = promptsFile('limit.jsonl', [prompt('a', 'true'), prompt('b', 'true')])
  const rows = await withFake({ FAKE_CLAUDE_ERROR: "You've hit your usage limit" }, () =>
    replay(loadPrompts(f), opts('out3')))
  expect(rows.map((r) => r.status)).toEqual(['limit', 'limit'])
  expect(rows[0]!.error).toContain('usage limit')
  expect(perRun(rows)[0]!.n).toBe(0)
  const code = await withFake({ FAKE_CLAUDE_ERROR: 'Claude AI usage limit reached' }, () =>
    main(['--prompts', f, '--cases', cases, '--worktrees', wt, '--claude', FAKE.join(' '), '--runs', '1',
      '--max-cost-usd', '10', '--out', join(tmp, 'out3b')]))
  expect(code).toBe(3)
  expect(worktreeCount()).toBe(0)
})

test('main refuses to start without --max-cost-usd', async () => {
  const log = join(tmp, 'fake-main.log')
  const f = promptsFile('main.jsonl', [prompt('a', 'true')])
  const code = await withFake({ FAKE_CLAUDE_LOG: log }, () =>
    main(['--prompts', f, '--cases', cases, '--worktrees', wt, '--claude', FAKE.join(' '), '--runs', '1', '--out', join(tmp, 'out4')]))
  expect(code).toBe(2)
  expect(logLines(log).length).toBe(0)
})

test('timeout: the run and its process group are killed, recorded as timeout, its worktree removed', async () => {
  const log = join(tmp, 'fake-timeout.log')
  const rows = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_HANG_MS: '20000', FAKE_CLAUDE_CHILD: '1', FAKE_CLAUDE_DETACHED: '1' }, () =>
    replay([prompt('slow', 'true')], opts('out5', { timeoutMs: 400 })))
  expect(rows[0]!.status).toBe('timeout')
  expect(rows[0]!.startup_ms).not.toBeNull()
  expect(rows[0]!.wall_ms).toBeLessThan(5000)
  expect(worktreeCount()).toBe(0)
  await Bun.sleep(200)
  const [c] = logLines(log)
  for (const pid of [c.child, c.detached]) expect(() => process.kill(pid, 0)).toThrow()   // children that ignored SIGTERM too
})

test('timeout: once claude has exited on SIGTERM, the 10 s SIGKILL timer is cleared, so nothing is signalled later', async () => {
  const sent: number[] = []
  const kill = process.kill
  process.kill = ((pid: number, signal?: NodeJS.Signals | number) => {
    if (signal === 'SIGKILL') sent.push(performance.now())
    return kill.call(process, pid, signal)
  }) as typeof process.kill
  try {
    const rows = await withFake({ FAKE_CLAUDE_HANG_MS: '20000' }, () =>
      replay([prompt('slow2', 'true')], opts('out5b', { timeoutMs: 300, killAfterMs: 400 })))
    expect(rows[0]!.status).toBe('timeout')
    const ended = performance.now()
    await Bun.sleep(700)   // past the 400 ms timer
    expect(sent.filter((t) => t > ended)).toEqual([])
  } finally {
    process.kill = kill
  }
})

test('Ctrl-C: claude and its child both ignore SIGTERM; the group is killed, rows interrupted, worktrees removed, exit 130', async () => {
  const log = join(tmp, 'fake-sigint.log')
  const out = join(tmp, 'out6')
  const f = promptsFile('sigint.jsonl', [prompt('a', 'true'), prompt('b', 'true')])
  const p = Bun.spawn([process.execPath, join(import.meta.dir, 'replay.ts'), '--prompts', f, '--cases', cases, '--worktrees', wt,
    '--claude', FAKE.join(' '), '--runs', '1', '--max-cost-usd', '10', '--out', out], {
    env: { ...process.env, FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_HANG_MS: '30000', FAKE_CLAUDE_IGNORE_TERM: '1', FAKE_CLAUDE_CHILD: '1',
      FAKE_CLAUDE_DETACHED: '1' },
    stdout: 'ignore', stderr: 'ignore' })
  for (let i = 0; i < 100 && !logLines(log).length; i++) await Bun.sleep(100)   // the first fake claude has started
  expect(worktreeCount()).toBe(1)
  p.kill('SIGINT')
  expect(await p.exited).toBe(130)
  expect(worktreeCount()).toBe(0)
  const [first] = logLines(log)
  expect(logLines(log).length).toBe(1)   // the second run never started
  await Bun.sleep(200)
  for (const pid of [first.pid, first.child, first.detached]) expect(() => process.kill(pid, 0)).toThrow()   // nothing left running
  const rows = readFileSync(join(out, 'runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  expect(rows.map((r) => [r.id, r.status])).toEqual([['a', 'interrupted'], ['b', 'interrupted']])
  expect(readFileSync(join(out, 'summary.md'), 'utf8')).toContain('2 interrupted')
}, 20_000)

test('a locked worktree (a killed add) is still removed: --force --force', async () => {
  const path = join(wt, 'locked-x')
  await addWorktree(repo, path, commit)
  git('worktree', 'lock', path)
  await removeWorktree(repo, path)
  expect(existsSync(path)).toBe(false)
  expect(worktreeCount()).toBe(0)
})

test('leftovers: only this invocation\'s stamped worktrees are counted; others are named, not removed', async () => {
  const stamp = newStamp()
  const ours = worktreePath(prompt('mine', 'true'), stamp, 'r1', wt)
  const other = join(wt, 'repo-theirs-99999-1-r1')
  await addWorktree(repo, ours, commit)
  git('worktree', 'add', '--detach', '--quiet', other, commit)
  const left = leftoverWorktrees([repo], [wt], stamp)
  expect([left.ours.length, left.stale.length]).toEqual([1, 1])
  expect(left.ours[0]).toContain(`-${stamp}-`)
  expect(left.stale[0]).toContain('theirs')
  await removeWorktree(repo, ours)
  git('worktree', 'remove', '--force', other)
  expect(worktreeCount()).toBe(0)
})

test('tracked project settings: additionalDirectories become deny rules, enabled plugins are turned off for the run', async () => {
  const sh = (cmd: string[], input?: string) => Bun.spawnSync(['git', '-C', repo, ...cmd], { stdin: input === undefined ? undefined : new Blob([input]), stdout: 'pipe' }).stdout.toString().trim()
  // a commit made with plumbing only: no branch, no checkout, nothing else in the test repo changes
  const settings = JSON.stringify({ permissions: { additionalDirectories: ['/outside/a b', '~/elsewhere', 'inside', '../sibling'] },
    enabledPlugins: { 'some-plugin@market': true, 'off-already@market': false } })
  const blob = sh(['hash-object', '-w', '--stdin'], settings)
  const sub = sh(['mktree'], `100644 blob ${blob}\tsettings.json\n`)
  const tree = sh(['mktree'], `040000 tree ${sub}\t.claude\n`)
  const withDirs = sh(['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit-tree', tree, '-m', 'settings'])
  const home = process.env.HOME
  const rs = await rowSettings(repo, withDirs, '/wt/x')
  expect(rs.deny).toEqual(['Read(//outside/a b/**)', 'Edit(//outside/a b/**)',
    `Read(/${home}/elsewhere/**)`, `Edit(/${home}/elsewhere/**)`, 'Read(//wt/sibling/**)', 'Edit(//wt/sibling/**)'])
  const excl = [join(homedir(), 'CLAUDE.md')]
  expect(JSON.parse(rs.settings)).toEqual({ enabledPlugins: { 'some-plugin@market': false, 'off-already@market': false }, claudeMdExcludes: excl })
  const none = await rowSettings(repo, commit, '/wt/x')   // no .claude/settings.json at that commit
  expect([none.deny, JSON.parse(none.settings)]).toEqual([[], { enabledPlugins: {}, claudeMdExcludes: excl }])
  // end to end: a run at that commit gets both, in its one --settings argument and its deny list
  const log = join(tmp, 'fake-settings.log')
  await withFake({ FAKE_CLAUDE_LOG: log }, () => replay([prompt('st', 'true', { commit: withDirs })], opts('out-st')))
  const [c] = logLines(log)
  expect(c.argv.filter((x: string) => x === '--settings').length).toBe(1)
  expect(JSON.parse(c.argv[c.argv.indexOf('--settings') + 1]).enabledPlugins).toEqual({ 'some-plugin@market': false, 'off-already@market': false })
  expect(c.argv[c.argv.indexOf('--disallowedTools') + 1]).toContain('Read(//outside/a b/**),Edit(//outside/a b/**)')
  expect(worktreeCount()).toBe(0)
})

test('repo snapshot: a new branch or stash entry changes it; the method is written down', async () => {
  const before = repoSnapshot(repo)
  expect(before).toMatch(/ refs=\d+ refs#=\w+ stashes=0 stash#=\w+ status#=\w+$/)
  git('branch', 'snap-test')
  const branched = repoSnapshot(repo)
  expect(branched).not.toBe(before)
  // a stash entry made with update-ref (never `git stash`): what `git stash list` reads
  git('update-ref', '--create-reflog', '-m', 'snap', 'refs/stash', commit)
  expect(repoSnapshot(repo)).toContain(' stashes=1 ')
  git('update-ref', '-d', 'refs/stash')
  git('branch', '-D', 'snap-test')
  expect(repoSnapshot(repo)).toBe(before)
  const f = promptsFile('snap.jsonl', [prompt('a', 'true')])
  const out = Bun.spawnSync([process.execPath, join(import.meta.dir, 'replay.ts'), '--prompts', f, '--snapshot'], { stdout: 'pipe' })
  const lines = out.stdout.toString().trim().split('\n')
  expect(lines[0]).toContain('git for-each-ref')
  expect(lines[0]).toContain('git stash list')
  expect(lines.slice(1)).toEqual([before])
})

test('a check that flips is re-run; one that stays flaky is left out of the numbers', async () => {
  const dir = mkdtempSync(join(tmp, 'flaky-'))
  const counter = 'n=$(cat c 2>/dev/null || echo 0); echo $((n+1)) > c;'
  const env = { PATH: process.env.PATH! }
  // fail, pass, then passes for good: settled
  expect(await runCheck(`${counter} [ "$n" -ge 1 ]`, dir, env)).toEqual({ pass: true, flaky: false, runs: 5 })
  rmSync(join(dir, 'c'))
  // fail, pass, fail, pass, fail: stays flaky
  expect(await runCheck(`${counter} [ $((n % 2)) = 1 ]`, dir, env)).toEqual({ pass: false, flaky: true, runs: 5 })
  const row = (id: string, success: boolean, check_flaky: boolean) => ({ id, run: 1, status: 'ok', success, check_flaky,
    num_turns: 1, total_cost_usd: 1, cache_read_tokens: 0, cache_write_tokens: 0, startup_ms: 1, wall_ms: 1, asked: false }) as RunRow
  const [p] = perRun([row('a', true, false), row('b', false, false), row('c', false, true)])
  expect([p!.n, p!.passed, p!.success_rate, p!.flaky]).toEqual([2, 1, 0.5, ['c']])
})

test('--check-baseline: fails at the commit, fails on wrong.txt, passes on the reference', async () => {
  // reference.patch from a later commit, as the option-B cases are built
  writeFileSync(join(repo, 'a.txt'), 'done\n')
  const patch = git('diff').stdout.toString()
  git('checkout', '--', 'a.txt')
  const mk = (id: string, files: Record<string, string>) => {
    for (const [k, v] of Object.entries(files)) { mkdirSync(dirname(join(cases, id, k)), { recursive: true }); writeFileSync(join(cases, id, k), v) }
  }
  mk('code', { 'reference.patch': patch })
  mk('answer', { 'reference.txt': 'the right answer\n', 'wrong.txt': 'a wrong answer\n' })
  mk('weak', { 'reference.txt': 'anything\n' })
  mk('leaky', { 'reference.txt': 'right\n', 'wrong.txt': 'also right\n' })
  mk('hidden', { 'reference.patch': patch, 'hidden/tests/a.test.sh.hidden': 'grep -q done a.txt\n' })   // stored so bun test skips it
  const ps = [prompt('code', 'grep -q done a.txt'), prompt('answer', 'grep -q right "$ANSWER"'),
    prompt('weak', 'true'), prompt('leaky', 'grep -q right "$ANSWER"'), prompt('norefs', 'false'),
    prompt('hidden', 'sh "$COPY_HIDDEN" && test ! -e tests/a.test.sh.hidden && sh tests/a.test.sh')]
  const rows = await checkBaseline(ps, { cases, worktrees: wt, log: () => {} })
  expect(rows.map((r) => [r.id, r.ok])).toEqual([['code', true], ['answer', true], ['weak', false], ['leaky', false], ['norefs', false],
    ['hidden', true]])
  expect(rows[4]!.error).toContain('no reference')
  expect(worktreeCount()).toBe(0)
  expect(git('status', '--porcelain').stdout.toString()).toBe('')   // the main checkout is untouched
})

test('two replays at once on the same id: both finish, neither removes the other\'s worktree', async () => {
  const log = join(tmp, 'fake-twice.log')
  const both = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_WRITE: 'made.txt', FAKE_CLAUDE_HANG_MS: '400' }, () =>
    Promise.all([replay([prompt('same', 'test -f made.txt')], opts('out7a')), replay([prompt('same', 'test -f made.txt')], opts('out7b'))]))
  expect(both.flat().map((r) => [r.status, r.success])).toEqual([['ok', true], ['ok', true]])
  const cwds = logLines(log).map((c) => c.cwd)
  expect(new Set(cwds).size).toBe(2)
  expect(worktreeCount()).toBe(0)
})

test('--worktrees inside a git work tree is refused', async () => {
  const f = promptsFile('wt.jsonl', [prompt('a', 'true')])
  const code = await main(['--prompts', f, '--cases', cases, '--worktrees', join(repo, 'sub', 'wt'), '--claude', FAKE.join(' '),
    '--runs', '1', '--max-cost-usd', '10', '--out', join(tmp, 'out8')])
  expect(code).toBe(2)
  expect(existsSync(join(repo, 'sub'))).toBe(false)
})
