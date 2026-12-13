// engine/ui/ui.test.ts: the wingman loop driven by scripted keys, against drivers/fake-claude.ts. No model call.
import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { combine, promptFacts } from "../classifier/index.ts";
import { keepModel, loadConfig, mergeJobs, newSession, prepare, type Config, type Ready, type SessionState } from "../pipeline.ts";
import type { DecisionLogEvent, ModelReading, Policy, TaskType, Tier, Workflow } from "../types.ts";
import { askScreen, autoLine, jobLines, passLine, reviewScreen } from "./screen.ts";
import { runOnce, runSession, type IO, type SessionOptions } from "./session.ts";

const config = await loadConfig();
const root = join(import.meta.dir, "..", "..");
const fake = [process.execPath, join(root, "drivers", "fake-claude.ts")];
const env = { PATH: process.env.PATH };
const CLEAR = "what calls parseConfig in engine/router/index.ts?";
const SPLIT = "list the callers of parseConfig and tidy the imports";

/** Config with these workflows' policies changed (the rest stay "pass") and these types measured reliable. */
const withPolicy = (policies: Partial<Record<Workflow, Policy>>, reliable_types: TaskType[] = []): Config => ({
  ...config,
  classifier: {
    reliable_types,
    workflows: Object.fromEntries(
      Object.entries(config.classifier.workflows).map(([w, c]) => [w, { ...c, policy: policies[w as Workflow] ?? c.policy }]),
    ) as Config["classifier"]["workflows"],
  },
});
const BRIEF = withPolicy({ diagnose: "brief" });
const reading = (r: Partial<ModelReading> = {}): ModelReading => ({
  workflow: "change", task_type: null, ask: null, second_job: null, size: "small", risk_high: false, continues_previous: true, ...r,
});
const classified = (pr: string, r: Partial<ModelReading>, cfg: Config) => combine(pr, promptFacts(pr), reading(r), cfg.classifier);

/** What the stand-in classifier reads for each prompt; anything else is a small change that continues the task. */
const READINGS: Record<string, Partial<ModelReading>> = {
  "fix the login": { workflow: "diagnose", ask: { slot: "symptom", question: "What happens when you try to log in?" } },
  "fix the signup": { workflow: "diagnose", ask: { slot: "symptom", question: "What happens when you sign up?" } },
  [CLEAR]: { workflow: "question" },
  "what else calls parseConfig in engine/router/index.ts?": { workflow: "question" },
  "what calls writeLog in engine/pipeline.ts?": { workflow: "question", continues_previous: false },
  "what calls loadConfig in engine/ui/session.ts?": { workflow: "question", continues_previous: false },
  "fix the payment webhook": { workflow: "diagnose", ask: { slot: "symptom", question: "What goes wrong with the webhook?" } },
  [SPLIT]: { workflow: "question", task_type: "codebase_question", second_job: { task_type: "housekeeping", relation: "after_main" } },
};
// Stand-in for the classifier's `claude -p` call: reads the model input on stdin and replies with the strict schema's
// structured_output for the prompt in its <prompt> tag. sh drops the call's flags, so bun never sees them.
const CLASSIFIER = `const p = /<prompt>([\\s\\S]*)<\\/prompt>/.exec(await Bun.stdin.text())?.[1] ?? "";
const r = { workflow: "change", task_type: null, ask: null, second_job: null, size: "small", risk_high: false,
  continues_previous: true, ...(JSON.parse(process.env.READINGS)[p] ?? {}) };
process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "", structured_output: r,
  total_cost_usd: 0.001, modelUsage: { "claude-haiku-5-5": {} } }));`;
const classifier = {
  claude: ["sh", "-c", 'exec "$BUN" -e "$SCRIPT"', "fake"],
  env: { ...env, BUN: process.execPath, SCRIPT: CLASSIFIER, READINGS: JSON.stringify(READINGS) },
  timeout_ms: 4000,
};
const dirs: string[] = [];
const tmp = () => { const d = mkdtempSync(join(tmpdir(), "wingman-ui-")); dirs.push(d); return d; };
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

