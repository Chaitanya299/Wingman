// Replay the evaluation set: one headless claude run per prompt, each in its own git worktree.
//   bun run evals/replay.ts --max-cost-usd 40 [--runs 3] [--ids a,b] [-j 1] [--arm plain|rewritten]
//                           [--policy change=brief,diagnose=brief]   rewritten only: per-workflow policy over config/
//   bun run evals/replay.ts --check-baseline   each check must fail at its commit, fail on wrong.txt, pass on the reference
//   bun run evals/replay.ts --estimate [pass folders]   expected cost per pass for each arm, from the baseline's passes
// Arms (evals/CONTRACT.md, P1-7): plain sends the prompt as typed; rewritten sends what Wingman's prepare() makes of it
// (gate, classifier, rewriter), with everything else identical. In both, a fake developer sends the row's written
// `answer`, word for word, at most once when the main session's first turn ends on a question (asks()), as a second
// user message on the same process; the rewritten arm also sends it, at most once, to Wingman's own question.
// Options: --prompts evals/prompts.jsonl  --cases evals/cases  --out evals/runs/<stamp>
//          --worktrees <dir>  (default: ~/jarvis-worktrees for ~/jarvis, ~/wingman-worktrees for every other repo)
//          --claude "<command>"  (default: claude; tests use "bun evals/fake-claude.ts")
// Per run it records: check passed, turns, total cost, cache read and write tokens, start-up time (launch to the
// first JSON event), wall time. Method from prompt-enhancer/evals/fair.py: child_env(), the --max-cost-usd budget
// gate (reserve before a run, settle to the real cost after), stop on a usage limit, N runs per prompt. It also stops on
// an API connection error (status api_error): one network blip would otherwise fail every row after it in seconds.
// Start-up times are comparable only at -j 1: parallel runs share the CPU.
// Output (prompt text, streams, answers) goes to evals/runs/, which is git-ignored: the repo is public.
// Accepted residual risks (lead, round 3): scrub() keeps a key that follows a `/` (as in a URL path) as a path; and
// --check-baseline's reference step runs in the worktree its earlier steps touched (hidden tests copied in), while a
// real replay checks a clean worktree once. And (the developer, 5 Dec 2026, "Accept it") the 7 portfolio rows' project
// hook (.claude/helpers/hook-handler.cjs) appends one line per hook event to $HOME/.claude-hook-debug.log, the
// developer's own existing file. Not removable without losing the sign-in: Claude Code still updates ~/.claude.json
// and its local state.
// Settings (the developer, 5 Dec 2026, "Project settings only"): each run loads only the repo's tracked
// .claude/settings.json (--setting-sources project), so the user's settings (the rtk hook, user allow rules, plugins)
// and every settings.local.json (a worktree reads the main checkout's) stay out. Both arms run the same way.
// Also off in every run: auto memory (CLAUDE_CODE_DISABLE_AUTO_MEMORY=1; it reads and writes the main repo's memory
// folder under ~/.claude), every plugin the row's tracked settings enable, and the home folder's CLAUDE.md (the
// developer, 5 Dec 2026, "Exclude it"); both through one --settings JSON built per row (rowSettings()). A fallback
// model in the project settings is not overridden: a row whose main session ran on another model is counted.
// Accepted (lead, round 6): the stafflo row's `ls *` can list file names outside the worktree; portfolio's agent-teams
// env key and statusLine are the repo's own choices; with Jarvis's Read() deny rules, a compound `cd x && cat y` needs
// approval, which -p denies.
// Built-in tools that act outside the run are denied (lead, after the smoke run's init event listed 26 tools; plan/10:
// runs stay silent and contained): see OUTSIDE_TOOLS.
//   bun run evals/replay.ts --snapshot   one line per repo in the set: HEAD, worktrees, refs, stashes, status (read-only)
//   bun run evals/replay.ts --summarize <dir> [<dir> ...] [--out <dir>]   one summary over staged passes (evals/CONTRACT.md)
// Each replay records the Claude Code version (`<claude> --version`, run once at the start) in meta.json and summary.md,
// each row the version its init event reports, and meta.json hashes of the prompt file, the cases tree and the harness.
// --summarize refuses folders that differ in any of SAME_FIELDS or in arm (a folder with no arm is plain: it predates
// the rewritten arm), rewritten folders that differ in config_hash (the toml plus --policy), the same pass twice, and
// a pass with a row on another version; such a pass is rerun whole. Across arms, evals/compare.ts compares.
// Known limit: run()'s timeout (the 30 s one on --version included) cannot end a grandchild in its own process group
// that keeps stdout open; the harness then waits for it.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import type { Subprocess } from 'bun'
import type { ClaudeJsonResult, DecisionLogEvent, ModelUsage, Policy, TaskType } from '../engine/types.ts'
import { CONFIG_PATH, loadConfig, newSession, prepare, type Config, type HaikuOptions, type Ready } from '../engine/pipeline.ts'

const HOME = homedir()
export const JARVIS = join(HOME, 'jarvis')
export const JARVIS_PY = join(JARVIS, '.venv', 'bin', 'python')

// ---- Run settings: every claude flag lives here (docs/sprint4/verified-flags.md rows 1 to 3) ----
export const MODEL = 'claude-opus-5-5'  // the developer's baseline model (4 Dec 2026), full id so runs repeat
export const EFFORT = 'xhigh'           // passed explicitly, not taken from ~/.claude/settings.json
export const PERMISSION_MODE = 'acceptEdits'
export const PER_RUN_BUDGET_USD = 5     // --max-budget-usd: a client-side estimate, "spend can pass the cap"
export const MIN_RUN_BUDGET_USD = 0.5   // less headroom than this under --max-cost-usd: the run is not started
/** Jarvis's self-checks, pre-approved so a headless run can run them. tests/test_* only:
 *  tests/router-eval/run_eval.py would start about 120 nested claude -p runs. */
export const JARVIS_ALLOWED_TOOLS = ['Bash(python3 tests/test_*)', `Bash(${JARVIS_PY} tests/test_*)`, 'Bash(sh tests/test_*)']
/** Network and install commands, denied bare, with arguments, and in the `rtk <cmd>` form. The user's rtk hook no longer
 *  loads (--setting-sources project); the list stays (lead, round 5) as a guard against a project's own allow rules
 *  and a hook that approves by itself: deny rules beat a hook's "allow" (docs, permissions: "Precedence among rules,
 *  hooks, and mods"). */
const DENIED_COMMANDS = ['curl', 'wget', 'pip install', 'pip3 install', 'python3 -m pip', 'python -m pip', 'uv pip install',
  'uv add', 'pipx install', 'npm install', 'npm i', 'npm ci', 'pnpm install', 'pnpm add', 'yarn install', 'yarn add',
  'bun install', 'bun add', 'npx -y', 'npx --yes', 'brew', 'cargo install', 'go install', 'go get', 'docker pull', 'gh',
  'ssh', 'scp', 'git push', 'git clone', 'git fetch', 'git pull', 'claude',
  join(HOME, '.claude', 'skills', 'gstack', 'browse', 'dist', 'browse')]   // a browser; the user's local allow rules name it
/** Denied with no space before the `*`, so a deny rule matches at least what an allow rule of that form matches:
 *  `Bash(npx claude-flow*)` and `Bash(npx @claude-flow*)` (portfolio's project settings) match `npx claude-flow@alpha …`;
 *  `node .claude/` (portfolio) would run any JS file the run writes there. Jarvis's project settings pre-approve its
 *  scripts: proactive.py speaks, notifies, fetches the weather, runs `gh` and writes ~/.cache/jarvis; look.sh takes a
 *  screen capture; project-status.sh runs git in every repo of projects.txt. */
const DENIED_PREFIXES = ['npx claude-flow', 'npx @claude-flow', 'ollama pull', 'tailscale', 'node .claude/',
  './scripts/proactive.py', './scripts/look.sh', './scripts/project-status.sh']
// MCP servers that project settings pre-approve: claude-flow (portfolio; spawns agents; the developer, 5 Dec 2026: "Deny
// in eval runs"), voicemode (Jarvis; speaks) and brain (Jarvis; reads files outside the worktree). No MCP server loads
// anyway (--strict-mcp-config); the rules cover one that slips through.
/** Built-in tools that reach outside the run, denied by bare tool name (`claude --help`: "Bash(git *) Edit"). The other
 *  14 the smoke run listed (Bash, Read, Edit, Write, NotebookEdit, Task, ToolSearch, Skill, TaskStop, Monitor, ListAgents,
 *  CronList, McpTaskCheck, ReportFindings) act inside it and stay. */
