// A stand-in for `claude -p --output-format stream-json --verbose`: reads the prompt on stdin and prints canned
// events, ending with a result shaped like engine/types.ts ClaudeJsonResult. No model call, no network.
//   bun evals/fake-claude.ts -p ...           (replay.ts --claude "bun evals/fake-claude.ts")
// Knobs (env): FAKE_CLAUDE_ANSWER  the final answer (default "Done.")
//              FAKE_CLAUDE_WRITE   a file to create in the working directory, as a code change
//              FAKE_CLAUDE_DELAY_MS wait before the first event (start-up time)
//              FAKE_CLAUDE_LOG     append {argv, env names, cwd, prompt} as one JSON line, for the tests
//              FAKE_CLAUDE_ERROR   end with an is_error result carrying this text
//              FAKE_CLAUDE_HANG_MS wait this long after the first event (timeout and Ctrl-C tests)
//              FAKE_CLAUDE_NO_RESULT exit 1 after the first event, with no result event
//              FAKE_CLAUDE_STDERR  what FAKE_CLAUDE_NO_RESULT writes to stderr (default "fake claude: crashed")
//              FAKE_CLAUDE_IGNORE_TERM ignore SIGTERM (the Ctrl-C test: the harness must SIGKILL it)
//              FAKE_CLAUDE_CHILD   start a child that ignores SIGTERM and runs until killed (an MCP server, a tool)
//              FAKE_CLAUDE_DETACHED the same child, but `detached` in a group of its own (a Bash tool shell or a hook)
//              (both children give up after 60 s by themselves, so a failed test leaves nothing for long)
//              FAKE_CLAUDE_MODEL   the model the session reports and answers on (default claude-opus-5-5; a fallback)
//              FAKE_CLAUDE_VERSION_FAIL  `--version` exits 1 (the harness must refuse to start)
//              FAKE_CLAUDE_INIT_VERSION  the version the init event reports (default FAKE_VERSION's number; an update mid-pass)
// `--version` prints FAKE_VERSION and exits, as `claude --version` does.
import { appendFileSync, writeFileSync } from 'node:fs'

const env = process.env
const FAKE_VERSION = '0.0.0-fake (Claude Code)'
if (Bun.argv.includes('--version')) {
  if (env.FAKE_CLAUDE_VERSION_FAIL) { process.stderr.write('fake claude: --version failed\n'); process.exit(1) }
  console.log(FAKE_VERSION)
  process.exit(0)
}
if (env.FAKE_CLAUDE_IGNORE_TERM) process.on('SIGTERM', () => {})
const stubborn = (detached: boolean) =>
  Bun.spawn([process.execPath, '-e', "process.on('SIGTERM', () => {}); setTimeout(() => {}, 60_000)"], { detached, stdout: 'ignore', stderr: 'ignore' })
const child = env.FAKE_CLAUDE_CHILD ? stubborn(false) : null
const detached = env.FAKE_CLAUDE_DETACHED ? stubborn(true) : null
child?.unref()      // the fake may exit first; the harness must stop what is left in the run's group
detached?.unref()   // and what is left in groups below it
const prompt = await new Response(Bun.stdin.stream()).text()
if (env.FAKE_CLAUDE_LOG) {
  appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify({ pid: process.pid, child: child?.pid ?? null, detached: detached?.pid ?? null, vars: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, PYTHONDONTWRITEBYTECODE: env.PYTHONDONTWRITEBYTECODE,
    PYTEST_ADDOPTS: env.PYTEST_ADDOPTS, npm_config_offline: env.npm_config_offline }, argv: Bun.argv.slice(2), env: Object.keys(env).sort(), cwd: process.cwd(), prompt }) + '\n')
}
await Bun.sleep(Number(env.FAKE_CLAUDE_DELAY_MS ?? 0))
const session_id = crypto.randomUUID()
const model = env.FAKE_CLAUDE_MODEL ?? 'claude-opus-5-5'
const say = (o: unknown) => process.stdout.write(JSON.stringify(o) + '\n')
say({ type: 'system', subtype: 'init', session_id, model, cwd: process.cwd(), tools: [], mcp_servers: [],
  claude_code_version: env.FAKE_CLAUDE_INIT_VERSION ?? FAKE_VERSION.split(' ')[0] })
await Bun.sleep(Number(env.FAKE_CLAUDE_HANG_MS ?? 0))
if (env.FAKE_CLAUDE_NO_RESULT) { process.stderr.write(`${env.FAKE_CLAUDE_STDERR ?? 'fake claude: crashed'}\n`); process.exit(1) }
if (env.FAKE_CLAUDE_WRITE) writeFileSync(env.FAKE_CLAUDE_WRITE, 'changed by fake claude\n')
const answer = env.FAKE_CLAUDE_ERROR ?? env.FAKE_CLAUDE_ANSWER ?? 'Done.'
say({ type: 'assistant', session_id, message: { role: 'assistant', model, content: [{ type: 'text', text: answer }] } })
say({
  type: 'result', subtype: env.FAKE_CLAUDE_ERROR ? 'error_during_execution' : 'success', session_id, uuid: crypto.randomUUID(),
  is_error: Boolean(env.FAKE_CLAUDE_ERROR), result: answer, num_turns: 3, duration_ms: 1200, duration_api_ms: 900,
  stop_reason: 'end_turn', total_cost_usd: 0.0425,
  usage: { input_tokens: 12, output_tokens: 340, cache_creation_input_tokens: 5000, cache_read_input_tokens: 20000 },
  modelUsage: {
    [model]: { inputTokens: 12, outputTokens: 340, cacheReadInputTokens: 20000, cacheCreationInputTokens: 5000,
      webSearchRequests: 0, costUSD: 0.04, contextWindow: 200000, maxOutputTokens: 32000 },
    'claude-haiku-5-5': { inputTokens: 3, outputTokens: 40, cacheReadInputTokens: 1000, cacheCreationInputTokens: 200,
      webSearchRequests: 0, costUSD: 0.0025, contextWindow: 200000, maxOutputTokens: 32000 },
  },
  permission_denials: [],
})
