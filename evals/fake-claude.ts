// A stand-in for `claude -p --output-format stream-json --verbose`: reads the prompt on stdin and prints canned
// events, ending with a result shaped like engine/types.ts ClaudeJsonResult. No model call, no network.
//   bun evals/fake-claude.ts -p ...           (replay.ts --claude "bun evals/fake-claude.ts")
// With `--input-format stream-json` (as replay.ts runs it) each stdin line is a user message and gets a turn of its own,
// ending in a result whose total_cost_usd and modelUsage are running totals (the docs' streaming input mode); it exits
// when stdin closes. Without it, the whole stdin is one prompt. With `--json-schema` it stands in for the classifier's
// Haiku call instead: one JSON result with `structured_output`, nothing logged.
// Knobs (env): FAKE_CLAUDE_ANSWER  the final answer (default "Done.")
//              FAKE_CLAUDE_ANSWERS a JSON array: the answer of turn 1, 2, ... (the last one repeats)
//              FAKE_CLAUDE_TURN_MS a JSON array: how long turn 1, 2, ... works before it answers (the last one repeats)
//              FAKE_CLAUDE_READING the classifier's reading, JSON (default a small change with no question)
//              FAKE_CLAUDE_WRITE   a file to create in the working directory, as a code change
//              FAKE_CLAUDE_DELAY_MS wait before the first event (start-up time)
//              FAKE_CLAUDE_LOG     append {argv, env names, cwd, turn, prompt} as one JSON line per user message, for the tests
//              FAKE_CLAUDE_ERROR   end with an is_error result carrying this text
//              FAKE_CLAUDE_HANG_MS wait this long after the first event (timeout and Ctrl-C tests)
//              FAKE_CLAUDE_NO_RESULT exit 1 after the first event, with no result event; "2": the same on turn 2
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
const argv = Bun.argv.slice(2)
const FAKE_VERSION = '0.0.0-fake (Claude Code)'
if (argv.includes('--version')) {
  if (env.FAKE_CLAUDE_VERSION_FAIL) { process.stderr.write('fake claude: --version failed\n'); process.exit(1) }
  console.log(FAKE_VERSION)
  process.exit(0)
}
if (argv.includes('--json-schema')) {   // the classifier's call (engine/pipeline.ts askClassifier)
  await new Response(Bun.stdin.stream()).text()
  const reading = env.FAKE_CLAUDE_READING ? JSON.parse(env.FAKE_CLAUDE_READING) : { workflow: 'change', task_type: null, ask: null,
    second_job: null, size: 'small', risk_high: false, continues_previous: false }
  console.log(JSON.stringify({ type: 'result', subtype: 'success', is_error: false, result: '', structured_output: reading,
    total_cost_usd: 0.0004, modelUsage: { 'claude-haiku-5-5': {} } }))
  process.exit(0)
}
if (env.FAKE_CLAUDE_IGNORE_TERM) process.on('SIGTERM', () => {})
const stubborn = (detached: boolean) =>
  Bun.spawn([process.execPath, '-e', "process.on('SIGTERM', () => {}); setTimeout(() => {}, 60_000)"], { detached, stdout: 'ignore', stderr: 'ignore' })
const child = env.FAKE_CLAUDE_CHILD ? stubborn(false) : null
const detached = env.FAKE_CLAUDE_DETACHED ? stubborn(true) : null
child?.unref()      // the fake may exit first; the harness must stop what is left in the run's group
detached?.unref()   // and what is left in groups below it

/** The user messages: stdin's lines with --input-format stream-json, else all of stdin as one. */
async function* messages(): AsyncGenerator<string> {
  if (argv[argv.indexOf('--input-format') + 1] !== 'stream-json') { yield await new Response(Bun.stdin.stream()).text(); return }
  const dec = new TextDecoder()
  let buf = ''
  for await (const chunk of Bun.stdin.stream()) {
    buf += dec.decode(chunk, { stream: true })
    for (let i = buf.indexOf('\n'); i >= 0; i = buf.indexOf('\n')) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      if (!line.trim()) continue
      const c = JSON.parse(line).message.content
      yield typeof c === 'string' ? c : c.map((x: { text?: string }) => x.text ?? '').join('')
    }
  }
}