/** Scripted IO: lines and keys are taken in order; running out of lines ends the session. */
function scripted(lines: string[], keys: string[] = [], edits: string[] = []) {
  const outs: string[] = [];
  const io: IO = {
    line: async () => (lines.length ? lines.shift()! : null),
    key: async () => keys.shift() ?? "\u0003",
    out: (t) => outs.push(t),
    edit: async (t) => edits.shift() ?? t,
  };
  /** What the fake claude received, per turn: its answer is JSON {argv, env, prompt}. */
  const sent = () => outs.filter((o) => o.startsWith('{"argv"')).map((o) => JSON.parse(o) as { argv: string[]; prompt: string });
  return { io, outs, all: () => outs.join("\n"), sent };
}
const opts = (events: DecisionLogEvent[] = [], extra: Partial<SessionOptions> = {}): SessionOptions => ({
  cwd: tmp(), config, haiku: classifier, run: { claude: fake, env }, log: (e) => events.push(e), ...extra,
});
const model = (argv: string[]) => argv[argv.indexOf("--model") + 1];
const ready = (p: Awaited<ReturnType<typeof prepare>>): Ready => { if (p.kind !== "ready") throw new Error("expected ready"); return p; };

test("review mode: the model's question first, then the brief with framework, model and added, sent on Enter", async () => {
  const s = scripted(["fix the login", "the form returns 500 after submit"], ["\r"]);
  const events: DecisionLogEvent[] = [];
  expect(await runSession(s.io, opts(events, { config: BRIEF }))).toBe(0);
  const all = s.all();
  // The question comes before anything is rewritten or sent.
  expect(all.indexOf("1. ")).toBeLessThan(all.indexOf("Framework: "));
  expect(all).toMatch(/Framework: \w+ · Model: \w+ · Added: [^\n]*symptom/);
  expect(all).toContain("[Enter] send   [e] edit   [o] send original   [a] automatic mode");
  const [turn] = s.sent();
  expect(turn!.prompt).toContain("the form returns 500 after submit");
  expect(turn!.prompt).toContain("<original>fix the login</original>");
  expect(events).toHaveLength(1);
  expect(events[0]!.asked_question).toBe(true);
  expect(events[0]!.classifier_call).toMatchObject({ outcome: "ok" }); // the Ask's call, logged with the answered turn
  expect(events[0]!.rules_ms).toEqual(expect.any(Number)); // and its gate-and-rules time
});

test("the pass policy: the question, then the typed words and the answer, with no review screen", async () => {
  const s = scripted(["fix the login", "the form returns 500 after submit"]);
  await runSession(s.io, opts());
  expect(s.all()).toContain("1. What happens when you try to log in?");
  expect(s.all()).not.toContain("[Enter] send");
  expect(s.all()).toContain("sent as typed (diagnose)");
  expect(s.sent()[0]!.prompt).toBe("fix the login\nsymptom: the form returns 500 after submit");
});

test("Enter skips the model's question: the prompt still goes routed, above the risk floor, with its call logged", async () => {
  const s = scripted([CLEAR, "fix the payment webhook", ""]);
  const events: DecisionLogEvent[] = [];
  await runSession(s.io, opts(events, { mode: "auto" }));
  const [first, second] = s.sent();
  expect(model(first!.argv)).toBe("sonnet");
  expect(second!.prompt).toBe("fix the payment webhook"); // the skipped slot adds no line
  expect(model(second!.argv)).toBe("opus"); // payments: the floor lifts it off the session's Sonnet
  expect(events[1]).toMatchObject({ reason: "as typed", asked_question: true, classifier_call: { outcome: "ok" }, route: { model: "opus" } });
  expect(events[1]!.rules_ms).toEqual(expect.any(Number));
});

test("a second job runs on its own only from the review screen until the replay shows splitting helps (ADR-0010)", async () => {
  const cfg = withPolicy({ question: "brief" }, ["codebase_question", "housekeeping"]);
  const side = "housekeeping part to the helper subagent";
  const review = scripted([SPLIT], ["\r"]);
  await runSession(review.io, opts([], { config: cfg }));
  expect(review.all()).toContain("2. housekeeping: Haiku (after 1)");
  expect(review.sent()[0]!.prompt).toContain(side);
  const auto = scripted([SPLIT]);
  await runSession(auto.io, opts([], { config: cfg, mode: "auto" }));
  expect(auto.sent()[0]!.prompt).not.toContain(side);
  expect(auto.all()).not.toContain("job 2 on");
  const run = await runOnce(SPLIT, opts([], { config: cfg }));
  expect(JSON.parse(String(run.out.answer)).prompt).not.toContain(side);
});

