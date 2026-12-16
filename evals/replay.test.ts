// evals/ tests: the replay harness end to end against fake-claude.ts in a throwaway git repo, plus the pure helpers.
// Never starts the real claude and never touches ~/jarvis or another repo.
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadConfig } from '../engine/pipeline.ts'
import { addWorktree, asks, checkBaseline, childEnv, claudeArgs, DISALLOWED_TOOLS, leftoverWorktrees, loadPrompts, mainModels,
  newStamp, promptsHash, removeWorktree, repoSnapshot, rowSettings, runEnv, SAMPLE_MS, summarizeDirs, treeHash, versionCheckLine, worktreePath, main, parseStream, perRun, replay, runCheck,
  summaryMarkdown, usageTotals, estimate, CLASSIFIER_USD_PER_CALL, parsePolicy, type EvalPrompt, type RunRow } from './replay.ts'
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
  npm_config_local_prefix: '/harness', npm_package_json: '/harness/package.json', npm_command: 'run-script',   // set by `bun run`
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

test('childEnv drops keys, CLAUDE* (but the OAuth token), EVAL_* and npm_*', () => {
  const e = childEnv({ ...PARENT_ENV, PATH: '/bin', HOME: '/h', FAKE_CLAUDE_X: '1' })
  expect(Object.keys(e).sort()).toEqual(['CLAUDE_CODE_OAUTH_TOKEN', 'FAKE_CLAUDE_X', 'HOME', 'INIT_CWD', 'OLDPWD', 'PATH', 'PWD'])
  const r = runEnv({ ...PARENT_ENV, PATH: '/bin', HOME: '/h' })   // the claude run also loses the harness's paths, gains three
  expect(Object.keys(r).sort()).toEqual(['CLAUDE_CODE_DISABLE_AUTO_MEMORY', 'CLAUDE_CODE_OAUTH_TOKEN', 'HOME', 'PATH', 'PYTEST_ADDOPTS',
    'PYTHONDONTWRITEBYTECODE', 'npm_config_offline'])
  expect(r.CLAUDE_CODE_DISABLE_AUTO_MEMORY).toBe('1')   // set after childEnv() drops CLAUDE*, so it survives
})