export const OUTSIDE_TOOLS = [
  'PushNotification', 'RemoteTrigger', 'CronCreate', 'CronDelete', 'ScheduleWakeup',   // notify, or schedule work later
  'PublishPlugin', 'ShareOnboardingGuide', 'DesignSync', 'SendMessage',                // publish, upload or message
  'EnterWorktree', 'ExitWorktree',                                                     // worktrees in the shared .git
  'Workflow',                                                                          // fans out many agents (cost)
]
export const DISALLOWED_TOOLS = ['WebFetch', 'WebSearch', ...OUTSIDE_TOOLS, 'mcp__claude-flow__*', 'mcp__voicemode__*', 'mcp__brain__*', 'Bash(rtk proxy *)',
  ...DENIED_COMMANDS.flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`, `Bash(rtk ${c})`, `Bash(rtk ${c} *)`]),
  ...DENIED_PREFIXES.flatMap((c) => [`Bash(${c}*)`, `Bash(rtk ${c}*)`])]
export function claudeArgs(o: { allowedTools?: string[]; budgetUsd?: number; extraDeny?: string[]; settings?: string } = {}): string[] {
  const tools = o.allowedTools ?? JARVIS_ALLOWED_TOOLS
  return [
    '-p',                                              // prompt comes on stdin, as tools/judge/judge.py sends it
    // Each stdin line is a user message, so the fake developer's reply is a second message on the same process, with
    // the same flags in both arms. Docs (agent-sdk/cost-tracking, "Track costs in streaming input mode"): "one query()
    // call carries multiple user turns and each turn emits its own result message"; total_cost_usd and modelUsage
    // "carry the running total for the whole call so far". headless, "Background tasks at exit": the run ends once
    // Claude finishes its turn "and stdin has closed".
    '--input-format', 'stream-json',
    '--output-format', 'stream-json', '--verbose',     // stream: first event gives start-up time; last is the json result
    '--model', MODEL, '--effort', EFFORT,
    '--permission-mode', PERMISSION_MODE,              // never bypassPermissions; never --bare (plan sign-in, hooks, CLAUDE.md)
    ...(tools.length ? ['--allowedTools', tools.join(',')] : []),
    '--disallowedTools', [...DISALLOWED_TOOLS, ...(o.extraDeny ?? [])].join(','),
    '--max-budget-usd', String(o.budgetUsd ?? PER_RUN_BUDGET_USD),
    // No MCP in any eval run (the developer, 5 Dec 2026): with no --mcp-config, no server loads, user-scope or .mcp.json
    // (claude-flow and voicemode would fetch @latest packages at every start).
    '--strict-mcp-config',
    // Nothing saved under ~/.claude/projects (the developer, 5 Dec 2026, "Don't save them"; verified-flags row 9).
    // A reply turn is a second message on the same process, so nothing needs --resume.
    '--no-session-persistence',
    // Only the repo's tracked .claude/settings.json (the developer, 5 Dec 2026, "Project settings only"). `claude --help`
    // 2.1.332: "Comma-separated list of setting sources to load (user, project, local)."
    '--setting-sources', 'project',
    // The run-time settings, one JSON (rowSettings()). --settings loads as the flag source, after the project source,
    // so its values win (2.1.332: sources merge in the order user, project, local, flag, policy).
    '--settings', o.settings ?? runSettings({}),
  ]
}

/** The `--settings` JSON: each plugin `enabled` names turned off, and the home folder's CLAUDE.md excluded
 *  (`claudeMdExcludes`: absolute paths or globs, matched against the absolute path of User, Project and Local memory
 *  files). Built at run time, so no path or plugin name is written into this file. */
export function runSettings(enabled: Record<string, unknown>): string {
  return JSON.stringify({ enabledPlugins: Object.fromEntries(Object.keys(enabled).map((k) => [k, false])),
    claudeMdExcludes: [join(HOME, 'CLAUDE.md')] })
}

/** What the row's tracked project settings (read at its commit) need undone for the run:
 *  - deny rules for their additionalDirectories (Jarvis's list other repos' main checkouts): with acceptEdits those
 *    would be readable and writable with no prompt;
 *  - the --settings JSON, with every plugin they enable turned off.
 *  A settings file that does not parse is skipped by Claude Code too. */
export async function rowSettings(repo: string, commit: string, wt: string): Promise<{ deny: string[]; settings: string }> {
  const r = await run(['git', '-C', repo, 'show', `${commit}:.claude/settings.json`])
  let tracked: any = {}
  try { tracked = r.code === 0 ? JSON.parse(r.out) ?? {} : {} } catch { /* skipped */ }
  const dirs: unknown = tracked.permissions?.additionalDirectories
  const deny = (Array.isArray(dirs) ? dirs : []).flatMap((d) => {
    const abs = resolve(wt, String(d).replace(/^~(?=\/|$)/, HOME))
    return abs === wt || abs.startsWith(`${wt}/`) ? [] : [`Read(/${abs}/**)`, `Edit(/${abs}/**)`]   // `//path`: absolute
  })
  const plugins = tracked.enabledPlugins
  return { deny, settings: runSettings(plugins && typeof plugins === 'object' && !Array.isArray(plugins) ? plugins : {}) }
}

/** The claude run's environment: childEnv(), no PWD, OLDPWD or INIT_CWD (they would tell the run where the harness and
 *  the case folders are), and switches so nothing is fetched or written outside the worktree by the tools it starts. */
export function runEnv(env: Record<string, string | undefined>): Record<string, string> {
  const e = childEnv(env)
  for (const k of ['PWD', 'OLDPWD', 'INIT_CWD']) delete e[k]
  return { ...e,
    CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',          // no memory from, or written to, ~/.claude/projects/<main repo>/memory
    PYTHONDONTWRITEBYTECODE: '1',                   // python it starts (Jarvis's ~/jarvis/.venv/bin/python) writes no __pycache__
    PYTEST_ADDOPTS: '-p no:cacheprovider',         // pytest it runs writes no .pytest_cache
    npm_config_offline: 'true',                    // npm and npx never fetch a package
  }
}
export const RUN_TIMEOUT_MS = 20 * 60_000
export const CHECK_TIMEOUT_MS = 5 * 60_000
export const CHECK_RERUNS = 3           // a check whose two results differ runs this many more times
const LIMIT_RE = /usage limit|rate limit|limit reached|out of (extra )?usage/i
/** A result that never reached the API: the connection errors of code.claude.com/docs/en/errors ("Unable to connect to
 *  API" and the coded forms listed under it), as -p reports them. Not "Request timed out" (lead, P0-4c): one long run
 *  can hit the request deadline, and it stays run_error. */
const API_DOWN_RE = /^API Error: (Unable to connect to API|Connection refused|Can't reach the API server|No internet route|Couldn't connect through your proxy|Connection dropped)/
export const TASK_TYPES = ['quick_edit', 'bug_fix', 'debug', 'performance', 'security', 'feature', 'ui_change',
  'api_integration', 'refactor', 'migration', 'tests', 'codebase_question', 'concept_question', 'design_decision',
  'planning', 'code_review', 'writing', 'data_script', 'devops_config', 'housekeeping', 'progress'] as const satisfies readonly TaskType[]

/** Ported from tools/judge/judge.py child_env(), widened by verified-flags row 11 and the lead (4 Dec 2026): no
 *  ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN or ANTHROPIC_PROFILE, no CLAUDE* variable except CLAUDE_CODE_OAUTH_TOKEN
 *  (so the plan sign-in is used, the plugin sees a headless run, and an inherited CLAUDE_CODE_SIMPLE=1 can't make it
 *  bare), no EVAL_* (fair.py run_eval drops them: EVAL_PROMPT_ENHANCER_MODE would switch the plugin on), and no npm_*
 *  (`bun run` sets npm_config_local_prefix and npm_package_json to this repo; in baseline pass 2 a row's npm postinstall
 *  read them and installed into this checkout, docs/sprint4/known-issues.md). */
export function childEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue
    if (k === 'ANTHROPIC_API_KEY' || k === 'ANTHROPIC_AUTH_TOKEN' || k === 'ANTHROPIC_PROFILE') continue
    if (k.startsWith('CLAUDE') && k !== 'CLAUDE_CODE_OAUTH_TOKEN') continue
    if (k.startsWith('EVAL_')) continue
    if (k.startsWith('npm_')) continue
    out[k] = v
  }
  return out
}

// ---- The prompt set ----
export interface EvalPrompt {
  id: string; text: string; task_type: TaskType; source_session: string; repo: string; commit: string
  /** Shell run in the worktree; exit 0 = pass. Env: ANSWER (file with Claude's final answer), CASE (evals/cases/<id>,
   *  hidden tests and references), REPO (the main checkout, read only), PYTHONDONTWRITEBYTECODE=1, JARVIS_PY,
   *  COPY_HIDDEN (sh "$COPY_HIDDEN" copies $CASE/hidden/ into the worktree, dropping the .hidden suffix). */
  check: string
  setup?: string             // run once in a fresh worktree before claude, same env (e.g. cp -Rc "$REPO/node_modules" .)
  allowed_tools?: string[]   // Bash patterns this repo's tests need; default JARVIS_ALLOWED_TOOLS
  note?: string
  /** The developer's written reply (P1-7), sent word for word by the fake developer. No field: no reply, in either arm. */
  answer?: string
}

export function loadPrompts(path: string): EvalPrompt[] {
  const rows = readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as EvalPrompt)
  const ids = new Set<string>()
  for (const r of rows) {
    for (const k of ['id', 'text', 'task_type', 'source_session', 'repo', 'commit', 'check'] as const) {
      if (typeof r[k] !== 'string' || !r[k]) throw new Error(`prompt ${r.id ?? '?'}: missing ${k}`)
    }
    if (!/^[\w-]+$/.test(r.id)) throw new Error(`prompt ${r.id}: id must match [A-Za-z0-9_-]+ (it names files and worktrees)`)
    if (!(TASK_TYPES as readonly string[]).includes(r.task_type)) throw new Error(`prompt ${r.id}: unknown task_type ${r.task_type}`)
    if (r.setup !== undefined && typeof r.setup !== 'string') throw new Error(`prompt ${r.id}: setup must be a string`)
    if (r.answer !== undefined && (typeof r.answer !== 'string' || !r.answer.trim())) throw new Error(`prompt ${r.id}: answer must be a non-empty string`)
    if (r.allowed_tools !== undefined && (!Array.isArray(r.allowed_tools) ||
      r.allowed_tools.some((t) => typeof t !== 'string' || t.includes(',') || /\bclaude\b/i.test(t)))) {
      throw new Error(`prompt ${r.id}: allowed_tools must be strings with no comma and no claude command`)
    }
    if (ids.has(r.id)) throw new Error(`duplicate id ${r.id}`)
    ids.add(r.id)
  }
  return rows
}