test("review keys: e edits the brief, o sends the original, a switches to automatic mode", async () => {
  const edit = scripted(["fix the login", "500 after submit"], ["e", "\r"], ["MY EDITED BRIEF"]);
  await runSession(edit.io, opts([], { config: BRIEF }));
  expect(edit.sent()[0]!.prompt).toBe("MY EDITED BRIEF");

  const orig = scripted(["fix the login", "500 after submit"], ["o"]);
  await runSession(orig.io, opts([], { config: BRIEF }));
  expect(orig.sent()[0]!.prompt).toBe("fix the login");

  const auto = scripted(["fix the login", "500 after submit", "fix the signup", "it hangs"], ["a"]);
  await runSession(auto.io, opts([], { config: BRIEF }));
  expect(auto.sent()).toHaveLength(2);
  expect(auto.all()).toContain("mode: auto");
  expect(auto.outs.filter((o) => o.includes("[Enter] send"))).toHaveLength(1); // no second review screen
});

test("a named model, then failed classifier calls: sent as typed, never asked or rebuilt (ADR-0010)", async () => {
  const failing = { claude: ["sh", "-c", 'cat >/dev/null; printf "not json"', "fake"], env, timeout_ms: 2000 };
  const s = scripted(["/set model sonnet", CLEAR, "fix the login in src/auth.ts"]);
  const events: DecisionLogEvent[] = [];
  await runSession(s.io, opts(events, { mode: "auto", haiku: failing }));
  const sent = s.sent();
  expect(sent).toHaveLength(2);
  expect(sent.map((t) => t.prompt)).toEqual([CLEAR, "fix the login in src/auth.ts"]); // both exactly as typed
  expect(model(sent[1]!.argv)).toBe("opus"); // the risk floor still lifts the risky one
  expect(events.map((e) => e.reason)).toEqual(["unsure", "unsure"]);
  expect(s.all()).not.toContain("a few facts only you have");
  expect(s.all()).not.toContain("model: picked per turn again");
});

test("automatic mode prints one line; a prompt under the pass policy says 'sent as typed'", async () => {
  const s = scripted(["fix the login", "500 after submit", CLEAR]);
  await runSession(s.io, opts([], { mode: "auto", config: BRIEF }));
  expect(s.all()).not.toContain("[Enter] send");
  expect(s.outs.some((o) => /^\w+ · \w+ · added /.test(o))).toBe(true);
  expect(s.all()).toContain("sent as typed (question) on Opus"); // it continues the task: no switch down mid-task
  expect(s.sent()[1]!.prompt).toBe(CLEAR);
});

test("the * bypass sends the prompt exactly as typed, without the *", async () => {
  const s = scripted(["*fix the login now, no questions"]);
  await runSession(s.io, opts());
  expect(s.all()).toContain("sent as typed (bypass)");
  expect(s.sent()[0]!.prompt).toBe("fix the login now, no questions");
});

test("commands: /raw, /set, /new, /help and /quit", async () => {
  const s = scripted(["/help", "/raw", "fix the login", "/raw", "/set auto", "/new", "/quit", "never read"]);
  expect(await runSession(s.io, opts())).toBe(0);
  const all = s.all();
  expect(all).toContain("/set auto");
  expect(all).toContain("raw: prompts go as typed");
  expect(all).toContain("sent as typed (raw)");
  expect(s.sent()[0]!.prompt).toBe("fix the login"); // raw: no question asked
  expect(all).toContain("mode: auto");
  expect(all).toContain("new session");
});

test("a call refused by Wingman's own deny rule is shown as blocked, with no r offer", async () => {
  const s = scripted(["*deny this one"], ["r"]);
  await runSession(s.io, opts([], { disallowed_tools: ["Bash(rm -rf *)"] }));
  expect(s.all()).toContain("blocked by Wingman's deny rules: Bash(rm -rf build)");
  expect(s.all()).not.toContain("[r] allow and carry on");
  expect(s.sent()).toHaveLength(1); // no rerun
});