test('flags: headless stream-json, pinned model and effort, narrow tools, never bare, never bypass', () => {
  const a = claudeArgs().join(' ')
  expect(a).toContain('-p --input-format stream-json --output-format stream-json --verbose')   // one user message per line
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
  for (const answer of ['', '  ', 5, null]) expect(bad({ ...prompt('x', 'true'), answer })).toThrow(/answer must be a non-empty string/)
  expect(loadPrompts(promptsFile('ok-answer.jsonl', [prompt('x', 'true', { answer: 'the second one' })]))[0]!.answer).toBe('the second one')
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

test('scrub removes credentials in a URL query, in any case', () => {
  // made-up values; the older key=value rule also takes the rest of the URL after token, secret, password and auth
  for (const k of ['sk', 'key', 'token', 'secret', 'password', 'auth', 'sig', 'signature', 'access_token', 'SK', 'Token']) {
    const s = scrub(`open https://example.com/a/b?x=1&${k}=q7Mq24RVZnxBS9&y=2#z`)
    expect([k, s.startsWith(`open https://example.com/a/b?x=1&${k}=[REDACTED]`), s.includes('q7Mq24RVZnxBS9'), stillSecret(s)]).toEqual([k, true, false, false])
  }
  // The value stops at the next parameter: later parameters are kept (keys the older rule leaves to this one).
  for (const k of ['sk', 'key', 'sig', 'signature', 'Sig']) {
    expect(scrub(`open https://example.com/a?${k}=q7Mq24RVZnxBS9&y=2&z=3#f`)).toBe(`open https://example.com/a?${k}=[REDACTED]&y=2&z=3#f`)
  }
  expect(scrub('see https://example.com/share/abc?sk=q71Mq24RVZnxBSii#64b2f191 now')).toBe('see https://example.com/share/abc?sk=[REDACTED]#64b2f191 now')
  expect(scrub('see https://example.com/doc?monkey=banana&skip=1')).toBe('see https://example.com/doc?monkey=banana&skip=1')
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

test('promptsFrom skips what the developer never typed: side-session briefs and interrupt markers', () => {
  const u = (content: string) => JSON.stringify({ type: 'user', sessionId: 's1', cwd: '/r', timestamp: 't', message: { content } })
  const lines = ['Background (from the session that started this one): build the thing we discussed',
    '[Request interrupted by user for tool use]', '[Request interrupted by user]', 'fix the wake word test in tests/test_wakeword.py'].map(u)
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

const FAKE_VERSION = '0.0.0-fake (Claude Code)'
const mainArgs = (name: string, out: string, ids = ['v']) => ['--prompts', promptsFile(`${name}.jsonl`, ids.map((id) => prompt(id, 'true'))),
  '--cases', cases, '--worktrees', wt, '--claude', FAKE.join(' '), '--runs', '1', '--max-cost-usd', '10', '--out', out]
const rowsOf = (dir: string) => readFileSync(join(dir, 'runs.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as RunRow)

test('the Claude Code version is asked once at the start and written to meta.json and summary.md', async () => {
  const out = join(tmp, 'out-version')
  const args = mainArgs('version', out)
  expect(await main(args)).toBe(0)
  const meta = JSON.parse(readFileSync(join(out, 'meta.json'), 'utf8'))
  expect(meta.claude_version).toBe(FAKE_VERSION)
  for (const k of ['prompts_hash', 'cases_hash', 'harness_hash']) expect(meta[k]).toMatch(/^[0-9a-f]+$/)   // hashes only
  expect(meta.prompts_hash).toBe(promptsHash(args[1]!))   // the label-free hash, not the whole file's
  expect(rowsOf(out).map((r) => r.claude_code_version)).toEqual(['0.0.0-fake'])   // from the init event
  // summary.md: the version and its row check on top, then the single-folder summary exactly as summaryMarkdown() writes it
  expect(readFileSync(join(out, 'summary.md'), 'utf8')).toBe(`Claude Code version: ${FAKE_VERSION}\n` +
    `Rows whose init event reports another Claude Code version: 0; rows with a result but no version: 0\n\n` +
    `${summaryMarkdown(rowsOf(out))}`)
})

test('rows with a result but no version are counted, and a pass where none has one is refused', async () => {
  const out = join(tmp, 'out-version-none')
  expect(await main(mainArgs('version-none', out, ['n1', 'n2', 'n3']))).toBe(0)
  const rows = rowsOf(out)
  const blanked = rows.map((r, i) => (i === 0 ? { ...r, claude_code_version: null } : r))
  const notRun = { ...rows[0]!, status: 'budget', subtype: null, num_turns: null, claude_code_version: null } as RunRow   // never started
  expect(versionCheckLine([...blanked, notRun], FAKE_VERSION))
    .toBe('Rows whose init event reports another Claude Code version: 0; rows with a result but no version: 1')
  // one row without a version still combines; every row without one (a renamed or missing field) is refused
  writeFileSync(join(out, 'runs.jsonl'), blanked.map((r) => JSON.stringify(r)).join('\n') + '\n')
  expect(summarizeDirs([out])).toContain('Combined from 1 folder(s)')
  writeFileSync(join(out, 'runs.jsonl'), rows.map(({ claude_code_version: _, ...r }) => JSON.stringify(r)).join('\n') + '\n')
  expect(() => summarizeDirs([out])).toThrow(`${out}: no row with a result reports a Claude Code version, so the mid-pass version check could not run`)
  expect(await main(['--summarize', out])).toBe(2)
})

test('the cases hash ignores .DS_Store and Python bytecode, not a real change', () => {
  const dir = join(tmp, 'tree')
  mkdirSync(join(dir, 'c1', 'hidden'), { recursive: true })
  writeFileSync(join(dir, 'c1', 'check.sh'), 'true\n')
  const h = treeHash(dir)
  writeFileSync(join(dir, '.DS_Store'), 'finder')
  writeFileSync(join(dir, 'c1', '.DS_Store'), 'finder')
  mkdirSync(join(dir, 'c1', '__pycache__'))
  writeFileSync(join(dir, 'c1', '__pycache__', 'mod.cpython-311.pyc'), 'bytecode')
  writeFileSync(join(dir, 'c1', 'hidden', 'old.pyc'), 'bytecode')
  expect(treeHash(dir)).toBe(h)
  writeFileSync(join(dir, 'c1', 'check.sh'), 'false\n')
  expect(treeHash(dir)).not.toBe(h)
})

test('prompts_hash ignores labels: a relabel keeps it, a change to the text or the check changes it', () => {
  const file = join(tmp, 'hash-prompts.jsonl')
  const row = { id: 'h1', text: 'fix it', task_type: 'bug_fix', source_session: 's', repo: '/r', commit: 'c', check: 'true',
    note: 'why the check', v2: { workflow: 'change', blind: false } }
  const at = (r: object) => { writeFileSync(file, JSON.stringify(r) + '\n'); return promptsHash(file) }
  const h = at(row)
  expect(at({ ...row, task_type: 'progress', note: 'relabelled', v2: { workflow: 'question', blind: true } })).toBe(h)
  expect(at({ ...row, text: 'fix that' })).not.toBe(h)
  expect(at({ ...row, check: 'false' })).not.toBe(h)
  expect(at({ ...row, setup: 'cp a b' })).not.toBe(h)   // a field not named in UNHASHED_FIELDS is hashed
  expect(at({ ...row, allowed_tools: ['Bash(npm test)'] })).not.toBe(h)
  expect(at({ ...row, repo: '/r2' })).not.toBe(h)
  expect(at({ ...row, commit: 'c2' })).not.toBe(h)
  const two = [row, { ...row, id: 'h2' }]
  writeFileSync(file, two.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const order = promptsHash(file)
  writeFileSync(file, two.reverse().map((r) => JSON.stringify(r)).join('\n') + '\n')
  expect(promptsHash(file)).not.toBe(order)   // row order counts
})

test('an update mid-pass: a row whose init event reports another version is counted, and --summarize refuses the pass', async () => {
  const out = join(tmp, 'out-version-moved')
  expect(await withFake({ FAKE_CLAUDE_INIT_VERSION: '0.0.1-fake' }, () => main(mainArgs('version-moved', out, ['m1', 'm2'])))).toBe(0)
  expect(readFileSync(join(out, 'summary.md'), 'utf8')).toContain('Rows whose init event reports another Claude Code version: 2')
  expect(() => summarizeDirs([out])).toThrow(`${out}: 2 rows report a Claude Code version other than ${FAKE_VERSION}; rerun that pass whole`)
  expect(await main(['--summarize', out])).toBe(2)
})

test('a run that started on less than the full per-run budget is flagged in the summary', async () => {
  const rows = await replay([prompt('lb', 'true')], opts('out-lb', { maxCostUsd: 3 }))
  expect(rows.map((r) => [r.status, r.budget_usd])).toEqual([['ok', 3]])
  expect(summaryMarkdown(rows)).toContain(', 1 started with --max-budget-usd below $5 (the cap was nearly spent)')
  expect(summaryMarkdown([{ ...rows[0]!, budget_usd: 5 }])).not.toContain('below $5')
})

test('a claude command whose --version fails is refused before anything starts', async () => {
  const out = join(tmp, 'out-version-fail')
  expect(await withFake({ FAKE_CLAUDE_VERSION_FAIL: '1' }, () => main(mainArgs('version-fail', out)))).toBe(2)
  const missing = join(tmp, 'out-version-missing')
  const args = mainArgs('version-missing', missing)
  args[args.indexOf('--claude') + 1] = join(tmp, 'no-such-dir', 'claude')
  expect(await main(args)).toBe(2)
  for (const d of [out, missing]) expect(existsSync(d)).toBe(false)   // no meta.json, no rows
  expect(worktreeCount()).toBe(0)
})

test('--summarize: two staged passes become runs 1 and 2; a lone folder keeps its summary; mismatches are refused', async () => {
  const [a, b] = [join(tmp, 'pass-a'), join(tmp, 'pass-b')]
  expect(await main(mainArgs('pass-a', a, ['x', 'y']))).toBe(0)
  expect(await withFake({ FAKE_CLAUDE_ANSWER: 'other' }, () => main(mainArgs('pass-b', b, ['x', 'y'])))).toBe(0)
  const both = summarizeDirs([a, b])
  expect(both.split('\n')[0]).toBe(`Claude Code version: ${FAKE_VERSION}`)
  expect(both).toContain(`- run 1: ${a} run 1 (2 rows)`)
  expect(both).toContain(`- run 2: ${b} run 1 (2 rows)`)
  // both runs are kept, side by side: neither folder's run 1 overwrites or merges with the other's
  expect(both).toContain(summaryMarkdown([...rowsOf(a), ...rowsOf(b).map((r) => ({ ...r, run: 2 }))]))
  expect(both).toContain('| success rate | 1.000 | 1.000 | 1.000 | 0.000 |')
  expect(both).toContain('- run 2: 2/2 passed')
  // one folder: its own summary, unchanged
  expect(summarizeDirs([a]).endsWith(summaryMarkdown(rowsOf(a)))).toBe(true)
  // --out writes summary.md; an input folder is never overwritten
  expect(await main(['--summarize', a, b, '--out', join(tmp, 'combined')])).toBe(0)
  expect(readFileSync(join(tmp, 'combined', 'summary.md'), 'utf8')).toBe(both)
  expect(await main(['--summarize', a, b, '--out', a])).toBe(2)
  // each field that makes runs comparable, changed in a copy of b, is refused by name
  for (const [k, v] of [['model', 'claude-sonnet-5-5'], ['effort', 'high'], ['claude_version', '9.9.9 (Claude Code)'],
    ['args', ['-p']], ['jobs', 2], ['prompts_hash', 'f00'], ['cases_hash', 'f00'], ['harness_hash', 'f00']] as const) {
    const c = join(tmp, `pass-c-${k}`)
    mkdirSync(c, { recursive: true })
    writeFileSync(join(c, 'runs.jsonl'), readFileSync(join(b, 'runs.jsonl')))
    writeFileSync(join(c, 'meta.json'), JSON.stringify({ ...JSON.parse(readFileSync(join(b, 'meta.json'), 'utf8')), [k]: v }))
    expect(() => summarizeDirs([a, c])).toThrow(`${k} differs`)
    expect(await main(['--summarize', a, c])).toBe(2)
  }
  // a folder from before the version was recorded, or one missing a file
  const old = join(tmp, 'pass-old')
  mkdirSync(old, { recursive: true })
  writeFileSync(join(old, 'runs.jsonl'), readFileSync(join(b, 'runs.jsonl')))
  const { claude_version: _, ...noVersion } = JSON.parse(readFileSync(join(b, 'meta.json'), 'utf8'))
  writeFileSync(join(old, 'meta.json'), JSON.stringify(noVersion))
  expect(() => summarizeDirs([a, old])).toThrow('has no claude_version (written before they were recorded)')
  rmSync(join(old, 'runs.jsonl'))
  expect(() => summarizeDirs([a, old])).toThrow(`${join(old, 'runs.jsonl')} is missing`)
  rmSync(join(old, 'meta.json'))
  expect(() => summarizeDirs([old])).toThrow(`${join(old, 'meta.json')} is missing`)
  expect(await main(['--summarize'])).toBe(2)
  expect(worktreeCount()).toBe(0)

  // the same pass twice, or a copy of it, is refused
  expect(() => summarizeDirs([a, a])).toThrow(`${a} and ${a} are the same folder`)
  expect(await main(['--summarize', a, a])).toBe(2)
  const copy = join(tmp, 'pass-a-copy')
  cpSync(a, copy, { recursive: true })
  expect(() => summarizeDirs([a, copy])).toThrow(`${a} and ${copy} hold the same pass (same stamp and started)`)
  // two real passes that share a stamp (a reused process id) but not a start time combine
  const twin = join(tmp, 'pass-b-twin')
  cpSync(b, twin, { recursive: true })
  const twinMeta = JSON.parse(readFileSync(join(twin, 'meta.json'), 'utf8'))
  writeFileSync(join(twin, 'meta.json'), JSON.stringify({ ...twinMeta, stamp: JSON.parse(readFileSync(join(a, 'meta.json'), 'utf8')).stamp }))
  expect(summarizeDirs([a, twin])).toContain('Combined from 2 folder(s)')
  expect(await main(['--summarize', a, twin])).toBe(0)
  const { stamp: _s, ...noStamp } = JSON.parse(readFileSync(join(copy, 'meta.json'), 'utf8'))
  writeFileSync(join(copy, 'meta.json'), JSON.stringify(noStamp))
  expect(() => summarizeDirs([copy, a])).toThrow(`${copy} and ${a} hold the same pass (same started)`)
  // --out: never a run folder, under any spelling of its path; an existing summary-only folder may be rewritten
  const before = readFileSync(join(a, 'summary.md'), 'utf8')
  const link = join(tmp, 'pass-a-link')
  symlinkSync(a, link)
  const variant = join(tmp, 'PASS-A')
  for (const o of [link, b, ...(existsSync(variant) ? [variant] : [])]) expect(await main(['--summarize', a, '--out', o])).toBe(2)
  expect(readFileSync(join(a, 'summary.md'), 'utf8')).toBe(before)
  expect(await main(['--summarize', a, b, '--out', join(tmp, 'combined')])).toBe(0)   // rewrites its own summary.md
  // every folder is taken, also one after --out; any other flag is refused
  const o2 = join(tmp, 'combined-2')
  expect(await main(['--summarize', a, '--out', o2, b])).toBe(0)
  expect(readFileSync(join(o2, 'summary.md'), 'utf8')).toBe(both)
  const said: string[] = []
  const err = console.error
  console.error = (...m: unknown[]) => { said.push(m.join(' ')) }
  try { expect(await main(['--summarize', a, b, '--runs', '3'])).toBe(2) } finally { console.error = err }
  expect(said).toEqual(['--summarize takes run folders and --out only, not --runs'])   // named, not read as a folder
})

test('--summarize refuses folders whose row ids differ: a pass run with --ids on a subset', async () => {
  const [full, part] = [join(tmp, 'ids-full'), join(tmp, 'ids-part')]
  const ids = ['i1', 'i2', 'i3', 'i4', 'i5', 'i6', 'i7']
  expect(await main(mainArgs('ids-full', full, ids))).toBe(0)
  expect(await main([...mainArgs('ids-part', part, ids), '--ids', 'i1'])).toBe(0)
  // the count and the folder are named, and no more than the first 5 ids
  expect(() => summarizeDirs([full, part])).toThrow(`row ids differ: 6 only in ${full} (i2, i3, i4, i5, i6, ...)`)
  expect(() => summarizeDirs([part, full])).toThrow(`row ids differ: 6 only in ${full} (i2, i3, i4, i5, i6, ...)`)
  expect(await main(['--summarize', full, part])).toBe(2)
  expect(worktreeCount()).toBe(0)
})

test('no home path in a tracked evals file (paths and plugin names are read at run time)', () => {
  for (const f of ['replay.ts', 'replay.test.ts', 'fake-claude.ts', 'extract.ts', 'copy-hidden.sh', 'CONTRACT.md']) {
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
  expect(rows[1]!.budget_usd).toBe(0)   // never started
  expect(perRun(rows)[0]!.n).toBe(0)
  const code = await withFake({ FAKE_CLAUDE_ERROR: 'Claude AI usage limit reached' }, () =>
    main(['--prompts', f, '--cases', cases, '--worktrees', wt, '--claude', FAKE.join(' '), '--runs', '1',
      '--max-cost-usd', '10', '--out', join(tmp, 'out3b')]))
  expect(code).toBe(3)
  expect(worktreeCount()).toBe(0)
})

test('API connection error: the row is api_error, nothing after it runs, main exits 3; another error stays run_error', async () => {
  const f = promptsFile('api-error.jsonl', [prompt('a', 'true'), prompt('b', 'true')])
  const down = 'API Error: Unable to connect to API: SSL certificate has expired'
  const rows = await withFake({ FAKE_CLAUDE_ERROR: down }, () => replay(loadPrompts(f), opts('out-api')))
  expect(rows.map((r) => r.status)).toEqual(['api_error', 'api_error'])
  expect(rows[0]!.error).toBe(down)
  expect(rows[1]!.budget_usd).toBe(0)   // never started
  expect(perRun(rows)[0]!.n).toBe(0)
  expect(summaryMarkdown(rows)).toContain('2 stopped by an API connection error')
  const code = await withFake({ FAKE_CLAUDE_ERROR: down }, () =>
    main(['--prompts', f, '--cases', cases, '--worktrees', wt, '--claude', FAKE.join(' '), '--runs', '1',
      '--max-cost-usd', '10', '--out', join(tmp, 'out-api-b')]))
  expect(code).toBe(3)
  expect(worktreeCount()).toBe(0)
  for (const [i, e] of ['API Error: 500 Internal server error', 'API Error: Request timed out'].entries()) {
    const other = await withFake({ FAKE_CLAUDE_ERROR: e }, () => replay(loadPrompts(f), opts(`out-api-c${i}`)))
    expect(other.map((r) => r.status)).toEqual(['run_error', 'run_error'])   // no stop: the next row still runs
  }
  // No result event, the error on stderr only: the same stop.
  const bare = await withFake({ FAKE_CLAUDE_NO_RESULT: '1', FAKE_CLAUDE_STDERR: 'API Error: Unable to connect to API (ECONNREFUSED)' }, () =>
    replay(loadPrompts(f), opts('out-api-d')))
  expect(bare.map((r) => r.status)).toEqual(['api_error', 'api_error'])
  expect(bare[1]!.budget_usd).toBe(0)
  // -j 2: b is still in its setup when a sets the stop, so b's claude never starts.
  const slow = [prompt('a', 'true'), prompt('b', 'true', { setup: 'sleep 1.5' })]
  const par = await withFake({ FAKE_CLAUDE_ERROR: down }, () => replay(slow, opts('out-api-e', { jobs: 2 })))
  expect(par.find((r) => r.id === 'b')).toMatchObject({ status: 'api_error', budget_usd: 0, num_turns: null })
  expect(worktreeCount()).toBe(0)
})

// ---- P1-7: the fake developer's reply turn, and the rewritten arm ----
const ANSWER = 'the second config, and keep the old name'
/** The fake's log lines of one row's process, in order: [turn, message]. */
const conversation = (log: string, id: string) => {
  const calls = logLines(log)
  const pid = calls.find((c) => c.prompt.startsWith(`task ${id}:`))?.pid
  return calls.filter((c) => c.pid === pid).map((c) => [c.turn, c.prompt])
}

test('reply turn: the written answer, word for word, once, on the same process, when the first turn ends on a question', async () => {
  const log = join(tmp, 'fake-reply.log')
  const rows = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ANSWERS: JSON.stringify(['Which config should I change?', 'Done.']) }, () =>
    replay([prompt('ans', 'grep -q Done "$ANSWER"', { answer: ANSWER }), prompt('none', 'true')], opts('out-reply')))
  // the whole conversation counted once: the last result's running totals; turns summed over the two results
  expect(rows[0]).toMatchObject({ id: 'ans', status: 'ok', success: true, asked: true, replied_main: true, asked_again: false,
    replied_gate: false, num_turns: 6, total_cost_usd: 0.085, cache_read_tokens: 42000, cache_write_tokens: 10400, wingman_cost_usd: 0 })
  expect(conversation(log, 'ans')).toEqual([[1, 'task ans: make the change'], [2, ANSWER]])
  // one process, one --max-budget-usd: the row's budget covers both turns
  expect(logLines(log).filter((c) => c.prompt === ANSWER)[0].argv.join(' ')).toContain('--max-budget-usd 5')
  // the check runs after the last turn; the answer file holds every turn's answer
  expect(readFileSync(join(tmp, 'out-reply', 'ans-r1.answer.txt'), 'utf8')).toBe('Which config should I change?\n\nDone.')
  // no answer written: no reply, the question is still counted
  expect(rows[1]).toMatchObject({ id: 'none', status: 'ok', asked: true, replied_main: false, num_turns: 3, total_cost_usd: 0.0425 })
  expect(conversation(log, 'none')).toEqual([[1, 'task none: make the change']])
  expect(summaryMarkdown(rows)).toContain("2 ended on a question, 1 got the developer's reply (0 asked again), 0 answered Wingman's question")
  expect(worktreeCount()).toBe(0)
})

test('reply turn: a second question gets no reply; no question, or an error, gets none at all', async () => {
  const log = join(tmp, 'fake-reply2.log')
  const again = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ANSWERS: JSON.stringify(['Which config?', 'And which name?', 'Done.']) }, () =>
    replay([prompt('again', 'true', { answer: ANSWER })], opts('out-reply2')))
  expect(again[0]).toMatchObject({ status: 'ok', replied_main: true, asked_again: true, num_turns: 6 })
  expect(conversation(log, 'again')).toEqual([[1, 'task again: make the change'], [2, ANSWER]])
  const quiet = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ANSWER: 'Done. Anything else?' }, () =>
    replay([prompt('quiet', 'true', { answer: ANSWER })], opts('out-reply3')))
  expect(quiet[0]).toMatchObject({ status: 'ok', asked: true, replied_main: true })   // "Anything else?" is a question too
  const done = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ANSWER: 'Done.' }, () =>
    replay([prompt('done', 'true', { answer: ANSWER })], opts('out-reply4')))
  expect(done[0]).toMatchObject({ status: 'ok', asked: false, replied_main: false, num_turns: 3 })
  expect(conversation(log, 'done')).toEqual([[1, 'task done: make the change']])
  const err = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_ERROR: 'Which file did you mean?' }, () =>
    replay([prompt('err', 'true', { answer: ANSWER })], opts('out-reply5')))
  expect(err[0]).toMatchObject({ status: 'run_error', replied_main: false })
  expect(conversation(log, 'err')).toEqual([[1, 'task err: make the change']])
  expect(worktreeCount()).toBe(0)
})

