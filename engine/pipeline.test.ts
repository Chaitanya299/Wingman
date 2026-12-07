// engine/pipeline.test.ts: the pipeline against drivers/fake-claude.ts and a shell stand-in for the Haiku call.
// No model call, no network.
import { afterAll, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  askHaiku,
  loadConfig,
  newSession,
  parsePick,
  prepare,
  send,
  sendReason,
  usageDelta,
  writeLog,
  type Ready,
  type SessionState,
} from "./pipeline.ts";
import { classify } from "./classifier/index.ts";
import { passLine, switchLine } from "./ui/screen.ts";
import type { ModelUsage } from "./types.ts";

const FAKE_KEY = "sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE"; // matches hasSecret's shape; not a real key
const config = await loadConfig();
const fake = [process.execPath, join(import.meta.dir, "..", "drivers", "fake-claude.ts")];
const env = { PATH: process.env.PATH };
// Stand-in for `claude -p ... --output-format json`: drops the prompt, prints $REPLY. Extra args land in $1.. unused.
const haiku = (reply: string, timeout_ms = 2000) => ({
  claude: ["sh", "-c", 'cat >/dev/null; printf %s "$REPLY"', "fake"],
  env: { ...env, REPLY: reply },
  timeout_ms,
});
const json = (result: string) => JSON.stringify({ type: "result", is_error: false, result });
const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(join(tmpdir(), "wingman-pipe-"));
  dirs.push(d);
  return d;
};
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
const ready = (p: Awaited<ReturnType<typeof prepare>>): Ready => {
  if (p.kind !== "ready") throw new Error(`expected ready, got ${p.kind}`);
  return p;
};

test("config is read from Wingman's own config/enhancer.toml", () => {
  expect(config.default_tier).toBe("opus");
  expect(config.allowed_models).toContain("sonnet");
});

test("a control message goes as typed, on the default tier before the first turn", async () => {
  const p = ready(await prepare("/compact", newSession(), { config, haiku: false }));
  expect(p).toMatchObject({ pass_through: true, reason: "command", text: "/compact", model: "opus", effort: "medium", decision: null });
});

test("a pass-through keeps the session's model and effort", async () => {
  const s = { ...newSession(), session_id: "s1", model: "haiku", effort: "low" } satisfies SessionState;
  expect(ready(await prepare("/compact", s, { config, haiku: false }))).toMatchObject({ model: "haiku", effort: "low" });
});

test("a secret passes through unclassified and is flagged", async () => {
  const p = ready(await prepare(`use ${FAKE_KEY} for the test client`, newSession(), { config, haiku: false }));
  expect(p).toMatchObject({ pass_through: true, reason: "secret", secret: true, classified: null });
});

test("--raw sends as typed without classifying", async () => {
  expect(ready(await prepare("fix the login", newSession(), { config, raw: true }))).toMatchObject({ reason: "raw", classified: null });
});

test("a clear prompt is routed and sent on the router's session model", async () => {
  const p = ready(await prepare("what calls parseConfig in engine/router/index.ts?", newSession(), { config, haiku: false }));
  expect(p.pass_through).toBe(false);
  expect(p.reason).toBe("already clear");
  expect(p.decision).not.toBeNull();
  expect([p.model, p.effort]).toEqual([p.decision!.session_model, p.decision!.session_effort]);
});

test("a vague prompt asks; answering reuses the classification and sends a brief", async () => {
  const a = await prepare("fix the login", newSession(), { config, haiku: false });
  if (a.kind !== "ask") throw new Error("expected ask");
  expect(a.questions.length).toBeGreaterThan(0);
  const answers = Object.fromEntries(a.questions.map((q) => [q.slot, "the login form returns 500 after submit"]));
  // haiku would throw if called: the Ask's classification is reused.
  const p = ready(await prepare("fix the login", newSession(), { config, answers, classified: a.classified, haiku: { claude: ["/nonexistent"] } }));
  expect(p).toMatchObject({ asked: true, pass_through: false, reason: "brief" });
  expect(p.text).toContain("the login form returns 500 after submit");
});