// ---- Child processes and worktrees, tracked so Ctrl-C leaves nothing behind ----
let resolveStopped = () => {}
const live = {
  procs: new Set<Subprocess>(), worktrees: new Map<string, string>(),   // worktree path -> repo
  groups: new WeakMap<Subprocess, Set<number>>(),   // process groups seen below each child; kept past untrack() for stopAll()
  stopping: false, stopCode: 0, stopped: new Promise<void>((r) => { resolveStopped = r }),
}
let invocations = 0
/** Unique per replay or --check-baseline call, and part of every worktree name, so two invocations never share one. */
export const newStamp = () => `${process.pid}-${++invocations}`

/** Every child runs in its own process group (spawn's `detached`, as drivers/headless.ts does), so a signal reaches
 *  what it started too: Claude's tools and hooks, a check's test runner. */
function signalGroup(p: Subprocess, signal: NodeJS.Signals) {
  try { process.kill(-p.pid, signal) } catch { try { p.kill(signal) } catch { /* already gone */ } }
}
const OWN_PGID = Number(Bun.spawnSync(['ps', '-o', 'pgid=', '-p', String(process.pid)]).stdout.toString().trim())
function track(p: Subprocess) { live.procs.add(p); live.groups.set(p, new Set()) }
function untrack(p: Subprocess) { live.procs.delete(p) }
/** Adds the process groups now below p to the ones seen. Claude Code starts its Bash tool shells and hooks `detached`,
 *  each in a group of its own, which a signal to claude's group misses; once claude exits they hang off launchd, so
 *  they are noted while it runs. A group with no process left is forgotten, so its number, if reused, is never hit.
 *  ponytail: sampled (SAMPLE_MS while claude runs, and before each signal), so a detached process born and orphaned
 *  between two samples escapes; an env marker read with `ps -E` would catch it. */
async function noteGroups(p: Subprocess) {
  const seen = live.groups.get(p)
  if (!seen) return
  let out: string
  try {   // no ps (or no process slot for it): nothing noted, nothing thrown, so the interval, the timer and stopAll() go on
    out = await new Response(Bun.spawn(['ps', '-A', '-o', 'pid=,ppid=,pgid='], { env: process.env /* the current PATH */, stdout: 'pipe', stderr: 'ignore' }).stdout).text()
  } catch { return }
  const rows = out.trim().split('\n').map((l) => l.trim().split(/\s+/).map(Number))
  const alive = new Set(rows.map((r) => r[2]))
  for (const g of seen) if (!alive.has(g)) seen.delete(g)
  const below = new Set([p.pid])
  for (let grew = true; grew;) {
    grew = false
    for (const [pid, ppid, pgid] of rows) {
      if (below.has(ppid!) && !below.has(pid!)) { below.add(pid!); if (pgid! > 1 && pgid !== OWN_PGID) seen.add(pgid!); grew = true }
    }
  }
}
/** Signals p's group and every group seen below it (walking the tree again first, while p may still live). */
async function signalTree(p: Subprocess, signal: NodeJS.Signals) {
  await noteGroups(p)
  signalGroup(p, signal)
  for (const g of live.groups.get(p) ?? []) try { process.kill(-g, signal) } catch { /* gone */ }
}
export const SAMPLE_MS = 250

/** Stop: SIGTERM every child's group, wait at most 2 s, SIGKILL the groups, remove this invocation's worktrees. The
 *  rows still queued come back `interrupted`; main() writes them, then the process exits with `code`. */
export async function stopAll(code: number) {
  if (live.stopping) return
  live.stopping = true                       // run(), addWorktree() and new runs refuse from here on
  live.stopCode = code
  const procs = [...live.procs]
  await Promise.all(procs.map((p) => signalTree(p, 'SIGTERM')))
  await Promise.race([Promise.all(procs.map((p) => p.exited)), Bun.sleep(2000)])
  await Promise.all(procs.map((p) => signalTree(p, 'SIGKILL')))   // what is left, a child that ignored SIGTERM too
  for (const [path, repo] of live.worktrees) {
    const r = Bun.spawnSync(['git', '-C', repo, 'worktree', 'remove', '--force', '--force', path], { stdout: 'ignore', stderr: 'ignore' })
    if (r.exitCode !== 0) { rmSync(path, { recursive: true, force: true }); Bun.spawnSync(['git', '-C', repo, 'worktree', 'prune']) }
  }
  live.worktrees.clear()
  resolveStopped()
  setTimeout(() => process.exit(code), 10_000)   // main() normally exits first, once its rows are written
}
export function exitCleanlyOnSignals() {
  process.on('SIGINT', () => stopAll(130))
  process.on('SIGTERM', () => stopAll(130))
  process.on('SIGHUP', () => stopAll(129))
}

/** Async spawn (spawnSync would block the event loop and skew start-up times of the other runs). */
async function run(cmd: string[], o: { cwd?: string; env?: Record<string, string>; timeoutMs?: number; quiet?: boolean } = {}) {
  if (live.stopping) throw new Error('stopping')
  const p = Bun.spawn(cmd, { cwd: o.cwd, env: o.env, detached: true, stdout: o.quiet ? 'ignore' : 'pipe', stderr: o.quiet ? 'ignore' : 'pipe' })
  track(p)
  const timer = o.timeoutMs ? setTimeout(() => signalGroup(p, 'SIGKILL'), o.timeoutMs) : undefined
  try {
    const [out, err, code] = await Promise.all([
      o.quiet ? '' : new Response(p.stdout as ReadableStream).text(), o.quiet ? '' : new Response(p.stderr as ReadableStream).text(), p.exited])
    return { code, out, err }
  } finally {
    clearTimeout(timer)
    untrack(p)
  }
}

export function worktreeRoot(repo: string) {
  return resolve(repo) === JARVIS ? join(HOME, 'jarvis-worktrees') : join(HOME, 'wingman-worktrees')
}
export function worktreePath(p: EvalPrompt, stamp: string, suffix: string, root?: string) {
  return join(root ?? worktreeRoot(p.repo), `${basename(resolve(p.repo)).replace(/[^\w.-]+/g, '-')}-${p.id}-${stamp}-${suffix}`)
}

/** Worktrees under the roots: this invocation's (its stamp is in the name) and everyone else's (other or killed
 *  invocations), which are named, never removed. */
export function leftoverWorktrees(repos: string[], roots: string[], stamp: string) {
  const under = roots.flatMap((r) => [r, existsSync(r) ? realpathSync(r) : r]).map((r) => `${r}/`)
  const ours: string[] = [], stale: string[] = []
  for (const repo of new Set(repos)) {
    for (const l of Bun.spawnSync(['git', '-C', repo, 'worktree', 'list', '--porcelain']).stdout.toString().split('\n')) {
      const path = l.startsWith('worktree ') ? l.slice(9) : ''
      if (path && under.some((u) => path.startsWith(u))) (path.includes(`-${stamp}-`) ? ours : stale).push(path)
    }
  }
  return { ours, stale }
}

export async function addWorktree(repo: string, path: string, commit: string) {
  if (live.stopping) throw new Error('stopping')
  // Names carry this invocation's stamp, so a path that exists belongs to someone else: never removed here.
  if (existsSync(path)) throw new Error(`${path} already exists and is not this run's`)
  live.worktrees.set(path, repo)                          // before the add, so a signal mid-add still cleans it
  const r = await run(['git', '-C', repo, 'worktree', 'add', '--detach', '--quiet', path, commit])
  if (r.code !== 0) throw new Error(`git worktree add ${path} ${commit}: ${r.err.trim().slice(0, 300)}`)
}

export async function removeWorktree(repo: string, path: string) {
  if (live.stopping || !live.worktrees.has(path)) return   // stopAll() removes them; never someone else's
  const r = await run(['git', '-C', repo, 'worktree', 'remove', '--force', '--force', path])   // twice: also a locked one (a killed add)
  if (r.code !== 0) { rmSync(path, { recursive: true, force: true }); await run(['git', '-C', repo, 'worktree', 'prune']) }
  live.worktrees.delete(path)
}

export function checkEnv(p: EvalPrompt, cases: string, answerFile: string): Record<string, string> {
  return { ...childEnv(process.env), ANSWER: resolve(answerFile), CASE: resolve(cases, p.id), REPO: resolve(p.repo),
    PYTHONDONTWRITEBYTECODE: '1', JARVIS_PY, COPY_HIDDEN: join(import.meta.dir, 'copy-hidden.sh') }
}

export interface CheckResult { pass: boolean; flaky: boolean; runs: number }
/** Runs the check twice. If the two differ it runs CHECK_RERUNS more: if those agree that is the result, else the
 *  check is flaky and the row is left out of the numbers (risks: flaky checks spoil the baseline). */
export async function runCheck(check: string, cwd: string, env: Record<string, string>, timeoutMs = CHECK_TIMEOUT_MS): Promise<CheckResult> {
  const once = async () => (await run(['bash', '-c', check], { cwd, env, timeoutMs, quiet: true })).code === 0
  const a = await once(), b = await once()
  if (a === b) return { pass: a, flaky: false, runs: 2 }
  const more: boolean[] = []
  for (let i = 0; i < CHECK_RERUNS; i++) more.push(await once())
  const settled = more.every((x) => x === more[0])
  return { pass: settled && more[0]!, flaky: !settled, runs: 2 + CHECK_RERUNS }
}

async function setup(p: EvalPrompt, wt: string, env: Record<string, string>) {
  if (!p.setup) return
  const s = await run(['bash', '-c', p.setup], { cwd: wt, env, timeoutMs: CHECK_TIMEOUT_MS, quiet: true })
  if (s.code !== 0) throw new Error(`setup exited ${s.code}`)
}