test('timeout is per turn: the clock restarts when the reply is sent; a reply turn over the limit still times out', async () => {
  const env = { FAKE_CLAUDE_ANSWERS: JSON.stringify(['Which config?', 'Done.']) }
  // each turn 600 ms, 1,000 ms per turn: 1,200 ms in all, under the limit turn by turn
  const ok = await withFake({ ...env, FAKE_CLAUDE_TURN_MS: '[600, 600]' }, () =>
    replay([prompt('slow2', 'true', { answer: ANSWER })], opts('out-turn-ok', { timeoutMs: 1000, killAfterMs: 200 })))
  expect(ok[0]).toMatchObject({ status: 'ok', replied_main: true, num_turns: 6 })
  expect(ok[0]!.wall_ms).toBeGreaterThan(1000)
  const late = await withFake({ ...env, FAKE_CLAUDE_TURN_MS: '[100, 3000]' }, () =>
    replay([prompt('slow3', 'true', { answer: ANSWER })], opts('out-turn-late', { timeoutMs: 1000, killAfterMs: 200 })))
  expect(late[0]).toMatchObject({ status: 'timeout', replied_main: true })
  expect(worktreeCount()).toBe(0)
})

// A reply turn that ends with no result of its own: the row has no result, as a single turn with none had before P1-7.
const ASKS = { FAKE_CLAUDE_ANSWERS: JSON.stringify(['Which config?', 'Done.']) }
test('reply turn with no result, usage limit: the row is limit and the pass stops', async () => {
  const rows = await withFake({ ...ASKS, FAKE_CLAUDE_NO_RESULT: '2', FAKE_CLAUDE_STDERR: 'Claude AI usage limit reached' }, () =>
    replay([prompt('lim1', 'true', { answer: ANSWER }), prompt('lim2', 'true')], opts('out-noresult-limit')))
  expect(rows.map((r) => [r.id, r.status, r.replied_main, r.total_cost_usd, r.budget_usd])).toEqual([
    ['lim1', 'limit', true, 0, 5], ['lim2', 'limit', false, 0, 0]])   // lim2 never started
  expect(rows[0]!.error).toContain('usage limit reached')
  expect(worktreeCount()).toBe(0)
})

