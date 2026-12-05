// drivers/headless.test.ts: the driver's contract, against drivers/fake-claude.ts (no model call, no network).
import { expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { TurnOutcome, TurnRequest, TurnResult } from "../engine/types.ts";
import { CLAUDE_FILES, EXIT_GRACE_MS, installClaudeFiles, runTurn, type RunOptions } from "./headless.ts";
import { notAWorktree } from "./smoke.ts";

const fake = [process.execPath, join(import.meta.dir, "fake-claude.ts")];
// What a desktop session passes down, plus the variables that must never reach the run.
const parentEnv = {
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  KEEP_ME: "1",
  ANTHROPIC_API_KEY: "sk-ant-test",
  ANTHROPIC_AUTH_TOKEN: "auth-test",
  ANTHROPIC_PROFILE: "work",
  CLAUDE_CODE_OAUTH_TOKEN: "oauth-test",
  CLAUDE_CODE_ENTRYPOINT: "claude-desktop",
  CLAUDE_CODE_SIMPLE: "1",
  CLAUDE_CODE_CHILD_SESSION: "1",
  CLAUDECODE: "1",
  CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: "0",
  CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "0",
  CLAUDE_CODE_DISABLE_CRON: "0",
  CLAUDE_CODE_DISABLE_WORKFLOWS: "0",
  EVAL_PROMPT_ENHANCER_MODE: "rewrite",
};
const req = (over: Partial<TurnRequest> = {}): TurnRequest => ({
  prompt: "ok fix the failing test in tests/test_voice.py",
  session_id: null,
  model: "sonnet",
  effort: "medium",
  permission_mode: "acceptEdits",
  allowed_tools: ["Bash(npm test *)", "Edit"],
  max_budget_usd: 2,
  ...over,
});
const run = (r: TurnRequest, o: Partial<RunOptions> = {}) => runTurn(r, { cwd: import.meta.dir, claude: fake, env: parentEnv, ...o });
const turnOf = (o: TurnOutcome): TurnResult => {
  if (!o.ok) throw new Error(`expected a finished turn, got ${JSON.stringify(o.error)}`);
  return o.turn;
};
const seenBy = (t: TurnResult) => JSON.parse(t.text) as { argv: string[]; env: Record<string, string>; prompt: string };

test("first turn: no --resume, the confirmed flags, prompt on stdin, cost and usage parsed", async () => {
  const t = turnOf(await run(req()));
  const { argv, prompt } = seenBy(t);
  expect(argv).toEqual([
    "-p", "--model", "sonnet", "--effort", "medium", "--permission-mode", "acceptEdits", "--max-budget-usd", "2",
    "--output-format", "stream-json", "--verbose", "--allowedTools", "Bash(npm test *)", "Edit",
  ]);
  expect(prompt).toBe(req().prompt);
  expect(t.session_id).toBe("0f0e0d0c-0000-4000-8000-000000000001");
  expect(t.total_cost_usd).toBe(0.02);
  expect(t.turn_cost_usd).toBe(0.02);
  expect(t.model_usage["claude-sonnet-fake"]).toMatchObject({ cacheReadInputTokens: 9000, cacheCreationInputTokens: 4000, costUSD: 0.015 });
  expect(Object.keys(t.model_usage)).toContain("claude-sonnet-fake-scout"); // subagents count
  expect(t.permission_denials).toEqual([]);
  expect(t.startup_ms).toBeGreaterThanOrEqual(0);
  expect(t.duration_ms).toBeGreaterThanOrEqual(t.startup_ms);
});

test("child environment: plan sign-in only, plugin sees a headless run, Explore, background tasks, cron and workflows off; never --bare or bypass", async () => {
  const { argv, env } = seenBy(turnOf(await run(req())));
  for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE", "CLAUDE_CODE_ENTRYPOINT",
    "CLAUDE_CODE_SIMPLE", "CLAUDE_CODE_CHILD_SESSION", "CLAUDECODE", "EVAL_PROMPT_ENHANCER_MODE"]) {
    expect(env).not.toHaveProperty(k);
  }
  expect(Object.keys(env).filter((k) => k.startsWith("CLAUDE")).sort())
    .toEqual(["CLAUDE_CODE_DISABLE_BACKGROUND_TASKS", "CLAUDE_CODE_DISABLE_CRON", "CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS",
      "CLAUDE_CODE_DISABLE_WORKFLOWS", "CLAUDE_CODE_OAUTH_TOKEN"]);
  expect(env.CLAUDE_CODE_OAUTH_TOKEN).toBe("oauth-test");
  // All set after the filter, over the parent's "0".
  expect(env.CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS).toBe("1");
  expect(env.CLAUDE_CODE_DISABLE_BACKGROUND_TASKS).toBe("1");
  expect(env.CLAUDE_CODE_DISABLE_CRON).toBe("1");
  expect(env.CLAUDE_CODE_DISABLE_WORKFLOWS).toBe("1");
  expect(env.KEEP_ME).toBe("1");
  expect(argv.join(" ")).not.toMatch(/--bare|bypassPermissions|dangerously/);
});