// ---- One run ----
export interface RunRow {
  id: string; run: number; task_type: string
  /** Left out of the numbers: limit (stopped by or after a usage limit), api_error (the same, after an API connection
   *  error), budget (not started, --max-cost-usd reached), setup_error, and interrupted (cut or not started because of
   *  Ctrl-C or another stop signal). */
  status: 'ok' | 'run_error' | 'timeout' | 'process' | 'budget' | 'limit' | 'api_error' | 'setup_error' | 'interrupted'
  success: boolean; check_flaky: boolean; check_runs: number; budget_usd: number; strict_mcp: boolean
  num_turns: number | null; total_cost_usd: number; cache_read_tokens: number; cache_write_tokens: number
  input_tokens: number; output_tokens: number; models: string[]
  /** Models in modelUsage other than MODEL (helpers such as a small model for titles show up here too). */
  other_models: string[]
  /** The main session answered on a model other than MODEL: a fallback (Jarvis's project settings list fallback models). */
  off_model: boolean
  /** The Claude Code version the run's init event reports (null when it has none, e.g. a run that never started). */
  claude_code_version: string | null
  startup_ms: number | null; wall_ms: number; duration_api_ms: number | null
  subtype: string | null; permission_denials: number; session_id: string | null
  /** The first turn ended on a question (asks()): the baseline's `asked`, so the counts compare. */
  asked: boolean
  /** The fake developer's replies: to Wingman's question before the rewrite (rewritten arm only), and to a first turn
   *  that ended on a question (both arms). */
  replied_gate: boolean; replied_main: boolean
  /** The reply turn ended on a question too. It gets no reply. */
  asked_again: boolean
  /** Wingman's own model calls outside the main session (the classifier's Haiku call), USD. 0 in the plain arm. */
  wingman_cost_usd: number
  error?: string
}

/** The stream's events, and its result event (the whole stdout when --output-format json). */
export function parseStream(stdout: string): { events: any[]; result: ClaudeJsonResult | null } {
  const events: any[] = []
  for (const line of stdout.split('\n')) {
    if (!line.trim()) continue
    try { events.push(JSON.parse(line)) } catch { /* a stray non-JSON line: skipped */ }
  }
  const result = [...events].reverse().find((e) => e?.type === 'result') ?? null
  return { events, result }
}

/** Models of the main session's assistant messages (not a subagent's; not Claude Code's own `<synthetic>` ones). */
export function mainModels(events: any[]): string[] {
  return [...new Set(events.filter((e) => e?.type === 'assistant' && !e.parent_tool_use_id)
    .map((e) => e.message?.model).filter((m): m is string => typeof m === 'string' && m !== '<synthetic>'))]
}

/** Cache and token totals over every model (modelUsage counts subagents; usage undercounts, verified-flags row 2). */
export function usageTotals(r: ClaudeJsonResult) {
  const mu = Object.values(r.modelUsage ?? {}) as ModelUsage[]
  if (mu.length) {
    const sum = (k: keyof ModelUsage) => mu.reduce((a, m) => a + (Number(m[k]) || 0), 0)
    return { cache_read: sum('cacheReadInputTokens'), cache_write: sum('cacheCreationInputTokens'),
      input: sum('inputTokens'), output: sum('outputTokens') }
  }
  const u = r.usage
  return { cache_read: u?.cache_read_input_tokens ?? 0, cache_write: u?.cache_creation_input_tokens ?? 0,
    input: u?.input_tokens ?? 0, output: u?.output_tokens ?? 0 }
}

/** Ported from fair.py asks(): the answer ends a sentence with '?' outside code, so a plain run stopped to ask. */
export function asks(text: string): boolean {
  const t = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '')
  return /\?(?=\s|$|[*_)"'\]])/.test(t)
}

export type Arm = 'plain' | 'rewritten'
export interface ReplayOptions {
  out: string; cases: string; claude: string[]; runs: number; jobs: number; maxCostUsd: number
  worktrees?: string; timeoutMs?: number; stamp?: string; log?: (s: string) => void
  killAfterMs?: number   // after a timeout's SIGTERM, SIGKILL this much later (default 10 s; tests shorten it)
  /** Default plain. rewritten needs `config` (loadConfig()); its classifier call runs `claude` too. */
  arm?: Arm; config?: Config
}

/** --policy <workflow>=<policy>[,...]: the rewritten arm's per-workflow policies, over config/enhancer.toml's, which
 *  stays all "pass" (ADR-0010). Returned in the config's workflow order, so the same override always hashes the same. */
export function parsePolicy(arg: string | undefined, config: Config): Partial<Record<string, Policy>> {
  const workflows = Object.keys(config.classifier.workflows)
  const over: Record<string, Policy> = {}
  for (const kv of arg ? arg.split(',') : []) {
    const [w = '', p, ...extra] = kv.split('=')
    if (!workflows.includes(w)) throw new Error(`--policy: ${w || kv} is not a workflow; use ${workflows.join(', ')}`)
    if (extra.length || !['pass', 'facts', 'brief'].includes(p ?? '')) throw new Error(`--policy: ${kv}: the policy is pass, facts or brief`)
    if (w in over) throw new Error(`--policy: ${w} is given twice`)
    over[w] = p as Policy
  }
  return Object.fromEntries(workflows.filter((w) => w in over).map((w) => [w, over[w]!]))
}
/** The config with the override's policies in place; everything else as loaded. */
export const withPolicy = (c: Config, over: Partial<Record<string, Policy>>): Config => ({ ...c, classifier: { ...c.classifier,
  workflows: Object.fromEntries(Object.entries(c.classifier.workflows).map(([w, wc]) => [w, { ...wc, policy: over[w] ?? wc.policy }])) as Config['classifier']['workflows'] } })

/** One stream-json user message (--input-format stream-json), shaped as the Agent SDK sends one. */
export const userMessage = (text: string) =>
  JSON.stringify({ type: 'user', message: { role: 'user', content: text }, parent_tool_use_id: null, session_id: 'default' }) + '\n'

/** The rewritten arm's text for one row, prepared as the wingman command prepares a first turn (engine/ui/session.ts
 *  runOnce): prepare() with the real classifier, then for its one question the row's written answer under each
 *  question's slot, or runOnce's skip path (an empty answer per slot) when the row has none. The router's model,
 *  effort and confirm are not used: everything but the text stays plain's. */
export async function rewriteRow(p: EvalPrompt, config: Config, haiku: HaikuOptions): Promise<{ ready: Ready; replied: boolean }> {
  const state = newSession()
  let r = await prepare(p.text, state, { config, haiku })
  let replied = false
  if (r.kind === 'ask') {
    replied = p.answer !== undefined && r.questions.length > 0
    const answers = Object.fromEntries(r.questions.map((q) => [q.slot, p.answer ?? '']))
    r = await prepare(p.text, state, { config, answers, classified: r.classified, call: r.call, rules_ms: r.rules_ms })
  }
  if (r.kind === 'ask') throw new Error('prepare() asked again after its question was answered')
  return { ready: r, replied }
}

/** A rewritten row's decision-log record, with the fields Part A needs (evals/CONTRACT.md). Text fields are always
 *  null, as with --no-text; `added` holds tags only. `side`: the router picked a side route for a second job, which the
 *  wingman command would merge into a "Do the ... part yourself" line (mergeJobs); the replay sends Ready.text as it is.
 *  compare.ts lists rows with either. */
export type DecisionRecord = { id: string; run: number; added: string[]; side: boolean } & Pick<DecisionLogEvent, 'rules_ms' | 'classifier_call' |
  'sent_chars' | 'chars_added' | 'enhancer_latency_ms' | 'reason' | 'pass_through' | 'asked_question' | 'prompt_text' | 'rewritten_text'>
export const decisionRecord = (id: string, run: number, r: Ready): DecisionRecord => ({
  id, run, rules_ms: r.rules_ms, classifier_call: r.call, sent_chars: r.text.length,
  chars_added: Math.max(0, r.text.length - r.prompt.length), enhancer_latency_ms: r.latency_ms, reason: r.reason,
  pass_through: r.pass_through, asked_question: r.asked, added: r.added.map((a) => a.tag), side: Boolean(r.decision?.side),
  prompt_text: null, rewritten_text: null,
})

