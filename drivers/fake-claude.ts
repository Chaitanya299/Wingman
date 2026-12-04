// drivers/fake-claude.ts: stands in for `claude -p --output-format stream-json --verbose` in headless.test.ts.
// No model call, no network. The prompt's first word picks the case:
//   ok (default)  success; the answer is JSON {argv, env, prompt}, so tests see exactly what the driver passed
//   deny          success with one permission denial
//   budget        error_max_budget_usd, exit 1          fail    error_during_execution, exit 1
//   crash         "boom" on stderr, exit 2, no events    silent  init event only, exit 0, no result
//   quit          exit 1, no output at all
//   hang          init event, then waits a minute       linger  success, then waits a minute (a hung teardown)
//   slow          waits 300 ms before the first event and 300 ms more before the result
// FAKE_PIDS=<file>: start a grandchild (`sleep 97`) and write "<own pid> <grandchild pid>" there first, so tests can
// check that stopping a run stops its children too; on a normal exit the grandchild is left behind.
// Session total: 0.02 USD on a first turn, 0.05 on a resume.
export {}; // a module, for top-level await
const prompt = await new Response(Bun.stdin.stream()).text();
const argv = Bun.argv.slice(2);
const word = prompt.trim().split(/\s+/)[0];
const at = (flag: string) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
const resumed = at("--resume");
const session_id = resumed ?? "0f0e0d0c-0000-4000-8000-000000000001";
const model = `claude-${at("--model") ?? "default"}-fake`;
const say = (o: unknown) => process.stdout.write(JSON.stringify(o) + "\n");

if (process.env.FAKE_PIDS) {
  // Left behind when the fake exits (unref). FAKE_HOLD=stdout or stderr: it also holds that stream of the run open,
  // as a stray child might.
  const hold = (s: string) => (process.env.FAKE_HOLD === s ? "inherit" : "ignore");
  const child = Bun.spawn(["/bin/sleep", "97"], { stdio: ["ignore", hold("stdout"), hold("stderr")] });
  child.unref();
  await Bun.write(process.env.FAKE_PIDS, `${process.pid} ${child.pid}`);
}
if (word === "quit") process.exit(1); // no output at all
if (word === "slow") await Bun.sleep(300);
if (word === "crash") {
  process.stderr.write("fake claude: boom\n");
  process.exit(2);
}
say({ type: "system", subtype: "init", session_id, model, apiKeySource: "none", agents: ["scout", "builder", "helper", "reviewer"] });
if (word === "hang") await Bun.sleep(60_000);
if (word === "silent") process.exit(0);
if (word === "slow") await Bun.sleep(300);

const base = {
  type: "result", session_id, uuid: crypto.randomUUID(), num_turns: 2, duration_ms: 900, duration_api_ms: 700,
  stop_reason: "end_turn", total_cost_usd: resumed ? 0.05 : 0.02,
  usage: { input_tokens: 10, output_tokens: 50, cache_creation_input_tokens: 4000, cache_read_input_tokens: 9000 },
  modelUsage: {
    [model]: { inputTokens: 10, outputTokens: 50, cacheReadInputTokens: 9000, cacheCreationInputTokens: 4000,
      webSearchRequests: 0, costUSD: 0.015, contextWindow: 200000, maxOutputTokens: 32000 },
    "claude-sonnet-fake-scout": { inputTokens: 5, outputTokens: 20, cacheReadInputTokens: 1000, cacheCreationInputTokens: 300,
      webSearchRequests: 0, costUSD: 0.005, contextWindow: 200000, maxOutputTokens: 32000 },
  },
  permission_denials: [] as unknown[],
};
if (word === "budget" || word === "fail") {
  say({ ...base, subtype: word === "budget" ? "error_max_budget_usd" : "error_during_execution", is_error: true });
  process.exit(1);
}
const denials = word === "deny" ? [{ tool_name: "Bash", tool_use_id: "toolu_01", tool_input: { command: "rm -rf build" } }] : [];
say({ ...base, subtype: "success", is_error: false, result: JSON.stringify({ argv, env: process.env, prompt }), permission_denials: denials });
if (word === "linger") await Bun.sleep(60_000);