test('reply turn with no result, timeout: the row is timeout and keeps its reservation', async () => {
  // 5.6 cap: if the first row's $5 reservation were settled to turn 1's cost, the second would start on $5, not $0.60
  const rows = await withFake({ ...ASKS, FAKE_CLAUDE_TURN_MS: '[0, 5000]' }, () =>
    replay([prompt('to1', 'true', { answer: ANSWER }), prompt('to2', 'true')],
      opts('out-noresult-timeout', { maxCostUsd: 5.6, timeoutMs: 800, killAfterMs: 200 })))
  expect(rows.map((r) => [r.id, r.status, r.replied_main, r.total_cost_usd, r.budget_usd])).toEqual([
    ['to1', 'timeout', true, 0, 5], ['to2', 'ok', false, 0.0425, 0.6]])
  expect(worktreeCount()).toBe(0)
})

test('reply turn with no result, crash: the row is process and keeps its reservation', async () => {
  const rows = await withFake({ ...ASKS, FAKE_CLAUDE_NO_RESULT: '2' }, () =>
    replay([prompt('cr1', 'true', { answer: ANSWER }), prompt('cr2', 'true')], opts('out-noresult-crash', { maxCostUsd: 5.6 })))
  expect(rows.map((r) => [r.id, r.status, r.success, r.replied_main, r.total_cost_usd, r.budget_usd])).toEqual([
    ['cr1', 'process', false, true, 0, 5], ['cr2', 'ok', true, false, 0.0425, 0.6]])
  expect(rows[0]!.error).toContain('fake claude: crashed')
  expect(worktreeCount()).toBe(0)
})