test("a denied tool call is shown, and r carries on with it allowed", async () => {
  const s = scripted(["*deny this one"], ["r"]);
  await runSession(s.io, opts());
  expect(s.all()).toContain("denied: Bash(rm -rf build)");
  const [first, second] = s.sent();
  expect(first!.argv).not.toContain("--allowedTools");
  expect(second!.prompt).toBe("Carry on: the denied tool calls are now allowed.");
  expect(second!.argv.slice(second!.argv.indexOf("--allowedTools") + 1)).toContain("Bash(rm -rf build)");
  expect(second!.argv[second!.argv.indexOf("--resume") + 1]).toBeTruthy();
});

test("a different file where Wingman's agent goes ends the session without running anything", async () => {
  const o = opts();
  mkdirSync(join(o.cwd, ".claude", "agents"), { recursive: true });
  writeFileSync(join(o.cwd, ".claude", "agents", readdirSync(join(root, "claude", "agents"))[0]!), "mine");
  const s = scripted(["*hello"]);
  expect(await runSession(s.io, o)).toBe(1);
  expect(s.all()).toContain("nothing was run");
  expect(s.sent()).toHaveLength(0);
});

test("--no-text: the log event keeps no prompt text", async () => {
  const events: DecisionLogEvent[] = [];
  await runSession(scripted(["fix the login", "500 after submit"], ["\r"]).io, opts(events, { no_text: true, config: BRIEF }));
  expect(events[0]).toMatchObject({ prompt_text: null, rewritten_text: null });
});

test("split jobs are numbered with their models, and m merges them into one", async () => {
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "medium", context_tokens: 20000 } satisfies SessionState;
  const cfg = withPolicy({ question: "brief" }, ["codebase_question", "housekeeping"]);
  const jobs = { workflow: "question", task_type: "codebase_question", second_job: { task_type: "housekeeping", relation: "after_main" } } as const;
  const p = ready(await prepare(CLEAR, s, { config: cfg, classified: classified(CLEAR, jobs, cfg) }));
  expect(jobLines(p)).toEqual(["1. codebase question: Sonnet", "2. housekeeping: Haiku (after 1)"]);
  expect(reviewScreen(p, "sonnet")).toContain("[m] merge into one job");
  expect(autoLine(p, "sonnet")).toContain("job 2 on Haiku");
  const m = mergeJobs(p);
  expect(m.decision!.side).toBeNull();
  expect(m.text).not.toContain("hand the housekeeping part");
  expect(jobLines(m)).toEqual([]);
  expect(reviewScreen(m, "sonnet")).not.toContain("[m]");
});

test("merging a delegate split tells the main session to do the second part", async () => {
  const s = { ...newSession(), session_id: "s1", model: "opus", effort: "medium", context_tokens: 20000 } satisfies SessionState;
  const pr = "Write the changelog entry for v2.3 from the git log";
  const cfg = withPolicy({ write: "brief" }, ["housekeeping", "writing"]);
  const jobs = { workflow: "write", task_type: "housekeeping", second_job: { task_type: "writing", relation: "after_main" } } as const;
  const p = ready(await prepare(pr, s, { config: cfg, classified: classified(pr, jobs, cfg) }));
  expect(p.decision!.route.mode).toBe("delegate");
  const m = mergeJobs(p);
  expect(m.text).toContain("Do the writing part yourself.");
  expect(m.text).not.toContain("When the main job is done");
});

test("a switch the developer declines stays on the session's model; on a first turn nothing is sent", async () => {
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "medium", context_tokens: 300000 } satisfies SessionState;
  const p = ready(await prepare(CLEAR, s, { config, classified: classified(CLEAR, { workflow: "question" }, config) }));
  // An upward switch for size, not the risk floor.
  const up = { ...p, model: "opus" as const, decision: { ...p.decision!, ask: true, route: { ...p.decision!.route, mode: "switch" as const, model: "opus" as const, reason: "Switch to Opus: re-reads ~300k tokens" } } };
  const kept = keepModel(up, s, config)!;
  expect(kept).toMatchObject({ model: "sonnet", effort: "medium" });
  expect(kept.decision!.route).toMatchObject({ mode: "stay", model: "sonnet", reason: "the developer kept sonnet" });
  expect(keepModel(p, newSession(), config)).toBeNull();
});