const session_id = crypto.randomUUID()
const model = env.FAKE_CLAUDE_MODEL ?? 'claude-opus-5-5'
const say = (o: unknown) => process.stdout.write(JSON.stringify(o) + '\n')
const turnMs: number[] = env.FAKE_CLAUDE_TURN_MS ? JSON.parse(env.FAKE_CLAUDE_TURN_MS) : [0]
const answers: string[] = env.FAKE_CLAUDE_ANSWERS ? JSON.parse(env.FAKE_CLAUDE_ANSWERS) : [env.FAKE_CLAUDE_ERROR ?? env.FAKE_CLAUDE_ANSWER ?? 'Done.']
let turn = 0
const crashOn = env.FAKE_CLAUDE_NO_RESULT ? Number(env.FAKE_CLAUDE_NO_RESULT) || 1 : 0   // the turn that ends with no result
const crash = () => { process.stderr.write(`${env.FAKE_CLAUDE_STDERR ?? 'fake claude: crashed'}\n`); process.exit(1) }
for await (const prompt of messages()) {
  turn++
  if (env.FAKE_CLAUDE_LOG) {
    appendFileSync(env.FAKE_CLAUDE_LOG, JSON.stringify({ pid: process.pid, child: child?.pid ?? null, detached: detached?.pid ?? null, vars: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: env.CLAUDE_CODE_DISABLE_AUTO_MEMORY, PYTHONDONTWRITEBYTECODE: env.PYTHONDONTWRITEBYTECODE,
      PYTEST_ADDOPTS: env.PYTEST_ADDOPTS, npm_config_offline: env.npm_config_offline }, argv, env: Object.keys(env).sort(), cwd: process.cwd(), turn, prompt }) + '\n')
  }
  if (turn === 1) {
    await Bun.sleep(Number(env.FAKE_CLAUDE_DELAY_MS ?? 0))
    say({ type: 'system', subtype: 'init', session_id, model, cwd: process.cwd(), tools: [], mcp_servers: [],
      claude_code_version: env.FAKE_CLAUDE_INIT_VERSION ?? FAKE_VERSION.split(' ')[0] })
    await Bun.sleep(Number(env.FAKE_CLAUDE_HANG_MS ?? 0))
    if (crashOn === 1) crash()
    if (env.FAKE_CLAUDE_WRITE) writeFileSync(env.FAKE_CLAUDE_WRITE, 'changed by fake claude\n')
  } else if (turn === crashOn) crash()
  await Bun.sleep(turnMs[Math.min(turn, turnMs.length) - 1]!)
  const answer = answers[Math.min(turn, answers.length) - 1]!
  say({ type: 'assistant', session_id, message: { role: 'assistant', model, content: [{ type: 'text', text: answer }] } })
  say({   // total_cost_usd and modelUsage: running totals; usage and num_turns: this turn's
    type: 'result', subtype: env.FAKE_CLAUDE_ERROR ? 'error_during_execution' : 'success', session_id, uuid: crypto.randomUUID(),
    is_error: Boolean(env.FAKE_CLAUDE_ERROR), result: answer, num_turns: 3, duration_ms: 1200, duration_api_ms: 900,
    stop_reason: 'end_turn', total_cost_usd: 0.0425 * turn,
    usage: { input_tokens: 12, output_tokens: 340, cache_creation_input_tokens: 5000, cache_read_input_tokens: 20000 },
    modelUsage: {
      [model]: { inputTokens: 12 * turn, outputTokens: 340 * turn, cacheReadInputTokens: 20000 * turn, cacheCreationInputTokens: 5000 * turn,
        webSearchRequests: 0, costUSD: 0.04 * turn, contextWindow: 200000, maxOutputTokens: 32000 },
      'claude-haiku-5-5': { inputTokens: 3 * turn, outputTokens: 40 * turn, cacheReadInputTokens: 1000 * turn, cacheCreationInputTokens: 200 * turn,
        webSearchRequests: 0, costUSD: 0.0025 * turn, contextWindow: 200000, maxOutputTokens: 32000 },
    },
    permission_denials: [],
  })
}