const READING = (r: object = {}) => JSON.stringify({ workflow: 'change', task_type: null, ask: null, second_job: null, size: 'small',
  risk_high: false, continues_previous: false, ...r })
const ASKING = READING({ workflow: 'diagnose', ask: { slot: 'symptom', question: 'What do you see?' } })

test('rewritten arm: Wingman asks, the written answer goes under its slot; with none, the skip path; one record per row', async () => {
  const config = await loadConfig()
  const log = join(tmp, 'fake-rw.log')
  const out = join(tmp, 'out-rw')
  const rows = await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_READING: ASKING }, () =>
    replay([prompt('g', 'true', { answer: ANSWER }), prompt('s', 'true')], opts('out-rw', { arm: 'rewritten', config })))
  expect(rows.map((r) => [r.id, r.status, r.replied_gate, r.replied_main, r.wingman_cost_usd])).toEqual([
    ['g', 'ok', true, false, 0.0004], ['s', 'ok', false, false, 0.0004]])
  expect(conversation(log, 'g')).toEqual([[1, `task g: make the change\nsymptom: ${ANSWER}`]])
  expect(conversation(log, 's')).toEqual([[1, 'task s: make the change']])   // runOnce's skip path: an empty answer adds nothing
  const recs = readFileSync(join(out, 'decisions.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l))
  expect(recs.map((r) => [r.id, r.run, r.asked_question, r.pass_through, r.prompt_text, r.rewritten_text])).toEqual([
    ['g', 1, true, false, null, null], ['s', 1, true, false, null, null]])
  for (const r of recs) {
    expect(Object.keys(r).sort()).toEqual(['added', 'asked_question', 'chars_added', 'classifier_call', 'enhancer_latency_ms', 'id',
      'pass_through', 'prompt_text', 'reason', 'rewritten_text', 'rules_ms', 'run', 'sent_chars', 'side'])
    expect(r.classifier_call).toMatchObject({ outcome: 'ok', cost_usd: 0.0004 })
    expect(typeof r.rules_ms).toBe('number')
    expect([r.added, r.side]).toEqual([[], false])
  }
  expect(recs.map((r) => r.sent_chars)).toEqual([`task g: make the change\nsymptom: ${ANSWER}`.length, 'task s: make the change'.length])
  expect(readFileSync(join(out, 'decisions.jsonl'), 'utf8')).not.toContain('make the change')   // no text in the records
  expect(perRun(rows)[0]!.cost_total_usd).toBeCloseTo(2 * (0.0425 + 0.0004), 10)   // Wingman's own call is counted
  expect(worktreeCount()).toBe(0)
})