test("unsure rules: the Haiku pick re-classifies the prompt", async () => {
  const p = await prepare("fix the login", newSession(), { config, haiku: haiku(json('{"task_type":"debug","second_type":null}')) });
  const c = p.classified!;
  expect(c.decided_by).toBe("haiku");
  expect(c.task_type).toBe("debug");
  expect(c.framework).toBe("Investigate");
});

test("unsure rules and a failed Haiku call: sent as typed on the current model (ADR-0010, checklist 4.8)", async () => {
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "high", context_tokens: 5000 } satisfies SessionState;
  const pr = "make the header look better"; // unsure, low risk
  const failures = [
    ...["not json", json("no type here"), json('{"task_type":"nonsense"}'), JSON.stringify({ is_error: true, result: "x" })].map((r) => haiku(r)),
    { claude: ["/nonexistent/claude"], env, timeout_ms: 2000 }, // a missing binary
    { claude: ["sh", "-c", "printf partial; exit 3", "fake"], env, timeout_ms: 2000 }, // a crash with partial output
  ];
  for (const h of failures) {
    const p = ready(await prepare(pr, s, { config, haiku: h }));
    // No classification rides along, so nothing later can rebuild a brief or a question from the rules' guess.
    expect(p).toMatchObject({ pass_through: true, reason: "unsure", text: pr, classified: null, added: [], model: "sonnet", effort: "high" });
    expect(p.decision).toMatchObject({ ask: false, side: null, route: { mode: "stay", model: "sonnet", effort: "high" } });
    expect(p.decision!.route.reason).toBe("As typed on sonnet: the rules were unsure and Haiku gave no answer.");
    expect(passLine(p)).toBe("sent as typed: the rules were unsure and Haiku gave no answer on Sonnet");
  }
});

test("unsure rules and a Haiku timeout: sent as typed", async () => {
  const slow = { claude: ["sh", "-c", "sleep 5", "fake"], env, timeout_ms: 300 };
  const p = ready(await prepare("make the header look better", newSession(), { config, haiku: slow }));
  expect(p).toMatchObject({ pass_through: true, reason: "unsure", text: "make the header look better", model: "opus" });
});

test("unsure and sent as typed: the router's floor, confirm rule, named model and Fable note still apply", async () => {
  const bad = haiku("not json");
  const small = { ...newSession(), session_id: "s1", model: "haiku", effort: "low", context_tokens: 5000 } satisfies SessionState;
  const big = { ...small, context_tokens: 150_000 };
  for (const pr of ["fix the login", "drop the users table in prod"]) {
    const p = ready(await prepare(pr, small, { config, haiku: bad }));
    expect(p).toMatchObject({ reason: "unsure", text: pr, model: "opus", classified: null });
    expect(p.decision!.ask).toBe(false); // a small context: no confirm needed
    expect(switchLine(p, "haiku")).toContain("risky change stays on Opus or above");
    expect(ready(await prepare(pr, big, { config, haiku: bad })).decision!.ask).toBe(true); // checklist 8.6
  }
  // A named model is used; below the risk floor it is still lifted.
  expect(ready(await prepare("make the header look better", small, { config, haiku: bad, requested: "sonnet" }))).toMatchObject({ model: "sonnet" });
  expect(ready(await prepare("fix the login", small, { config, haiku: bad, requested: "sonnet" }))).toMatchObject({ model: "opus" });
  // A named Fable gets the router's Team-plan note and, on a big context, a confirm.
  const fable = ready(await prepare("make the header look better", big, { config, haiku: bad, requested: "fable" }));
  expect(fable.decision!.route.reason).toContain("counts against the Team plan");
  expect(fable.decision!.ask).toBe(true);
  // With Opus not allowed, a risky prompt is not sent below the floor without asking.
  const noOpus = { ...config, allowed_models: ["haiku", "sonnet", "fable"] } as typeof config;
  expect(ready(await prepare("fix the login", small, { config: noOpus, haiku: bad })).decision!.ask).toBe(true);
  // A first turn keeps the router's reason when something was forced: the Fable note, and why a confirm is asked.
  const firstFable = ready(await prepare("make the header look better", newSession(), { config, haiku: bad, requested: "fable" }));
  expect(firstFable).toMatchObject({ model: "fable" });
  expect(firstFable.decision!.route.reason).toContain("counts against the Team plan");
  const firstNoOpus = ready(await prepare("fix the login", newSession(), { config: noOpus, haiku: bad }));
  expect(firstNoOpus.decision!.ask).toBe(true);
  expect(firstNoOpus.decision!.route.reason).toContain("Opus is not allowed");
  // A session on Fable with a named model the floor refuses: the log reason never names the guessed type (M1).
  const onFable = { ...small, model: "fable", effort: "high" } satisfies SessionState;
  for (const pr of ["fix the login", "drop the users table in prod"]) {
    const p = ready(await prepare(pr, onFable, { config, haiku: bad, requested: "haiku" }));
    expect(p).toMatchObject({ model: "fable", effort: "high" });
    expect(p.decision!.route.reason).toBe("As typed on fable: the rules were unsure and Haiku gave no answer.");
  }
  // With nothing forced, a first turn says why it went as typed.
  expect(ready(await prepare("make the header look better", newSession(), { config, haiku: bad })).decision!.route.reason).toBe(
    "As typed on opus: the rules were unsure and Haiku gave no answer.",
  );
});