test("later turn: --resume with the saved session id; turn cost is the new total minus the previous one", async () => {
  const sid = "0f0e0d0c-0000-4000-8000-000000000001";
  const t = turnOf(await run(req({ session_id: sid, model: "opus", effort: "high", allowed_tools: [] }), { previous_total_usd: 0.02 }));
  const { argv } = seenBy(t);
  expect(argv.slice(0, 3)).toEqual(["-p", "--resume", sid]);
  expect(argv).toContain("opus");
  expect(argv).not.toContain("--allowedTools"); // an empty allow-list adds nothing
  expect(t.session_id).toBe(sid);
  expect(t.total_cost_usd).toBe(0.05);
  expect(t.turn_cost_usd).toBeCloseTo(0.03, 10);
});

test("permission denial: the turn finishes and lists the denied call", async () => {
  const t = turnOf(await run(req({ prompt: "deny clean the build folder" })));
  expect(t.permission_denials).toEqual([{ tool_name: "Bash", tool_use_id: "toolu_01", tool_input: { command: "rm -rf build" } }]);
});

test("budget hit: kind budget, with the result for its cost", async () => {
  const o = await run(req({ prompt: "budget" }));
  expect(o.ok).toBe(false);
  if (o.ok) return;
  expect(o.error.kind).toBe("budget");
  if (o.error.kind === "budget") expect(o.error.result.total_cost_usd).toBe(0.02);
});

test("run error: an is_error result is kind run_error", async () => {
  const o = await run(req({ prompt: "fail" }));
  expect(!o.ok && o.error.kind).toBe("run_error");
});

test("process error: exit code and stderr, with or without events; a missing binary too", async () => {
  expect(await run(req({ prompt: "crash" }))).toEqual({ ok: false, error: { kind: "process", exit_code: 2, stderr: "fake claude: boom\n" } });
  expect(await run(req({ prompt: "silent" }))).toEqual({ ok: false, error: { kind: "process", exit_code: 0, stderr: "" } });
  const o = await run(req(), { claude: ["/nonexistent/claude"] });
  expect(!o.ok && o.error.kind === "process" && o.error.exit_code).toBeNull();
});

// The fake with FAKE_PIDS starts a grandchild and writes "<fake pid> <grandchild pid>" to the file.
const pidsIn = async (file: string): Promise<number[]> => {
  for (let i = 0; i < 100 && !existsSync(file); i++) await Bun.sleep(50);
  return readFileSync(file, "utf8").trim().split(" ").map(Number);
};
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** The pids still running after up to 3 s. */
const leftOf = async (pids: number[]) => {
  for (let i = 0; i < 60 && pids.some(alive); i++) await Bun.sleep(50);
  return pids.filter(alive);
};