test('--policy: the override reaches prepare(), a change row goes as a brief, a question row as typed; meta.json records it', async () => {
  const run = async (name: string, reading: string) => {
    const log = join(tmp, `fake-${name}.log`), out = join(tmp, name)
    expect(await withFake({ FAKE_CLAUDE_LOG: log, FAKE_CLAUDE_READING: reading }, () =>
      main([...mainArgs(name, out, [name]), '--arm', 'rewritten', '--policy', 'diagnose=brief,change=brief']))).toBe(0)
    const rec = JSON.parse(readFileSync(join(out, 'decisions.jsonl'), 'utf8'))
    return { sent: logLines(log)[0].prompt as string, rec, meta: JSON.parse(readFileSync(join(out, 'meta.json'), 'utf8')) }
  }
  const change = await run('pol-change', READING())
  expect(change.meta.policy).toEqual({ change: 'brief', diagnose: 'brief' })   // in the config's workflow order
  expect(change.rec.reason).toBe('brief')
  expect(change.sent).not.toBe('task pol-change: make the change')
  expect(change.sent).toContain('task pol-change: make the change')   // the developer's words travel whole
  expect(change.rec.sent_chars).toBe(change.sent.length)
  const question = await run('pol-question', READING({ workflow: 'question' }))
  expect(question.rec.reason).toBe('as typed')
  expect(question.sent).toBe('task pol-question: make the change')
  // the shipped config is untouched: without --policy, a change row goes as typed
  const plainLog = join(tmp, 'fake-pol-none.log')
  expect(await withFake({ FAKE_CLAUDE_LOG: plainLog, FAKE_CLAUDE_READING: READING() }, () =>
    main([...mainArgs('pol-none', join(tmp, 'pol-none'), ['pol-none']), '--arm', 'rewritten']))).toBe(0)
  expect(conversation(plainLog, 'pol-none')).toEqual([[1, 'task pol-none: make the change']])
  expect(JSON.parse(readFileSync(join(tmp, 'pol-none', 'meta.json'), 'utf8')).policy).toEqual({})
  expect(worktreeCount()).toBe(0)
})