/** Every prompt x runs. Rows are written to <out>/runs.jsonl as they finish. */
export async function replay(prompts: EvalPrompt[], o: ReplayOptions): Promise<RunRow[]> {
  const log = o.log ?? ((s: string) => console.log(s))
  if (o.arm === 'rewritten' && !o.config) throw new Error('the rewritten arm needs the config (loadConfig())')
  mkdirSync(o.out, { recursive: true })
  const state = { spent: 0, stop: null as 'limit' | 'api_error' | null }
  const stamp = o.stamp ?? newStamp()
  const queue = [...Array(o.runs).keys()].flatMap((r) => prompts.map((p) => ({ p, run: r + 1 })))   // run 1 of all, then run 2...
  const rows: RunRow[] = []

  const one = async ({ p, run: n }: { p: EvalPrompt; run: number }): Promise<RunRow> => {
    const base: RunRow = { id: p.id, run: n, task_type: p.task_type, status: 'ok', success: false, check_flaky: false,
      check_runs: 0, budget_usd: 0, strict_mcp: true, num_turns: null, total_cost_usd: 0, cache_read_tokens: 0, cache_write_tokens: 0,
      input_tokens: 0, output_tokens: 0, models: [], other_models: [], off_model: false, claude_code_version: null, startup_ms: null, wall_ms: 0, duration_api_ms: null, subtype: null,
      permission_denials: 0, asked: false, session_id: null, replied_gate: false, replied_main: false, asked_again: false, wingman_cost_usd: 0 }
    if (live.stopping) return { ...base, status: 'interrupted' }
    if (state.stop) return { ...base, status: state.stop }
    // The run may spend up to its --max-budget-usd, so that whole amount is reserved, never more than the cap left.
    const budget = Math.round(Math.min(PER_RUN_BUDGET_USD, o.maxCostUsd - state.spent) * 100) / 100
    if (budget < MIN_RUN_BUDGET_USD) return { ...base, status: 'budget' }
    state.spent += budget
    base.budget_usd = budget
    const wt = worktreePath(p, stamp, `r${n}`, o.worktrees)
    const tag = resolve(o.out, `${p.id}-r${n}`)
    const answerFile = `${tag}.answer.txt`
    const env = checkEnv(p, o.cases, answerFile)
    try {
      try {
        await addWorktree(p.repo, wt, p.commit)
        await setup(p, wt, env)
      } catch (e) {
        state.spent -= budget
        return { ...base, status: 'setup_error', error: String(e).slice(0, 300) }
      }
      const rs = await rowSettings(p.repo, p.commit, wt)
      let text = p.text
      if (o.arm === 'rewritten') {
        let w: Awaited<ReturnType<typeof rewriteRow>>
        try {
          w = await rewriteRow(p, o.config!, { claude: o.claude, env: childEnv(process.env) })
        } catch (e) {   // the wingman command sends nothing either (runOnce: "could not be prepared"): a failed run
          state.spent -= budget
          return { ...base, budget_usd: 0, status: 'run_error', error: `wingman: ${String(e).slice(0, 280)}` }
        }
        text = w.ready.text
        base.replied_gate = w.replied
        base.wingman_cost_usd = w.ready.call?.cost_usd ?? 0
        state.spent += base.wingman_cost_usd
        appendFileSync(join(o.out, 'decisions.jsonl'), JSON.stringify(decisionRecord(p.id, n, w.ready)) + '\n')
      }
      if (live.stopping) throw new Error('stopping')
      if (state.stop) { state.spent -= budget; return { ...base, budget_usd: 0, status: state.stop } }   // set by another job (-j > 1) meanwhile
      const t0 = performance.now()
      let first: number | null = null
      const proc = Bun.spawn([...o.claude, ...claudeArgs({ allowedTools: p.allowed_tools, budgetUsd: budget, extraDeny: rs.deny, settings: rs.settings })], {
        cwd: wt, env: runEnv(process.env), detached: true, stdin: 'pipe', stdout: 'pipe', stderr: 'pipe',
      })
      track(proc)
      // The conversation: the text, then at most one reply. stdin closes after the last turn, so claude exits.
      let closed = false
      const close = () => { if (!closed) { closed = true; try { proc.stdin.end() } catch { /* already gone */ } } }
      const say = (t: string) => { try { proc.stdin.write(userMessage(t)); proc.stdin.flush() } catch { close() } }
      let timedOut = false
      let killTimer: ReturnType<typeof setTimeout> | undefined
      /** The timeout is per turn: each turn gets the whole RUN_TIMEOUT_MS from the moment its message is sent. */
      const startClock = () => setTimeout(() => {
        timedOut = true
        signalTree(proc, 'SIGTERM').catch(() => {})
        killTimer = setTimeout(() => signalTree(proc, 'SIGKILL').catch(() => {}), o.killAfterMs ?? 10_000)
      }, o.timeoutMs ?? RUN_TIMEOUT_MS)
      let timer = startClock()
      let results = 0
      /** The fake developer, at the end of each turn: the row's answer, word for word, once, to a first turn that ended
       *  on a question; nothing to a second question, nor when the row has no answer. */
      const turnEnded = (e: { is_error?: boolean; result?: unknown }) => {
        if (timedOut) return
        if (++results === 1 && !e.is_error && p.answer !== undefined && asks(typeof e.result === 'string' ? e.result : '')) {
          base.replied_main = true
          clearTimeout(timer)
          timer = startClock()   // the reply turn's own clock
          say(p.answer)
        } else close()
      }
      say(text)
      const sampler = setInterval(() => noteGroups(proc).catch(() => {}), SAMPLE_MS)
      let stdout = '', stderr = '', code: number, ended: number | undefined
      try {
        const stderrP = new Response(proc.stderr).text()   // drained alongside stdout, so a chatty stderr can't block the run
        const dec = new TextDecoder()
        let scanned = 0
        for await (const chunk of proc.stdout) {
          stdout += dec.decode(chunk, { stream: true })
          if (first === null && stdout.includes('\n')) first = performance.now() - t0   // first complete JSON line
          for (let nl = stdout.indexOf('\n', scanned); nl >= 0; nl = stdout.indexOf('\n', scanned)) {
            const line = stdout.slice(scanned, nl)
            scanned = nl + 1
            if (!line.includes('"result"')) continue
            try { const e = JSON.parse(line); if (e?.type === 'result') turnEnded(e) } catch { /* not JSON */ }
          }
        }
        stderr = await stderrP
        code = await proc.exited
        ended = performance.now()   // wall time stops here, not after the clean-up below
      } finally {
        close()
        clearInterval(sampler)
        clearTimeout(timer)
        clearTimeout(killTimer)   // claude is gone: a late SIGKILL would hit whoever has its group number by then
        // The run is over (or streaming threw): nothing it started outlives it, as drivers/headless.ts does per turn.
        if (!live.stopping) await signalTree(proc, 'SIGKILL')
        untrack(proc)
      }
      const wall = (ended ?? performance.now()) - t0
      writeFileSync(`${tag}.stream.jsonl`, stdout)
      const { events, result: last } = parseStream(stdout)
      // One result per turn. The last one's total_cost_usd and modelUsage are the whole conversation's (running totals),
      // so the cost is counted once; num_turns, duration_api_ms and permission_denials are summed over the turns.
      // ponytail: num_turns read as per turn, like `usage` (the docs don't say); the smoke run checks it on a replied row.
      const turns = events.filter((e) => e?.type === 'result') as ClaudeJsonResult[]
      // A reply turn that ended with no result of its own (a crash, a usage limit, a timeout) leaves turn 1's as the
      // last: the run has no result, so the limit, api_error, timeout and process checks apply and the reservation stays.
      const result = turns.length >= (base.replied_main ? 2 : 1) ? last : null
      const answer = result?.result ?? ''
      writeFileSync(answerFile, turns.map((r) => r.result ?? '').filter(Boolean).join('\n\n'))   // every turn's answer
      const row: RunRow = { ...base, startup_ms: first === null ? null : Math.round(first), wall_ms: Math.round(wall),
        off_model: mainModels(events).some((m) => m !== MODEL),
        claude_code_version: events.find((e) => e?.type === 'system' && e.subtype === 'init')?.claude_code_version || null }
      if (result) {
        const t = usageTotals(result)
        const sum = (f: (r: ClaudeJsonResult) => unknown) => {
          const xs = turns.map(f).filter((x): x is number => typeof x === 'number')
          return xs.length ? xs.reduce((a, b) => a + b, 0) : null
        }
        Object.assign(row, { num_turns: sum((r) => r.num_turns), total_cost_usd: result.total_cost_usd ?? 0,
          cache_read_tokens: t.cache_read, cache_write_tokens: t.cache_write, input_tokens: t.input, output_tokens: t.output,
          models: Object.keys(result.modelUsage ?? {}), other_models: Object.keys(result.modelUsage ?? {}).filter((m) => m !== MODEL),
          duration_api_ms: sum((r) => r.duration_api_ms),
          subtype: result.subtype ?? null, permission_denials: sum((r) => r.permission_denials?.length) ?? 0,
          asked: asks(turns[0]?.result ?? ''), asked_again: row.replied_main && turns.length > 1 && asks(answer),
          session_id: result.session_id ?? null })
        state.spent += row.total_cost_usd - budget   // settled; with no result the cost is unknown, so the reservation stays
      }
      const limited = result
        ? result.is_error && !/^error_max/.test(result.subtype ?? '') && /limit/i.test(answer)
        : LIMIT_RE.test(stderr)
      if (limited) {
        state.stop = 'limit'
        return { ...row, status: 'limit', error: (answer || stderr).trim().slice(0, 300) }
      }
      if (result ? result.is_error && API_DOWN_RE.test(answer.trim()) : API_DOWN_RE.test(stderr.trim())) {
        state.stop = 'api_error'
        return { ...row, status: 'api_error', error: (answer || stderr).trim().slice(0, 300) }
      }
      if (timedOut) return { ...row, status: 'timeout' }
      if (!result) return { ...row, status: 'process', error: `exit ${code}: ${stderr.trim().slice(0, 300)}` }
      if (result.is_error) return { ...row, status: 'run_error', error: `${result.subtype}: ${answer.slice(0, 200)}` }
      const c = await runCheck(p.check, wt, env)
      return { ...row, success: c.pass, check_flaky: c.flaky, check_runs: c.runs }
    } catch (e) {   // e.g. the claude command is missing: recorded on the row, the other runs go on
      return { ...base, status: 'process', error: String(e).slice(0, 300) }
    } finally {
      await removeWorktree(p.repo, wt)
    }
  }

  const todo = [...queue]
  const worker = async () => {
    for (let job = todo.shift(); job; job = todo.shift()) {
      const row = await one(job)
      if (live.stopping && row.status !== 'ok') row.status = 'interrupted'   // cut by the stop, not a failure of the run
      rows.push(row)
      writeFileSync(join(o.out, 'runs.jsonl'), rows.map((r) => JSON.stringify(r)).join('\n') + '\n')
      log(`${row.id} r${row.run}: ${row.status}${row.status === 'ok' ? (row.success ? ' PASS' : ' fail') : ''}` +
        `${row.check_flaky ? ' (flaky check)' : ''} turns=${row.num_turns ?? '-'} $${row.total_cost_usd.toFixed(4)}` +
        ` startup=${row.startup_ms ?? '-'}ms wall=${row.wall_ms}ms (spent $${state.spent.toFixed(2)} of $${o.maxCostUsd})`)
    }
  }
  await Promise.all([...Array(Math.max(1, o.jobs))].map(worker))
  return rows
}