test("send: an unsure turn logs its reason and route, and keeps the rules' mentions for the next prompt", async () => {
  const p = ready(await prepare("the chart is wrong in Stats.tsx", newSession(), { config, haiku: haiku("not json") }));
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: fake, env } });
  if (r.kind !== "turn" || !r.outcome.ok) throw new Error("turn failed");
  expect(r.event).toMatchObject({ pass_through: true, reason: "unsure", classifier: null, rewritten_text: null, chars_added: 0 });
  expect(r.event!.route).toMatchObject({ model: p.model });
  expect(r.state.previous).toEqual({ files: ["Stats.tsx"], symbols: [] });
});

test("the Haiku call has a hard timeout", async () => {
  const t0 = performance.now();
  const pick = await askHaiku("fix the login", { claude: ["sh", "-c", "sleep 5", "fake"], env, timeout_ms: 300 });
  expect(pick).toBeNull();
  expect(performance.now() - t0).toBeLessThan(1500);
});

test("the Haiku call carries a budget cap, and its timeout stops the whole process group", async () => {
  const d = tmp();
  const pick = await askHaiku("fix the login", {
    // A grandchild holds stdout open, as a stray child of claude might.
    claude: ["sh", "-c", 'cat >/dev/null; printf %s "$*" > "$D/argv"; sleep 31 & echo $! > "$D/pid"; wait', "fake"],
    env: { ...env, D: d }, timeout_ms: 500,
  });
  expect(pick).toBeNull();
  expect(readFileSync(join(d, "argv"), "utf8")).toContain("--max-budget-usd 0.05");
  await Bun.sleep(100);
  expect(() => process.kill(Number(readFileSync(join(d, "pid"), "utf8")), 0)).toThrow();
});

test("a wingman that exits mid-call stops the Haiku call's group", async () => {
  const d = tmp();
  const script = `import { askHaiku } from ${JSON.stringify(join(import.meta.dir, "pipeline.ts"))};
    askHaiku("x", { claude: ["sh", "-c", 'cat >/dev/null; echo $$ > "$D/pid"; sleep 32', "fake"], env: { PATH: process.env.PATH, D: process.env.D }, timeout_ms: 20000 });
    setTimeout(() => process.exit(0), 400);`;
  const parent = Bun.spawn([process.execPath, "-e", script], { env: { ...env, D: d }, stdout: "ignore", stderr: "ignore" });
  await parent.exited;
  await Bun.sleep(100);
  expect(() => process.kill(Number(readFileSync(join(d, "pid"), "utf8")), 0)).toThrow();
});