test("timeout: kind timeout, and the run and its own child process are stopped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t0 = performance.now();
    expect(await run(req({ prompt: "hang" }), { timeout_ms: 500, env: { ...parentEnv, FAKE_PIDS: pids } }))
      .toEqual({ ok: false, error: { kind: "timeout", after_ms: 500 } });
    expect(performance.now() - t0).toBeLessThan(3000);
    const both = await pidsIn(pids);
    expect(both).toHaveLength(2);
    expect(await leftOf(both)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a result that arrived before a timeout is returned, and the hung run is stopped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t = turnOf(await run(req({ prompt: "linger" }), { timeout_ms: 500, env: { ...parentEnv, FAKE_PIDS: pids } }));
    expect(t.session_id).toBe("0f0e0d0c-0000-4000-8000-000000000001");
    expect(t.total_cost_usd).toBe(0.02);
    expect(await leftOf(await pidsIn(pids))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a run that hangs after its result comes back after the exit grace, not at the timeout, and is stopped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t0 = performance.now();
    const t = turnOf(await run(req({ prompt: "linger" }), { timeout_ms: 60_000, env: { ...parentEnv, FAKE_PIDS: pids } }));
    const took = performance.now() - t0;
    expect(took).toBeGreaterThanOrEqual(EXIT_GRACE_MS);
    expect(took).toBeLessThan(EXIT_GRACE_MS + 3000);
    expect(t.total_cost_usd).toBe(0.02);
    expect(await leftOf(await pidsIn(pids))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);

test("after a normal turn, what the run left in its process group is reported and stopped", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    let none: string[] | undefined;
    turnOf(await run(req(), { onLeftovers: (l) => { none = l; } }));
    expect(none).toEqual([]);

    const pids = join(dir, "pids");
    let left: string[] = [];
    turnOf(await run(req(), { env: { ...parentEnv, FAKE_PIDS: pids }, onLeftovers: (l) => { left = l; } }));
    const [, grandchild] = await pidsIn(pids);
    expect(left).toEqual([`${grandchild} /bin/sleep 97`]);
    expect(await leftOf([grandchild!])).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that keeps stderr open after a crash does not hold the failure until the timeout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t0 = performance.now();
    expect(await run(req({ prompt: "crash" }), { timeout_ms: 60_000, env: { ...parentEnv, FAKE_PIDS: pids, FAKE_HOLD: "stderr" } }))
      .toEqual({ ok: false, error: { kind: "process", exit_code: 2, stderr: "fake claude: boom\n" } });
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(await leftOf(await pidsIn(pids))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a child that keeps stdout open after an exit with no result: kind process after the grace, not a timeout", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t0 = performance.now();
    expect(await run(req({ prompt: "quit" }), { timeout_ms: 60_000, env: { ...parentEnv, FAKE_PIDS: pids, FAKE_HOLD: "stdout" } }))
      .toEqual({ ok: false, error: { kind: "process", exit_code: 1, stderr: "" } });
    const took = performance.now() - t0;
    expect(took).toBeGreaterThanOrEqual(EXIT_GRACE_MS);
    expect(took).toBeLessThan(EXIT_GRACE_MS + 3000);
    expect(await leftOf(await pidsIn(pids))).toEqual([]);

    // The reviewer's probe: a timeout shorter than the grace still reports the exit, not a timeout.
    const pids2 = join(dir, "pids2");
    expect(await run(req({ prompt: "quit" }), { timeout_ms: 500, env: { ...parentEnv, FAKE_PIDS: pids2, FAKE_HOLD: "stdout" } }))
      .toEqual({ ok: false, error: { kind: "process", exit_code: 1, stderr: "" } });
    expect(await leftOf(await pidsIn(pids2))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);

test("a result whose process exits while a child still holds stdout is returned at once", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-pids-"));
  try {
    const pids = join(dir, "pids");
    const t0 = performance.now();
    const t = turnOf(await run(req(), { timeout_ms: 60_000, env: { ...parentEnv, FAKE_PIDS: pids, FAKE_HOLD: "stdout" } }));
    expect(performance.now() - t0).toBeLessThan(3000);
    expect(t.total_cost_usd).toBe(0.02);
    expect(await leftOf(await pidsIn(pids))).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("wingman exiting or getting SIGTERM, SIGHUP, SIGINT or SIGQUIT stops the run and its child process", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-parent-"));
  try {
    // A stand-in for wingman mid-turn: the fake hangs for a minute; "exit" quits as soon as the run starts.
    const parent = join(dir, "parent.ts");
    writeFileSync(parent, `import { runTurn } from ${JSON.stringify(join(import.meta.dir, "headless.ts"))};
await runTurn({ prompt: "hang", session_id: null, model: "sonnet", effort: "low", permission_mode: "default", allowed_tools: [], max_budget_usd: 1 },
  { cwd: ${JSON.stringify(dir)}, claude: ${JSON.stringify(fake)}, env: { PATH: process.env.PATH, FAKE_PIDS: process.argv[3] }, timeout_ms: 60_000,
    onEvent: () => { if (process.argv[2] === "exit") process.exit(7); } });
`);
    for (const [how, code] of [["SIGTERM", 143], ["SIGHUP", 129], ["SIGINT", 130], ["SIGQUIT", 131], ["exit", 7]] as const) {
      const pids = join(dir, `pids-${how}`);
      const w = Bun.spawn([process.execPath, parent, how, pids], { stdout: "ignore", stderr: "ignore" });
      const both = await pidsIn(pids);
      if (how !== "exit") {
        await Bun.sleep(200); // the run is up and the guard is in place
        w.kill(how); // wingman only, not its group: what a supervisor or a closed terminal does
      }
      expect([how, await w.exited]).toEqual([how, code]);
      expect([how, await leftOf(both)]).toEqual([how, []]);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20_000);

test("start-up time: process start to first event, well before the end of the turn", async () => {
  const t = turnOf(await run(req({ prompt: "slow" }))); // 300 ms before the first event, 300 ms more before the result
  expect(t.startup_ms).toBeGreaterThanOrEqual(300);
  expect(t.startup_ms).toBeLessThan(t.duration_ms - 200);
});

test("a request that could bypass permissions or inject a flag starts no process", async () => {
  const bad: Partial<TurnRequest>[] = [
    { permission_mode: "bypassPermissions" as never },
    { session_id: "--dangerously-skip-permissions" },
    { allowed_tools: ["--dangerously-skip-permissions"] },
    { model: "--bare" as never },
    { max_budget_usd: 0 },
  ];
  for (const b of bad) {
    const o = await run(req(b), { claude: ["/nonexistent/claude"] }); // would say ENOENT if it tried to start
    expect(!o.ok && o.error.kind === "process" && o.error.stderr).toStartWith("wingman refused the turn: bad ");
  }
});

test("a malformed request (say, from config) returns a failure instead of throwing", async () => {
  const bad: unknown[] = [
    { ...req(), allowed_tools: "Edit" },
    { ...req(), allowed_tools: undefined },
    { ...req(), allowed_tools: [1] },
    { ...req(), prompt: undefined },
    { ...req(), session_id: undefined },
    null,
  ];
  for (const b of bad) {
    const o = await run(b as TurnRequest, { claude: ["/nonexistent/claude"] });
    expect(!o.ok && o.error.kind === "process" && o.error.stderr).toStartWith("wingman refused the turn: bad ");
  }
});

test("deny rules: --disallowedTools before the allow-list, one element per rule; an empty or missing list adds no flag", async () => {
  const after = async (over: Partial<TurnRequest>) => {
    const { argv } = seenBy(turnOf(await run(req(over))));
    return argv.slice(argv.indexOf("--verbose") + 1); // the permission lists come last
  };
  const diff = "Bash(rtk git diff * --output*)", log = "Bash(rtk git log * --output*)";
  expect(await after({ disallowed_tools: [diff, log], allowed_tools: [] })).toEqual(["--disallowedTools", diff, log]);
  expect(await after({ disallowed_tools: [diff, log] }))
    .toEqual(["--disallowedTools", diff, log, "--allowedTools", "Bash(npm test *)", "Edit"]);
  expect(await after({ disallowed_tools: [] })).toEqual(["--allowedTools", "Bash(npm test *)", "Edit"]);
  expect(await after({})).toEqual(["--allowedTools", "Bash(npm test *)", "Edit"]);
});

test("a deny list that is not an array of plain rules is refused, and starts no process", async () => {
  for (const disallowed_tools of ["Bash(rm *)", [1], [""], ["  "], ["--dangerously-skip-permissions"], null]) {
    const o = await run({ ...req(), disallowed_tools } as unknown as TurnRequest, { claude: ["/nonexistent/claude"] });
    expect(!o.ok && o.error.kind === "process" && o.error.stderr).toStartWith("wingman refused the turn: bad deny list ");
  }
});

// ---- step 7: Wingman's agents and skills in the target project ----

const claudeDir = join(import.meta.dir, "..", "claude");
const target = () => mkdtempSync(join(tmpdir(), "wingman-target-"));

test("the embedded files are exactly claude/agents/*.md and claude/skills/*/, byte for byte", () => {
  const scan = (g: string) => [...new Bun.Glob(g).scanSync({ cwd: claudeDir, dot: true })];
  const onDisk = [...scan("agents/*.md"), ...scan("skills/*/**")].sort();
  expect(Object.keys(CLAUDE_FILES).sort()).toEqual(onDisk);
  for (const rel of onDisk) expect(CLAUDE_FILES[rel]).toBe(readFileSync(join(claudeDir, rel), "utf8"));
});

test("install adds the files beside what is there, and a second install changes nothing", () => {
  const dir = target();
  try {
    mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
    mkdirSync(join(dir, ".claude", "skills", "other"), { recursive: true });
    writeFileSync(join(dir, ".claude", "settings.json"), '{"hooks":{}}');
    writeFileSync(join(dir, ".claude", "agents", "jarvis.md"), "theirs");
    writeFileSync(join(dir, ".claude", "skills", "other", "SKILL.md"), "theirs too");
    const all = Object.keys(CLAUDE_FILES);
    expect(installClaudeFiles(dir)).toEqual({ ok: true, added: all, present: [] });
    for (const rel of all) expect(readFileSync(join(dir, ".claude", rel), "utf8")).toBe(CLAUDE_FILES[rel]!);
    expect(readFileSync(join(dir, ".claude", "settings.json"), "utf8")).toBe('{"hooks":{}}');
    expect(readFileSync(join(dir, ".claude", "agents", "jarvis.md"), "utf8")).toBe("theirs");
    expect(readFileSync(join(dir, ".claude", "skills", "other", "SKILL.md"), "utf8")).toBe("theirs too");
    expect(installClaudeFiles(dir)).toEqual({ ok: true, added: [], present: all });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("install stops on a same-name file that differs, and writes nothing", () => {
  const dir = target();
  try {
    mkdirSync(join(dir, ".claude", "agents"), { recursive: true });
    writeFileSync(join(dir, ".claude", "agents", "scout.md"), "their own scout");
    expect(installClaudeFiles(dir)).toEqual({ ok: false, conflicts: ["agents/scout.md"] });
    expect(readFileSync(join(dir, ".claude", "agents", "scout.md"), "utf8")).toBe("their own scout");
    expect(existsSync(join(dir, ".claude", "agents", "builder.md"))).toBe(false);
    expect(existsSync(join(dir, ".claude", "skills"))).toBe(false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("install never follows a symlinked folder out of .claude/: a conflict, and nothing written anywhere", () => {
  const dir = target();
  try {
    const elsewhere = join(dir, "elsewhere"); // stands for ~/.claude/agents
    mkdirSync(elsewhere);
    const project = join(dir, "project");
    mkdirSync(join(project, ".claude"), { recursive: true });
    symlinkSync(elsewhere, join(project, ".claude", "agents"));
    expect(installClaudeFiles(project)).toEqual({ ok: false, conflicts: ["agents/builder.md", "agents/helper.md", "agents/reviewer.md", "agents/scout.md"] });
    expect(readdirSync(elsewhere)).toEqual([]);
    expect(existsSync(join(project, ".claude", "skills"))).toBe(false);

    const linked = join(dir, "linked"); // .claude itself a symlink
    mkdirSync(linked);
    symlinkSync(elsewhere, join(linked, ".claude"));
    expect(installClaudeFiles(linked)).toEqual({ ok: false, conflicts: Object.keys(CLAUDE_FILES) });
    expect(readdirSync(elsewhere)).toEqual([]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("smoke guard: only a linked worktree of the main repo, under the worktrees folder, passes", () => {
  const dir = realpathSync(target());
  try {
    const git = (...a: string[]) => {
      const r = Bun.spawnSync(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "init.defaultBranch=main", "-c", "core.hooksPath=/dev/null", ...a]);
      if (r.exitCode !== 0) throw new Error(r.stderr.toString());
    };
    const main = join(dir, "main"), other = join(dir, "other"), wts = join(dir, "wts");
    for (const repo of [main, other]) {
      git("init", "-q", repo);
      git("-C", repo, "commit", "-q", "--allow-empty", "-m", "x");
    }
    mkdirSync(wts);
    git("-C", main, "worktree", "add", "-q", join(wts, "real"));
    git("-C", other, "worktree", "add", "-q", join(wts, "foreign"));
    symlinkSync(main, join(wts, "link")); // the reviewer's case: a "worktree" that is the main checkout
    expect(notAWorktree(join(wts, "real"), main, wts)).toBeNull();
    expect(notAWorktree(join(wts, "link"), main, wts)).toContain("is not under");
    expect(notAWorktree(main, main, dir)).toContain("main checkout"); // even when the main checkout sits under the root
    expect(notAWorktree(join(wts, "foreign"), main, wts)).toContain("another repo");
    expect(notAWorktree("/tmp/not-a-worktree", main, wts)).toContain("does not exist");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a compiled binary carries the files and installs them from any folder", () => {
  const dir = target();
  try {
    const entry = join(dir, "entry.ts");
    writeFileSync(entry, `import { installClaudeFiles } from ${JSON.stringify(join(import.meta.dir, "headless.ts"))};\n` +
      `console.log(JSON.stringify(installClaudeFiles(process.cwd())));\n`);
    const bin = join(dir, "bin");
    const b = Bun.spawnSync([process.execPath, "build", "--compile", entry, "--outfile", bin]);
    expect(b.exitCode).toBe(0);
    const work = join(dir, "work");
    mkdirSync(work);
    const r = Bun.spawnSync([bin], { cwd: work });
    expect(JSON.parse(r.stdout.toString())).toEqual({ ok: true, added: Object.keys(CLAUDE_FILES), present: [] });
    expect(readFileSync(join(work, ".claude", "agents", "scout.md"), "utf8")).toBe(CLAUDE_FILES["agents/scout.md"]!);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 30_000);