test('--policy refuses an unknown workflow, a policy other than pass, facts or brief, a repeat, and the plain arm', async () => {
  const config = await loadConfig()
  expect(parsePolicy(undefined, config)).toEqual({})
  expect(parsePolicy('write=facts,change=pass', config)).toEqual({ change: 'pass', write: 'facts' })
  for (const [bad, msg] of [['build=brief', 'build is not a workflow'], ['=brief', 'is not a workflow'], ['change=rewrite', 'the policy is pass, facts or brief'],
    ['change', 'the policy is pass, facts or brief'], ['change=brief=x', 'the policy is pass, facts or brief'], ['change=brief,change=pass', 'change is given twice']]) {
    expect(() => parsePolicy(bad, config)).toThrow(msg)
  }
  const log = join(tmp, 'fake-pol-bad.log')
  const said: string[] = []
  const err = console.error
  console.error = (...m: unknown[]) => { said.push(m.join(' ')) }
  try {
    await withFake({ FAKE_CLAUDE_LOG: log }, async () => {
      expect(await main([...mainArgs('pol-bad1', join(tmp, 'pol-bad1'), ['x']), '--arm', 'rewritten', '--policy', 'build=brief'])).toBe(2)
      expect(await main([...mainArgs('pol-bad2', join(tmp, 'pol-bad2'), ['x']), '--arm', 'rewritten', '--policy', 'change=rewrite'])).toBe(2)
      expect(await main([...mainArgs('pol-bad3', join(tmp, 'pol-bad3'), ['x']), '--policy', 'change=brief'])).toBe(2)   // plain by default
      expect(await main([...mainArgs('pol-bad4', join(tmp, 'pol-bad4'), ['x']), '--arm', 'plain', '--policy', 'change=brief'])).toBe(2)
    })
  } finally { console.error = err }
  expect(said.filter((m) => m === '--policy is for --arm rewritten only').length).toBe(2)
  expect(logLines(log).length).toBe(0)   // nothing started
  for (const d of ['pol-bad1', 'pol-bad2', 'pol-bad3', 'pol-bad4']) expect(existsSync(join(tmp, d, 'meta.json'))).toBe(false)
})