// ---- --check-baseline: every check is proven before any paid run ----
export interface BaselineRow { id: string; task_type: string; ok: boolean; before?: CheckResult; wrong?: CheckResult; reference?: CheckResult; error?: string }

/** At the recorded commit with no work done the check must fail; on wrong.txt (if any) it must fail; with
 *  reference.patch applied and reference.txt as the answer (either or both) it must pass. Each step runs twice. */
export async function checkBaseline(prompts: EvalPrompt[], o: { cases: string; worktrees?: string; log?: (s: string) => void }) {
  const log = o.log ?? ((s: string) => console.log(s))
  const tmp = mkdtempSync(join(tmpdir(), 'wingman-baseline-'))
  const empty = join(tmp, 'empty-answer.txt')
  writeFileSync(empty, '')
  const out: BaselineRow[] = []
  const stamp = newStamp()
  try {
    for (const p of prompts) {
      const dir = resolve(o.cases, p.id)
      const [patch, ref, wrong] = ['reference.patch', 'reference.txt', 'wrong.txt'].map((f) => join(dir, f)) as [string, string, string]
      const wt = worktreePath(p, stamp, 'check', o.worktrees)
      const r: BaselineRow = { id: p.id, task_type: p.task_type, ok: false }
      try {
        if (!existsSync(patch) && !existsSync(ref)) throw new Error('no reference.patch or reference.txt')
        await addWorktree(p.repo, wt, p.commit)
        await setup(p, wt, checkEnv(p, o.cases, empty))
        r.before = await runCheck(p.check, wt, checkEnv(p, o.cases, empty))
        if (existsSync(wrong)) r.wrong = await runCheck(p.check, wt, checkEnv(p, o.cases, wrong))
        if (existsSync(patch)) {
          const a = await run(['git', 'apply', '--whitespace=nowarn', patch], { cwd: wt })
          if (a.code !== 0) throw new Error(`reference.patch does not apply: ${a.err.trim().slice(0, 200)}`)
        }
        r.reference = await runCheck(p.check, wt, checkEnv(p, o.cases, existsSync(ref) ? ref : empty))
        const fails = (c?: CheckResult) => !c || (!c.pass && !c.flaky)
        r.ok = fails(r.before) && fails(r.wrong) && r.reference.pass && !r.reference.flaky
      } catch (e) {
        r.error = String(e).slice(0, 300)
      } finally {
        await removeWorktree(p.repo, wt)
      }
      out.push(r)
      const v = (c?: CheckResult) => (!c ? '-' : c.flaky ? 'FLAKY' : c.pass ? 'pass' : 'fail')
      log(`${p.id.padEnd(22)} ${p.task_type.padEnd(18)} ${p.commit.slice(0, 8)}  at commit: ${v(r.before).padEnd(5)} wrong.txt: ` +
        `${v(r.wrong).padEnd(5)} reference: ${v(r.reference).padEnd(5)} ${r.ok ? 'ok' : `BAD${r.error ? ` (${r.error})` : ''}`}`)
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true })
  }
  return out
}

// ---- Numbers ----
export const median = (xs: number[]) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2
}
export const pct = (xs: number[], q: number) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)]!
}

export const NOT_RUN: RunRow['status'][] = ['budget', 'limit', 'api_error', 'setup_error', 'interrupted']
/** Per run index. Left out of every number: rows not run (budget, limit, api_error, setup_error, interrupted) and rows whose
 *  check stayed flaky. */
export function perRun(rows: RunRow[]) {
  const runs = [...new Set(rows.map((r) => r.run))].sort((a, b) => a - b)
  return runs.map((run) => {
    const all = rows.filter((r) => r.run === run)
    const rs = all.filter((r) => !NOT_RUN.includes(r.status) && !r.check_flaky)
    const passed = rs.filter((r) => r.success).length
    const cost = rs.reduce((a, r) => a + r.total_cost_usd + (r.wingman_cost_usd ?? 0), 0)   // Wingman's own calls too
    const turns = rs.map((r) => r.num_turns).filter((x): x is number => x !== null)
    const st = rs.map((r) => r.startup_ms).filter((x): x is number => x !== null)
    return {
      run, n: rs.length, passed, success_rate: rs.length ? passed / rs.length : null,
      mean_turns: turns.length ? turns.reduce((a, b) => a + b, 0) / turns.length : null,
      cost_total_usd: cost, cost_per_completed_usd: passed ? cost / passed : null,
      cache_read: rs.reduce((a, r) => a + r.cache_read_tokens, 0), cache_write: rs.reduce((a, r) => a + r.cache_write_tokens, 0),
      startup_p50_ms: median(st), startup_p95_ms: pct(st, 0.95), wall_p50_ms: median(rs.map((r) => r.wall_ms)),
      asked: rs.filter((r) => r.asked).length, errors: rs.filter((r) => r.status !== 'ok').length,
      replied_gate: rs.filter((r) => r.replied_gate).length, replied_main: rs.filter((r) => r.replied_main).length,
      asked_again: rs.filter((r) => r.asked_again).length,
      off_model: all.filter((r) => r.off_model).length,
      // started with less than the full per-run budget, because the cap was nearly spent: more likely to stop early
      low_budget: rs.filter((r) => r.budget_usd < PER_RUN_BUDGET_USD).length,
      flaky: all.filter((r) => r.check_flaky).map((r) => r.id),
      not_run: Object.fromEntries(NOT_RUN.map((s) => [s, all.filter((r) => r.status === s).length])),
    }
  })
}

export function summaryMarkdown(rows: RunRow[]): string {
  const pr = perRun(rows)
  const f = (x: number | null, d = 2) => (x === null ? '-' : x.toFixed(d))
  const metrics: [string, (p: ReturnType<typeof perRun>[number]) => number | null, number][] = [
    ['success rate', (p) => p.success_rate, 3], ['mean turns', (p) => p.mean_turns, 1],
    ['cost per completed task (USD)', (p) => p.cost_per_completed_usd, 3], ['total cost (USD)', (p) => p.cost_total_usd, 3],
    ['cache read tokens', (p) => p.cache_read, 0], ['cache write tokens', (p) => p.cache_write, 0],
    ['start-up p50 (ms)', (p) => p.startup_p50_ms, 0], ['start-up p95 (ms)', (p) => p.startup_p95_ms, 0],
    ['wall p50 (ms)', (p) => p.wall_p50_ms, 0],
  ]
  const head = `| metric | ${pr.map((p) => `run ${p.run}`).join(' | ')} | median | spread (max - min) |`
  const sep = `|---|${pr.map(() => '---').join('|')}|---|---|`
  const lines = metrics.map(([name, get, d]) => {
    const xs = pr.map(get)
    const ok = xs.filter((x): x is number => x !== null)
    return `| ${name} | ${xs.map((x) => f(x, d)).join(' | ')} | ${f(median(ok), d)} | ${ok.length ? f(Math.max(...ok) - Math.min(...ok), d) : '-'} |`
  })
  const notes = pr.map((p) => `- run ${p.run}: ${p.passed}/${p.n} passed, ${p.errors} not finished, ${p.asked} ended on a question, ` +
    `${p.replied_main} got the developer's reply (${p.asked_again} asked again), ${p.replied_gate} answered Wingman's question, ` +
    `${p.off_model} ran the main session on a model other than ${MODEL}` +
    (p.flaky.length ? `, flaky checks left out: ${p.flaky.join(', ')}` : '') +
    (p.not_run.limit ? `, ${p.not_run.limit} stopped by the usage limit` : '') +
    (p.not_run.api_error ? `, ${p.not_run.api_error} stopped by an API connection error` : '') +
    (p.not_run.budget ? `, ${p.not_run.budget} not started (--max-cost-usd)` : '') +
    (p.not_run.setup_error ? `, ${p.not_run.setup_error} setup errors` : '') +
    (p.not_run.interrupted ? `, ${p.not_run.interrupted} interrupted (stopped by a signal)` : '') +
    (p.low_budget ? `, ${p.low_budget} started with --max-budget-usd below $${PER_RUN_BUDGET_USD} (the cap was nearly spent)` : ''))
  return [head, sep, ...lines, '', ...notes, ''].join('\n')
}

// ---- Repo snapshot: before and after a replay, to show the main checkouts were not changed ----
export const SNAPSHOT_METHOD = 'per repo: HEAD; `git worktree list` lines; `git for-each-ref` (count, hash); `git stash list` ' +
  '(count, hash); `git --no-optional-locks status --porcelain` (hash; ignored files not covered). Hash: Bun.hash, hex. Read-only.'
export function repoSnapshot(repo: string): string {
  const g = (...a: string[]) => Bun.spawnSync(['git', '--no-optional-locks', '-C', repo, ...a], { stdout: 'pipe', stderr: 'ignore' }).stdout.toString()
  const n = (t: string) => t.trim().split('\n').filter(Boolean).length
  const h = (t: string) => Bun.hash(t).toString(16)
  const refs = g('for-each-ref'), stashes = g('stash', 'list')
  return `${basename(repo)} head=${g('rev-parse', 'HEAD').trim().slice(0, 8)} worktrees=${n(g('worktree', 'list'))} ` +
    `refs=${n(refs)} refs#=${h(refs)} stashes=${n(stashes)} stash#=${h(stashes)} status#=${h(g('status', '--porcelain'))}`
}

// ---- Command line ----
/** The --claude words. Runs start inside a worktree, so a relative path in the command ("bun evals/fake-claude.ts") is
 *  made absolute; only a word with a `/` is a path. A bare name (`claude`, `bun`) is left for PATH lookup, even when a
 *  file or folder of that name sits in the current folder (the repo root has a claude/ folder). */