test("parsePick takes the first JSON object and drops a second type equal to the first", () => {
  expect(parsePick('Sure: {"task_type":"tests","second_type":"tests"}')).toEqual({ task_type: "tests", second_type: null });
  expect(parsePick('{"task_type":"feature","second_type":"housekeeping"}')).toEqual({ task_type: "feature", second_type: "housekeeping" });
  expect(parsePick('{"task_type":"feature","second_type":"bogus"}')).toEqual({ task_type: "feature", second_type: null });
});

test("answers too long for a brief go as typed with the answers, and say why", async () => {
  const a = await prepare("fix the login", newSession(), { config, haiku: false });
  if (a.kind !== "ask") throw new Error("expected ask");
  const answers = Object.fromEntries(a.questions.map((q) => [q.slot, "the form returns 500 after submit. ".repeat(130)]));
  const p = ready(await prepare("fix the login", newSession(), { config, answers, classified: a.classified, haiku: false }));
  expect(p).toMatchObject({ reason: "brief too long", pass_through: false, asked: true });
  expect(p.text.startsWith("fix the login\n")).toBe(true);
});

test("the rewriter's reasons for sending without a brief are named", () => {
  expect(sendReason("size: brief over 4,000 characters")).toBe("brief too long");
  expect(sendReason("guard: added-fix")).toBe("rewrite refused");
  expect(sendReason("nothing to add")).toBe("already clear");
});

test("an engine error sends the prompt as typed on the current model and says why", async () => {
  const broken = { ...config, allowed_models: undefined } as unknown as typeof config;
  const p = ready(await prepare("Rename getUser to fetchUser in src/api/users.ts; npm test must pass.", newSession(), { config: broken, haiku: false }));
  expect(p).toMatchObject({ pass_through: true, reason: "error" });
  expect(p.error).toBeTruthy();
});

test("a delegate turn with a second job hands over only the main part", async () => {
  const pr = "Write the changelog entry for v2.3 from the git log";
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "medium", context_tokens: 20000 } satisfies SessionState;
  const one = ready(await prepare(pr, s, { config, classified: classify(pr), haiku: false }));
  expect(one.decision!.route).toMatchObject({ mode: "delegate", delegate_to: "helper" });
  expect(one.text.endsWith("\n\nHand this to the helper subagent.")).toBe(true);
  const two = ready(await prepare(pr, s, { config, classified: { ...classify(pr), second_type: "bug_fix" }, haiku: false }));
  expect(two.decision!.side).toBeNull();
  expect(two.text.endsWith("\n\nHand the housekeeping part to the helper subagent.\n\nDo the bug fix part yourself.")).toBe(true);
});

const mu = (n: number): ModelUsage => ({
  inputTokens: n, outputTokens: n, cacheReadInputTokens: n, cacheCreationInputTokens: n,
  webSearchRequests: 0, costUSD: n / 100, contextWindow: 200000, maxOutputTokens: 32000,
});

test("usageDelta subtracts per model and leaves out models the turn did not use", () => {
  const d = usageDelta({ a: mu(30), b: mu(5), c: mu(7) }, { a: mu(10), b: mu(5) });
  expect(Object.keys(d)).toEqual(["a", "c"]);
  expect(d.a).toMatchObject({ inputTokens: 20, cacheReadInputTokens: 20, costUSD: 0.2, contextWindow: 200000 });
});