test('--summarize refuses rewritten passes with different policies; the same policy in another order combines', async () => {
  const pass = async (name: string, policy: string) => {
    expect(await main([...mainArgs(name, join(tmp, name), ['x']), '--arm', 'rewritten', '--policy', policy])).toBe(0)
    return join(tmp, name)
  }
  const a = await pass('pol-a', 'change=brief,diagnose=brief')
  const b = await pass('pol-b', 'change=brief')
  const c = await pass('pol-c', 'diagnose=brief,change=brief')
  expect(() => summarizeDirs([a, b])).toThrow('config_hash differs')
  expect(await main(['--summarize', a, b])).toBe(2)
  expect(summarizeDirs([a, c])).toContain('rewritten arm')
  expect(worktreeCount()).toBe(0)
})

test('the reply turn is the same in both arms: same flags, same second message', async () => {
  const config = await loadConfig()
  const [lp, lr] = [join(tmp, 'fake-same-p.log'), join(tmp, 'fake-same-r.log')]
  const env = { FAKE_CLAUDE_ANSWERS: JSON.stringify(['Which config?', 'Done.']), FAKE_CLAUDE_READING: READING() }
  const p = await withFake({ ...env, FAKE_CLAUDE_LOG: lp }, () => replay([prompt('same', 'true', { answer: ANSWER })], opts('out-same-p')))
  const r = await withFake({ ...env, FAKE_CLAUDE_LOG: lr }, () =>
    replay([prompt('same', 'true', { answer: ANSWER })], opts('out-same-r', { arm: 'rewritten', config })))
  expect(conversation(lp, 'same')).toEqual(conversation(lr, 'same'))   // the reading asks nothing: the text goes as typed
  const argv = (l: string) => logLines(l).map((c) => c.argv.join(' '))
  expect(argv(lr)).toEqual(argv(lp))
  expect([p[0]!.replied_main, r[0]!.replied_main, r[0]!.replied_gate]).toEqual([true, true, false])
})

test('--arm: meta.json records the arm and the config hash; --summarize refuses mixed arms; a folder with no arm is plain', async () => {
  const [p, r] = [join(tmp, 'arm-p'), join(tmp, 'arm-r')]
  expect(await main(mainArgs('arm-p', p, ['x']))).toBe(0)
  expect(await main([...mainArgs('arm-r', r, ['x']), '--arm', 'rewritten'])).toBe(0)
  const meta = (d: string) => JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8'))
  expect([meta(p).arm, meta(r).arm]).toEqual(['plain', 'rewritten'])
  expect(meta(r).config_hash).toMatch(/^[0-9a-f]+$/)
  expect(existsSync(join(r, 'decisions.jsonl'))).toBe(true)
  expect(existsSync(join(p, 'decisions.jsonl'))).toBe(false)
  expect(() => summarizeDirs([p, r])).toThrow('arm differs')
  expect(await main(['--summarize', p, r])).toBe(2)
  const copy = (from: string, name: string, change: (m: any) => object) => {
    const d = join(tmp, name)
    mkdirSync(d, { recursive: true })
    writeFileSync(join(d, 'runs.jsonl'), readFileSync(join(from, 'runs.jsonl')))
    writeFileSync(join(d, 'meta.json'), JSON.stringify(change({ ...meta(from), started: `${meta(from).started}-${name}` })))
    return d
  }
  const old = copy(p, 'arm-old', ({ arm: _, ...m }) => m)   // written before the arm was recorded: plain
  expect(summarizeDirs([p, old])).toContain('plain arm')
  expect(() => summarizeDirs([r, old])).toThrow('arm differs')
  const r2 = copy(r, 'arm-r2', (m) => ({ ...m, config_hash: 'f00' }))
  expect(() => summarizeDirs([r, r2])).toThrow('config_hash differs')
  expect(summarizeDirs([r, copy(r, 'arm-r3', (m) => m)])).toContain('rewritten arm')
  expect(summarizeDirs([p, copy(p, 'arm-p2', (m) => ({ ...m, config_hash: 'f00' }))])).toContain('plain arm')   // plain never reads it
  expect(await main([...mainArgs('arm-bad', join(tmp, 'arm-bad'), ['x']), '--arm', 'both'])).toBe(2)
  expect(worktreeCount()).toBe(0)
})

test('--estimate: a plain pass costs the baseline, plus up to each answered question row again; rewritten adds the classifier', async () => {
  const r = (id: string, cost: number, asked: boolean) => ({ id, total_cost_usd: cost, asked }) as RunRow
  const ps = [prompt('a', 'true', { answer: 'x' }), prompt('b', 'true'), prompt('c', 'true', { answer: 'y' })]
  // pass 1: a and b asked (b has no answer); pass 2: a and c asked
  const e = estimate([[r('a', 2, true), r('b', 3, true), r('c', 1, false)], [r('a', 4, true), r('b', 3, false), r('c', 1, true)]], ps)
  expect([e.base, e.replies, e.plain]).toEqual([7, [1, 2], { low: 7, high: 7 + (2 + 5) / 2 }])
  expect(e.rewritten.low).toBeCloseTo(7 + 3 * CLASSIFIER_USD_PER_CALL, 12)
  expect(e.rewritten.high - e.rewritten.low).toBeCloseTo(3.5, 12)
  expect(await main(['--prompts', promptsFile('est.jsonl', ps), '--estimate', join(tmp, 'no-such-pass')])).toBe(2)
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