test("screens: pass-through lines and the ask screen", async () => {
  const err = ready(await prepare("Rename getUser to fetchUser in src/api/users.ts; npm test must pass.", newSession(), { config: { ...config, allowed_models: undefined } as unknown as typeof config, haiku: false }));
  expect(passLine({ ...err, reason: "error", error: "boom" })).toBe("sent as typed: the enhancer failed (boom) on Opus");
  const a = await prepare("fix the login", newSession(), { config, haiku: classifier });
  if (a.kind !== "ask") throw new Error("expected ask");
  expect(askScreen(a)).toBe("Before the turn, a few facts only you have (Enter skips one):\n1. What happens when you try to log in?");
  expect(askScreen({ ...a, questions: [], interview: true })).toContain("/interview");
  // The facts policy adds repo facts only, so it names no framework.
  const f = ready(await prepare(CLEAR, newSession(), { config, classified: classified(CLEAR, { workflow: "question" }, config) }));
  expect(reviewScreen({ ...f, reason: "facts" }, null)).toContain("Framework: facts");
  expect(autoLine({ ...f, reason: "facts" }, null)).toStartWith("facts · Sonnet");
});

test("wingman run: one scripted turn, JSON out; a question is skipped, and the turn is still routed and logged", async () => {
  const events: DecisionLogEvent[] = [];
  const r = await runOnce("fix the login", opts(events));
  expect(r.code).toBe(0);
  expect(r.out).toMatchObject({ ok: true, reason: "as typed", unanswered: ["What happens when you try to log in?"], framework: null });
  expect(JSON.parse(String(r.out.answer)).prompt).toBe("fix the login");
  expect(events[0]).toMatchObject({ classifier_call: { outcome: "ok" }, route: { model: "opus" } }); // login: the risk floor
  expect(events[0]!.rules_ms).toEqual(expect.any(Number)); // carried past the skipped question
  const ok = await runOnce(CLEAR, opts());
  expect(ok.out).toMatchObject({ ok: true, reason: "as typed", framework: null }); // as typed: no framework
});

test("Ctrl-C during a turn cancels it and the loop goes on; Ctrl-C outside a turn leaves", async () => {
  const child = (lines: string[], hangLine: boolean) => `
    import { loadConfig } from ${JSON.stringify(join(root, "engine", "pipeline.ts"))};
    import { runSession } from ${JSON.stringify(join(import.meta.dir, "session.ts"))};
    const lines = ${JSON.stringify(lines)};
    const io = {
      line: async () => (lines.length ? lines.shift() : ${hangLine ? "new Promise(() => {})" : "null"}),
      key: async () => "\\r", out: (t) => console.log(t), edit: async (t) => t,
    };
    console.log("ready");
    const code = await runSession(io, { cwd: ${JSON.stringify(tmp())}, config: await loadConfig(), haiku: false,
      run: { claude: ${JSON.stringify(fake)}, env: { PATH: process.env.PATH } }, log: () => {} });
    console.log("exit " + code);
    process.exit(code);`;
  const start = async (src: string) => {
    const p = Bun.spawn([process.execPath, "-e", src], { stdout: "pipe", stderr: "pipe" });
    const text = new Response(p.stdout).text();
    return { p, text };
  };
  // A hanging turn: SIGINT cancels it, the loop reads the next line (none) and ends normally.
  const a = await start(child(["*hang on"], false));
  await Bun.sleep(1500);
  a.p.kill("SIGINT");
  expect(await a.p.exited).toBe(0);
  const out = await a.text;
  expect(out).toContain("turn cancelled");
  expect(out).toContain("exit 0");
  // Waiting for a prompt with no turn running: SIGINT leaves with 130.
  const b = await start(child([], true));
  await Bun.sleep(800);
  b.p.kill("SIGINT");
  expect(await b.p.exited).toBe(130);
}, 20000);