test("send: installs Wingman's files, runs the turn, carries the totals, logs per-turn usage", async () => {
  const cwd = tmp();
  const p1 = ready(await prepare("what calls parseConfig in engine/router/index.ts?", newSession(), { config, haiku: false }));
  const r1 = await send(p1, newSession(), { cwd, run: { claude: fake, env } });
  if (r1.kind !== "turn" || !r1.outcome.ok) throw new Error("turn 1 failed");
  expect(existsSync(join(cwd, ".claude", "agents"))).toBe(true);
  const argv1 = JSON.parse(r1.outcome.turn.text).argv as string[];
  expect(argv1).not.toContain("--resume");
  expect(argv1.slice(argv1.indexOf("--model"), argv1.indexOf("--model") + 2)).toEqual(["--model", p1.model]);
  expect(r1.state).toMatchObject({ session_id: r1.outcome.turn.session_id, model: p1.model, total_cost_usd: 0.02, installed: true });
  expect(r1.state.context_tokens).toBe(10 + 9000 + 4000);
  expect(r1.event).toMatchObject({ actual_cost_usd: 0.02, pass_through: false, prompt_text: p1.prompt });
  expect(r1.event!.classifier).not.toHaveProperty("prompt");

  // Turn 2 resumes: the fake's totals are the same per model, so the turn's own usage is empty and its cost 0.03.
  const p2 = ready(await prepare("/compact", r1.state, { config, haiku: false }));
  const r2 = await send(p2, r1.state, { cwd, run: { claude: fake, env }, no_text: true });
  if (r2.kind !== "turn" || !r2.outcome.ok) throw new Error("turn 2 failed");
  const argv2 = JSON.parse(r2.outcome.turn.text).argv as string[];
  expect(argv2[argv2.indexOf("--resume") + 1]).toBe(r1.state.session_id!);
  expect(r2.event).toMatchObject({ actual_cost_usd: 0.03, model_usage: {}, prompt_text: null, rewritten_text: null });
});

test("send: context_tokens is the last main-session request, not the whole run", async () => {
  const ev = (o: unknown) => JSON.stringify(o);
  const usage = (i: number, r: number, w: number) => ({ input_tokens: i, output_tokens: 9, cache_read_input_tokens: r, cache_creation_input_tokens: w });
  const lines = [
    ev({ type: "system", subtype: "init", session_id: "s9" }),
    ev({ type: "assistant", parent_tool_use_id: null, message: { usage: usage(5, 1000, 200) } }),
    ev({ type: "assistant", parent_tool_use_id: null, message: { usage: usage(7, 1200, 300) } }),
    ev({ type: "assistant", parent_tool_use_id: null, message: { usage: usage(0, 0, 0) } }), // synthetic: keeps the last figure
    ev({ type: "assistant", parent_tool_use_id: "toolu_1", message: { usage: usage(1, 90000, 9000) } }), // a subagent's
    ev({ type: "result", subtype: "success", is_error: false, session_id: "s9", result: "done", total_cost_usd: 0.01,
      modelUsage: { "claude-opus-fake": { inputTokens: 12, outputTokens: 18, cacheReadInputTokens: 2200, cacheCreationInputTokens: 500,
        webSearchRequests: 0, costUSD: 0.01, contextWindow: 200000, maxOutputTokens: 32000 } } }),
  ].join("\n");
  const p = ready(await prepare("/compact", newSession(), { config, haiku: false }));
  const seen: unknown[] = [];
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: ["sh", "-c", 'cat >/dev/null; printf "%s\\n" "$EVENTS"', "fake"], env: { ...env, EVENTS: lines }, onEvent: (e) => seen.push(e) } });
  if (r.kind !== "turn" || !r.outcome.ok) throw new Error("turn failed");
  expect(r.state.context_tokens).toBe(7 + 1200 + 300);
  expect(seen).toHaveLength(6); // the caller's onEvent still gets every event
});

test("send: --no-text also leaves the prompt's file names and backticked spans out of the log", async () => {
  const pr = "Rename `the payroll export handling` in src/export.ts; npm test must pass.";
  const p = ready(await prepare(pr, newSession(), { config, haiku: false }));
  expect(p.classified!.mentions.symbols.length).toBeGreaterThan(0);
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: fake, env }, no_text: true });
  if (r.kind !== "turn") throw new Error("expected a turn");
  expect(JSON.stringify(r.event)).not.toContain("payroll");
  expect(JSON.stringify(r.event)).not.toContain("src/export.ts");
  expect(r.event!.classifier!.mentions).toEqual({ files: [], symbols: [], has_check: p.classified!.mentions.has_check });
});