export function claudeCommand(s: string): string[] {
  return s.split(' ').filter(Boolean).map((a) => (a.includes('/') && existsSync(a) ? resolve(a) : a))
}
function arg(argv: string[], k: string, d?: string) { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d }

/** `<claude> --version`, once before any run, in the runs' own environment; null when it fails. */
export async function claudeVersion(claude: string[]): Promise<string | null> {
  try {
    const r = await run([...claude, '--version'], { env: runEnv(process.env), timeoutMs: 30_000 })
    return r.code === 0 && r.out.trim() ? r.out.trim() : null
  } catch { return null }   // e.g. no such executable
}

/** The fields that make two run folders comparable (evals/CONTRACT.md). max_cost_usd is not one: each pass gets its
 *  own cap; rows that started on less than the full per-run budget are flagged in the summary instead. */
const SAME_FIELDS = ['model', 'effort', 'claude_version', 'args', 'jobs', 'prompts_hash', 'cases_hash', 'harness_hash'] as const
const HASHED = new Set<string>(['args', 'prompts_hash', 'cases_hash', 'harness_hash'])   // compared, never printed
/** A folder's arm: plain when meta.json has none (written before the rewritten arm existed). */
export const armOf = (m: { arm?: Arm }): Arm => m.arm ?? 'plain'
const versionLine = (v: string) => `Claude Code version: ${v}`
const JOBS_NOTE = '\nStart-up times overlap at -j above 1; compare start-up only from -j 1 runs.\n'
/** Rows whose init event reports a version other than `<claude> --version` gave at the start (an update mid-pass). */
export function versionMismatches(rows: RunRow[], version: string): number {
  const v = version.trim().split(/\s+/)[0]   // "2.1.332 (Claude Code)" -> "2.1.332", as the init event writes it
  return rows.filter((r) => r.claude_code_version != null && r.claude_code_version !== v).length
}
/** Rows that got a result but whose init event named no version (a renamed field would turn the check above off). */
export function versionUnknown(rows: RunRow[]): number {
  return rows.filter((r) => (r.subtype != null || r.num_turns != null) && r.claude_code_version == null).length
}
/** The single-folder summary's second line. Rows that never started are in neither count. */
export const versionCheckLine = (rows: RunRow[], version: string) =>
  `Rows whose init event reports another Claude Code version: ${versionMismatches(rows, version)}; ` +
  `rows with a result but no version: ${versionUnknown(rows)}`

const hash = (b: string | Uint8Array) => Bun.hash(b).toString(16)
/** Bun.hash of a folder tree: sorted relative paths and each file's content (no text kept). Finder's .DS_Store and
 *  Python bytecode (__pycache__/, *.pyc) are left out: they change without any change to the cases. */
export function treeHash(dir: string): string {
  if (!existsSync(dir)) return hash('')
  const stray = (f: string) => f.split('/').some((p) => p === '.DS_Store' || p === '__pycache__') || f.endsWith('.pyc')
  const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => !stray(f) && statSync(join(dir, f)).isFile()).sort()
  return hash(files.map((f) => `${f}\0${hash(readFileSync(join(dir, f)))}`).join('\n'))
}
/** Row fields no run reads: the labels (task_type, the v2 object) and the human note. A relabel keeps prompts_hash, so
 *  passes before and after it still combine. Every other field is hashed, a new one too. */
export const UNHASHED_FIELDS = ['task_type', 'v2', 'note'] as const
/** Bun.hash of the prompt set as the runs see it: each row in file order, its unhashed fields left out. */
export function promptsHash(path: string): string {
  return hash(readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => {
    const r = JSON.parse(l)
    for (const k of UNHASHED_FIELDS) delete r[k]
    return JSON.stringify(r)
  }).join('\n'))
}
/** The harness: this file and the check helper it hands to every check. */
export const harnessHash = () => hash(['replay.ts', 'copy-hidden.sh'].map((f) => hash(readFileSync(join(import.meta.dir, f)))).join(':'))

/** One summary over run folders (staged passes). Throws, naming the field or file, when they cannot be combined. Each
 *  folder's runs keep their own run numbers, shifted past the folders before it, so no two runs merge. */