test("a decision log that cannot be written costs no answer: the loop goes on, run still prints its JSON", async () => {
  const boom = () => { throw new Error("EACCES: permission denied, mkdir '/x/.wingman'"); };
  const s = scripted(["*hello", "*again"]);
  expect(await runSession(s.io, opts([], { log: boom }))).toBe(0);
  expect(s.sent()).toHaveLength(2);
  expect(s.outs.filter((o) => o.startsWith("decision log not written: EACCES"))).toHaveLength(2);
  const r = await runOnce("*hello", opts([], { log: boom }));
  expect(r).toMatchObject({ code: 0, out: { ok: true, log_error: expect.stringContaining("EACCES") } });
});

test("an editor that does not start leaves the brief unchanged", async () => {
  const { terminalIO } = await import("./terminal.ts");
  const saved = { VISUAL: process.env.VISUAL, EDITOR: process.env.EDITOR };
  delete process.env.VISUAL;
  process.env.EDITOR = "/nonexistent/editor";
  try {
    expect(await terminalIO().edit("the brief")).toBe("the brief");
  } finally {
    if (saved.VISUAL === undefined) delete process.env.VISUAL; else process.env.VISUAL = saved.VISUAL;
    if (saved.EDITOR === undefined) delete process.env.EDITOR; else process.env.EDITOR = saved.EDITOR;
  }
});

test("Ctrl-C at the denial offer leaves with 130; /new drops the tools allowed with r", async () => {
  const quit = scripted(["*deny this"], ["\u0003"]);
  expect(await runSession(quit.io, opts())).toBe(130);
  const s = scripted(["*deny this", "/new", "*hello"], ["r"]);
  await runSession(s.io, opts());
  const [, rerun, fresh] = s.sent();
  expect(rerun!.argv).toContain("--allowedTools");
  expect(fresh!.argv).not.toContain("--allowedTools");
  expect(fresh!.argv).not.toContain("--resume");
});

test("/set model asks for a model for the task; /set model auto undoes it; an unknown one is refused", async () => {
  const s = scripted(["/set model haiku", CLEAR, "/set model gpt"]);
  await runSession(s.io, opts([], { mode: "auto" }));
  expect(model(s.sent()[0]!.argv)).toBe("haiku");
  expect(s.all()).toContain("model must be auto or one of");
  const undone = scripted(["/set model haiku", "/set model auto", CLEAR]);
  await runSession(undone.io, opts([], { mode: "auto" }));
  expect(model(undone.sent()[0]!.argv)).not.toBe("haiku");
});

test("a send without a brief still shows a model switch", async () => {
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "medium", context_tokens: 20000 } satisfies SessionState;
  const p = ready(await prepare(CLEAR, s, { config, classified: classified(CLEAR, { workflow: "question" }, config) }));
  const switched = { ...p, model: "opus" as const, reason: "brief too long" as const, added: [],
    decision: { ...p.decision!, route: { ...p.decision!.route, reason: "risky change stays on Opus or above" } } };
  expect(autoLine(switched, "sonnet")).toContain("switch: Sonnet → Opus (risky change stays on Opus or above)");
});

test("n never keeps risky work below the floor: Opus allowed or not, or after asking for Fable", async () => {
  const at = (model: Tier) => ({ ...newSession(), session_id: "s1", model, effort: "medium", context_tokens: 300000 }) satisfies SessionState;
  const only = (...allowed_models: Tier[]) => ({ ...config, allowed_models });
  const pr = "Write the changelog entry for v2.3 from the git log";
  const cfg = withPolicy({ write: "brief" }, ["housekeeping", "security"]);
  const c = classified(pr, { workflow: "write", task_type: "housekeeping", second_job: { task_type: "security", relation: "same_brief" } }, cfg);
  const cases: [SessionState, typeof config, Tier | null, Tier][] = [
    [at("sonnet"), config, null, "opus"], // the floor's own switch
    [at("haiku"), only("haiku", "sonnet"), null, "sonnet"], // no allowed model at Opus or above: Sonnet, asked
    [at("sonnet"), only("haiku", "sonnet", "fable"), null, "fable"], // Opus is not allowed, and Fable needs your OK
    [at("sonnet"), config, "fable", "fable"], // a requested Fable, asked for its re-read
  ];
  for (const [s, cfg, requested, to] of cases) {
    const p = ready(await prepare(pr, s, { config: cfg, classified: c, requested }));
    expect(p.model).toBe(to);
    expect(p.decision!.ask).toBe(true);
    expect(keepModel(p, s, cfg)).toBeNull(); // so n sends nothing
  }
});