test("send: a missing or read-only target comes back as install_error, never a throw", async () => {
  const p = ready(await prepare("/compact", newSession(), { config, haiku: false }));
  const gone = await send(p, newSession(), { cwd: "/nonexistent/wingman-target", run: { claude: fake, env } });
  expect(gone.kind).toBe("install_error");
  const ro = tmp();
  chmodSync(ro, 0o500);
  const locked = await send(p, newSession(), { cwd: ro, run: { claude: fake, env } });
  chmodSync(ro, 0o700);
  expect(locked).toMatchObject({ kind: "install_error" });
});

test("send: a secret is never logged", async () => {
  const p = ready(await prepare(`use ${FAKE_KEY} for the test client`, newSession(), { config, haiku: false }));
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: fake, env } });
  if (r.kind !== "turn") throw new Error("expected a turn");
  expect(r.event).toMatchObject({ prompt_text: null, rewritten_text: null, classifier: null, route: null });
});

test("send: a budget stop still carries the session and its cost", async () => {
  const p = ready(await prepare("budget", newSession(), { config, raw: true }));
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: fake, env } });
  if (r.kind !== "turn") throw new Error("expected a turn");
  expect(r.outcome.ok).toBe(false);
  expect(r.state.session_id).toBeTruthy();
  expect(r.event!.actual_cost_usd).toBe(0.02);
});

test("send: a crash leaves the state as it was and logs nothing", async () => {
  const p = ready(await prepare("crash", newSession(), { config, raw: true }));
  const r = await send(p, newSession(), { cwd: tmp(), run: { claude: fake, env } });
  if (r.kind !== "turn") throw new Error("expected a turn");
  expect(r.outcome.ok).toBe(false);
  expect(r.event).toBeNull();
  expect(r.state).toMatchObject({ session_id: null, total_cost_usd: 0, installed: true });
});

test("send: a different file where Wingman's agent goes stops the turn and writes nothing", async () => {
  const cwd = tmp();
  const p = ready(await prepare("/compact", newSession(), { config, haiku: false }));
  await send(p, newSession(), { cwd, run: { claude: fake, env } }); // installs
  const agent = join(cwd, ".claude", "agents", readdirSync(join(cwd, ".claude", "agents"))[0]!);
  writeFileSync(agent, "changed");
  const r = await send(p, newSession(), { cwd, run: { claude: fake, env } });
  expect(r.kind).toBe("install_conflict");
  expect(readFileSync(agent, "utf8")).toBe("changed");
});

test("writeLog appends one line per event and drops day files older than 30 days", () => {
  const dir = tmp();
  writeFileSync(join(dir, "decisions-2026-10-01.jsonl"), "{}\n");
  writeFileSync(join(dir, "decisions-2026-11-20.jsonl"), "{}\n");
  writeFileSync(join(dir, "notes.txt"), "kept");
  const now = new Date("2026-12-05T12:00:00Z");
  const ev = { session_id: "s", turn_id: "t" } as Parameters<typeof writeLog>[0];
  writeLog(ev, dir, now);
  const file = writeLog(ev, dir, now);
  expect(readFileSync(file, "utf8").trim().split("\n")).toHaveLength(2);
  expect(readdirSync(dir).sort()).toEqual(["decisions-2026-11-20.jsonl", "decisions-2026-12-05.jsonl", "notes.txt"]);
});

test("writeLog names the day file by the local date, early morning and late evening alike", () => {
  const dir = tmp();
  const ev = { session_id: "s", turn_id: "t" } as Parameters<typeof writeLog>[0];
  expect(writeLog(ev, dir, new Date(2026, 11, 5, 0, 30))).toEndWith("decisions-2026-12-05.jsonl");
  expect(writeLog(ev, dir, new Date(2026, 11, 5, 23, 30))).toEndWith("decisions-2026-12-05.jsonl");
});