export function summarizeDirs(dirs: string[]): string {
  for (const d of dirs) for (const f of ['meta.json', 'runs.jsonl']) if (!existsSync(join(d, f))) throw new Error(`${join(d, f)} is missing`)
  const real = dirs.map((d) => realpathSync.native(d))   // case variants and symlinks too
  real.forEach((r, i) => {
    const j = real.indexOf(r)
    if (j < i) throw new Error(`${dirs[j]} and ${dirs[i]} are the same folder`)
  })
  const metas = dirs.map((d) => JSON.parse(readFileSync(join(d, 'meta.json'), 'utf8')))
  metas.forEach((m, i) => {
    const missing = SAME_FIELDS.filter((k) => m[k] === undefined)
    if (missing.length) throw new Error(`${join(dirs[i]!, 'meta.json')} has no ${missing.join(', ')} (written before they were recorded)`)
  })
  // A copied folder: the same pass under another name. A copy keeps both its stamp and its start time; two real passes
  // can share a stamp (it is <pid>-<n>, and process ids are reused) but not a start time. With no stamp, the start time.
  metas.forEach((m, i) => metas.slice(0, i).forEach((o, j) => {
    const both = m.stamp !== undefined && o.stamp !== undefined
    if ((!both || m.stamp === o.stamp) && m.started === o.started) {
      throw new Error(`${dirs[j]} and ${dirs[i]} hold the same pass (same ${both ? 'stamp and started' : 'started'})`)
    }
  }))
  for (const k of SAME_FIELDS) {
    metas.forEach((m, i) => {
      if (JSON.stringify(m[k]) !== JSON.stringify(metas[0][k])) {
        throw new Error(`${k} differs: ${dirs[0]} and ${dirs[i]}` + (HASHED.has(k) ? '' : ` (${metas[0][k]} and ${m[k]})`))
      }
    })
  }
  metas.forEach((m, i) => {   // one arm per summary; the arms are compared by evals/compare.ts
    if (armOf(m) !== armOf(metas[0])) throw new Error(`arm differs: ${dirs[0]} and ${dirs[i]} (${armOf(metas[0])} and ${armOf(m)})`)
    if (armOf(m) === 'rewritten' && m.config_hash !== metas[0].config_hash) throw new Error(`config_hash differs: ${dirs[0]} and ${dirs[i]}`)
  })
  const perDir = dirs.map((d) => readFileSync(join(d, 'runs.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as RunRow))
  perDir.forEach((own, i) => {
    const n = versionMismatches(own, metas[i].claude_version)
    if (n) throw new Error(`${dirs[i]}: ${n} rows report a Claude Code version other than ${metas[i].claude_version}; rerun that pass whole`)
    const withResult = own.filter((r) => r.subtype != null || r.num_turns != null).length
    if (withResult && versionUnknown(own) === withResult) {
      throw new Error(`${dirs[i]}: no row with a result reports a Claude Code version, so the mid-pass version check could not run`)
    }
  })
  // The same prompts in every folder (a pass run with --ids would skew the per-run numbers): named by count and folder,
  // with at most 5 ids each.
  const ids = perDir.map((own) => new Set(own.map((r) => r.id)))
  ids.forEach((set, i) => {
    const only = (x: Set<string>, y: Set<string>, d: string) => {
      const o = [...x].filter((id) => !y.has(id)).sort()
      return o.length ? [`${o.length} only in ${d} (${o.slice(0, 5).join(', ')}${o.length > 5 ? ', ...' : ''})`] : []
    }
    const diff = [...only(ids[0]!, set, dirs[0]!), ...only(set, ids[0]!, dirs[i]!)]
    if (diff.length) throw new Error(`row ids differ: ${diff.join('; ')}`)
  })
  const rows: RunRow[] = [], from: string[] = []
  let offset = 0
  for (const [i, d] of dirs.entries()) {
    const own = perDir[i]!
    for (const run of [...new Set(own.map((r) => r.run))].sort((a, b) => a - b)) {
      from.push(`- run ${offset + run}: ${d} run ${run} (${own.filter((r) => r.run === run).length} rows)`)
    }
    rows.push(...own.map((r) => ({ ...r, run: offset + r.run })))
    offset += Math.max(0, ...own.map((r) => r.run))
  }
  return [versionLine(metas[0].claude_version), `Model ${metas[0].model} at ${metas[0].effort}, ${armOf(metas[0])} arm. Combined from ${dirs.length} folder(s):`,
    ...from, '', summaryMarkdown(rows)].join('\n') + (metas[0].jobs > 1 ? JOBS_NOTE : '')
}

/** One classifier call, USD: the P0-4b dev-set rerun's mean ($0.0581 over 189 calls; the largest was $0.0009). */
export const CLASSIFIER_USD_PER_CALL = 0.00031
/** --estimate: expected cost of one pass per arm (API-equivalent USD, as total_cost_usd), from earlier plain passes.
 *  Plain: their mean pass cost, plus a reply turn on each row that has a written answer and ended on a question
 *  there. A reply turn is put between nothing (low) and that row's whole cost again (high: the answer unblocks a
 *  session that stopped to ask, which then does the task). Rewritten: plain plus one classifier call per row. */
export function estimate(passes: RunRow[][], prompts: EvalPrompt[]) {
  const answered = new Set(prompts.filter((p) => p.answer !== undefined).map((p) => p.id))
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const base = mean(passes.map((rs) => rs.reduce((a, r) => a + r.total_cost_usd, 0)))
  const replied = passes.map((rs) => rs.filter((r) => r.asked && answered.has(r.id)))
  const reply = mean(replied.map((rs) => rs.reduce((a, r) => a + r.total_cost_usd, 0)))
  const wingman = prompts.length * CLASSIFIER_USD_PER_CALL
  return { passes: passes.length, rows: prompts.length, answered: answered.size, replies: replied.map((rs) => rs.length), base,
    plain: { low: base, high: base + reply }, rewritten: { low: base + wingman, high: base + reply + wingman }, wingman }
}

/** Exit codes: 0 done, 1 a check failed --check-baseline, 2 bad arguments (or a claude command that does not answer
 *  --version, or folders --summarize cannot combine), 3 stopped by a usage limit or an API connection error. */
export async function main(argv: string[]) {
  if (argv.includes('--summarize')) {
    const dirs: string[] = []
    let outArg: string | undefined
    for (let i = 0; i < argv.length; i++) {   // every folder, wherever it stands; --out's value is not one
      const a = argv[i]!
      if (a === '--summarize') continue
      if (a === '--out') { outArg = argv[++i]; continue }
      if (a.startsWith('-')) { console.error(`--summarize takes run folders and --out only, not ${a}`); return 2 }
      dirs.push(a)
    }
    if (!dirs.length) { console.error('--summarize needs at least one run folder'); return 2 }
    if (outArg !== undefined) {   // never over another run folder's files, under any spelling of its path
      const o = resolve(outArg)
      const held = ['meta.json', 'runs.jsonl'].filter((f) => existsSync(join(o, f)))
      if (held.length) { console.error(`--out ${outArg} holds ${held.join(' and ')}: pick a folder that is not a run folder`); return 2 }
      if (existsSync(o) && dirs.some((d) => existsSync(d) && realpathSync.native(d) === realpathSync.native(o))) {
        console.error(`--out ${outArg} is one of the folders`)
        return 2
      }
    }
    let md: string
    try { md = summarizeDirs(dirs) } catch (e) { console.error(`--summarize: cannot combine: ${(e as Error).message}`); return 2 }
    if (!outArg) { console.log(md); return 0 }
    mkdirSync(resolve(outArg), { recursive: true })
    writeFileSync(join(resolve(outArg), 'summary.md'), md)
    console.log(`${md}\n-> ${join(resolve(outArg), 'summary.md')}`)
    return 0
  }
  const promptsPath = arg(argv, '--prompts', join(import.meta.dir, 'prompts.jsonl'))!
  const cases = resolve(arg(argv, '--cases', join(import.meta.dir, 'cases'))!)
  const wtArg = arg(argv, '--worktrees')
  const worktrees = wtArg ? resolve(wtArg) : undefined
  if (worktrees) {   // a worktree folder inside a repo would put run worktrees inside that repo's tree
    let d = worktrees
    while (!existsSync(d)) d = dirname(d)
    if (Bun.spawnSync(['git', '-C', d, 'rev-parse', '--is-inside-work-tree'], { stdout: 'pipe', stderr: 'ignore' }).stdout.toString().trim() === 'true') {
      console.error(`--worktrees ${worktrees} is inside a git work tree; pick a folder outside every repo`)
      return 2
    }
  }
  const ids = arg(argv, '--ids')?.split(',')
  let prompts = loadPrompts(promptsPath)
  if (ids) prompts = prompts.filter((p) => ids.includes(p.id))

  if (argv.includes('--snapshot')) {
    console.log(`# ${new Date().toISOString()} ${SNAPSHOT_METHOD}`)
    for (const r of new Set(prompts.map((p) => p.repo))) console.log(repoSnapshot(r))
    return 0
  }
  if (argv.includes('--estimate')) {
    const dirs: string[] = []
    for (let i = argv.indexOf('--estimate') + 1; i < argv.length && !argv[i]!.startsWith('-'); i++) dirs.push(argv[i]!)
    if (!dirs.length) dirs.push(...['baseline-v2-p1', 'baseline-v2-p2'].map((d) => join(import.meta.dir, 'runs', d)))
    const missing = dirs.filter((d) => !existsSync(join(d, 'runs.jsonl')))
    if (missing.length) { console.error(`--estimate: no runs.jsonl in ${missing.join(', ')}`); return 2 }
    const e = estimate(dirs.map((d) => readFileSync(join(d, 'runs.jsonl'), 'utf8').split('\n').filter((l) => l.trim())
      .map((l) => JSON.parse(l) as RunRow).filter((r) => !ids || ids.includes(r.id))), prompts)
    const usd = (x: number) => `$${x.toFixed(2)}`
    console.log(`From ${e.passes} pass(es) of ${e.rows} rows (${e.answered} with a written answer): a plain pass cost ${usd(e.base)}; ` +
      `${e.replies.join(' and ')} rows ended on a question that has an answer, so they get a reply turn.\n` +
      `Expected cost per pass (API-equivalent, plan usage):\n` +
      `- plain:     ${usd(e.plain.low)} to ${usd(e.plain.high)}\n` +
      `- rewritten: ${usd(e.rewritten.low)} to ${usd(e.rewritten.high)} (with ${e.rows} classifier calls, about ${usd(e.wingman)})\n` +
      `Two passes per arm: ${usd(2 * (e.plain.low + e.rewritten.low))} to ${usd(2 * (e.plain.high + e.rewritten.high))} in all. ` +
      `Hard ceiling per pass: ${e.rows} rows x $${PER_RUN_BUDGET_USD} --max-budget-usd = $${e.rows * PER_RUN_BUDGET_USD}.`)
    return 0
  }
  if (argv.includes('--check-baseline')) {
    const rows = await checkBaseline(prompts, { cases, worktrees })
    const bad = rows.filter((r) => !r.ok)
    console.log(`${rows.length} checks: ${rows.length - bad.length} fail at their commit, fail on wrong.txt and pass on the ` +
      `reference; ${bad.length} bad${bad.length ? `: ${bad.map((r) => r.id).join(', ')}` : ''}`)
    return bad.length ? 1 : 0
  }

  const cap = arg(argv, '--max-cost-usd')
  if (!cap || !(Number(cap) > 0)) {
    console.error('--max-cost-usd <amount> is required: every run draws on the plan, so the cap is never implied')
    return 2
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '')
  const out = resolve(arg(argv, '--out', join(import.meta.dir, 'runs', stamp))!)
  const claude = claudeCommand(arg(argv, '--claude', 'claude')!)
  const runs = Number(arg(argv, '--runs', '3'))
  const jobs = Number(arg(argv, '-j', '1'))
  const arm = arg(argv, '--arm', 'plain') as Arm
  if (arm !== 'plain' && arm !== 'rewritten') { console.error(`--arm is plain or rewritten, not ${arm}`); return 2 }
  const policyArg = arg(argv, '--policy')
  if (policyArg !== undefined && arm !== 'rewritten') { console.error('--policy is for --arm rewritten only'); return 2 }
  const claude_version = await claudeVersion(claude)
  if (!claude_version) {
    console.error(`\`${claude.join(' ')} --version\` failed, so the runs would fail too; nothing was started`)
    return 2
  }
  const loaded = await loadConfig()
  let policy: Partial<Record<string, Policy>>
  try { policy = parsePolicy(policyArg, loaded) } catch (e) { console.error((e as Error).message); return 2 }
  const config = arm === 'rewritten' ? withPolicy(loaded, policy) : undefined
  const o: ReplayOptions = { out, cases, worktrees, claude, runs, jobs, maxCostUsd: Number(cap), stamp: newStamp(), arm, config }
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'meta.json'), JSON.stringify({ arm, prompts: prompts.length, runs, jobs, claude, claude_version, model: MODEL,
    effort: EFFORT, args: claudeArgs(), max_cost_usd: o.maxCostUsd, stamp: o.stamp, started: new Date().toISOString(),
    prompts_hash: promptsHash(promptsPath), cases_hash: treeHash(cases), harness_hash: harnessHash(),
    policy, config_hash: hash(`${readFileSync(CONFIG_PATH, 'utf8')}\0${JSON.stringify(policy)}`) }, null, 2))   // the effective config
  console.log(`${versionLine(claude_version)}\n${prompts.length} prompts x ${runs} runs, ${arm} arm` +
    (Object.keys(policy).length ? ` (policy ${JSON.stringify(policy)})` : '') + ` -> ${out}`)
  const rows = await replay(prompts, o)
  if (live.stopping) await live.stopped   // a signal: its worktrees are gone before they are counted
  const md = `${versionLine(claude_version)}\n${versionCheckLine(rows, claude_version)}\n\n${summaryMarkdown(rows)}` +
    (jobs > 1 ? JOBS_NOTE : '')
  writeFileSync(join(out, 'summary.md'), md)
  console.log(`\n${md}`)
  const repos = prompts.map((p) => p.repo)
  const left = leftoverWorktrees(repos, worktrees ? [worktrees] : [...new Set(repos.map(worktreeRoot))], o.stamp!)
  console.log(`worktrees left by this run: ${left.ours.length}${left.ours.length ? `: ${left.ours.join(', ')}` : ''}`)
  if (left.stale.length) console.log(`other worktrees under the same folders (other or killed invocations; not removed): ${left.stale.join(', ')}`)
  if (rows.some((r) => r.status === 'limit')) {
    console.error('stopped: usage limit reached; rows after it were not run (status "limit")')
    return 3
  }
  if (rows.some((r) => r.status === 'api_error')) {
    console.error('stopped: API connection error; rows after it were not run (status "api_error")')
    return 3
  }
  return 0
}

if (import.meta.main) {
  exitCleanlyOnSignals()
  const code = await main(Bun.argv.slice(2)).catch((e) => { if (!live.stopping) throw e; return 0 })
  if (live.stopping) await live.stopped   // a signal: exit with its code once the cleanup is done
  process.exit(live.stopping ? live.stopCode : code)
}