test("a named model holds for its task: a new task drops it, unless it was named just before", async () => {
  const s = scripted([
    "/set model fable", CLEAR, "what else calls parseConfig in engine/router/index.ts?",
    "what calls writeLog in engine/pipeline.ts?", "/set model fable", "what calls loadConfig in engine/ui/session.ts?",
  ]);
  const events: DecisionLogEvent[] = [];
  expect(await runSession(s.io, opts(events, { mode: "auto" }))).toBe(0);
  expect(s.sent().map((t) => model(t.argv))).toEqual(["fable", "fable", expect.not.stringMatching("fable"), "fable"]);
  expect(s.outs.filter((o) => o === "model: picked per turn again (new task)")).toHaveLength(1);
  expect(events.map((e) => e.rules_ms)).toEqual(Array(4).fill(expect.any(Number))); // the re-route keeps it too
});

test("SIGTERM leaves at once with 143, through the exit hooks", async () => {
  const src = `
    import { loadConfig } from ${JSON.stringify(join(root, "engine", "pipeline.ts"))};
    import { runSession } from ${JSON.stringify(join(import.meta.dir, "session.ts"))};
    const io = { line: () => new Promise(() => {}), key: async () => "\\r", out: (t) => console.log(t), edit: async (t) => t };
    process.on("exit", () => console.log("exit hook ran"));
    console.log("ready");
    await runSession(io, { cwd: ${JSON.stringify(tmp())}, config: await loadConfig(), haiku: false, log: () => {} });`;
  const p = Bun.spawn([process.execPath, "-e", src], { stdout: "pipe", stderr: "ignore" });
  const text = new Response(p.stdout).text();
  await Bun.sleep(800);
  p.kill("SIGTERM");
  expect(await p.exited).toBe(143);
  expect(await text).toContain("exit hook ran");
}, 10000);

test("piped input: lines are read in order and an empty line is Enter", async () => {
  const src = `
    import { terminalIO } from ${JSON.stringify(join(import.meta.dir, "terminal.ts"))};
    const io = terminalIO();
    const got = [await io.line(""), await io.key(""), await io.line(""), await io.key(""), await io.line("")];
    console.error(JSON.stringify(got));`;
  const p = Bun.spawn([process.execPath, "-e", src], { stdin: new Blob(["first\n\nsecond\nr\n"]), stdout: "ignore", stderr: "pipe" });
  await p.exited;
  expect(JSON.parse((await new Response(p.stderr).text()).trim())).toEqual(["first", "\r", "second", "r", null]);
});

test("deny rules go with every turn, after the allow-list's rules", async () => {
  const deny = ["Bash(rtk git log *--output*)"];
  const s = scripted([CLEAR]);
  await runSession(s.io, opts([], { mode: "auto", allowed_tools: ["Bash(rtk ls *)"], disallowed_tools: deny }));
  const argv = s.sent()[0]!.argv;
  const at = argv.indexOf("--disallowedTools");
  expect(argv.slice(at + 1, at + 2)).toEqual(deny);
  expect(argv.indexOf("--allowedTools")).toBeGreaterThan(at);
});

test("a send without a brief names no framework, even with a routing line added", async () => {
  const s = { ...newSession(), session_id: "s1", model: "sonnet", effort: "medium", context_tokens: 20000 } satisfies SessionState;
  const p = ready(await prepare(CLEAR, s, { config, classified: classified(CLEAR, { workflow: "question" }, config) }));
  const routed = { ...p, reason: "as typed" as const, added: [{ tag: "side_job", text: "x", why: "y" }] };
  expect(reviewScreen(routed, "sonnet")).toContain("Framework: none");
  expect(autoLine(routed, "sonnet")).not.toContain(String(p.classified!.framework));
});
