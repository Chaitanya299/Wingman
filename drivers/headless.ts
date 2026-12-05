// drivers/headless.ts: Stage B driver. One `claude -p` run per turn, resuming the session (plan/05, plan/09).
// Flags are only those confirmed in docs/sprint4/verified-flags.md rows 1 to 3 (Claude Code 2.1.332): -p, --resume,
// --model, --effort, --permission-mode, --allowedTools, --max-budget-usd, --output-format stream-json with --verbose.
// Never --bare (it loses the plan sign-in, CLAUDE.md, skills, subagents and hooks); never bypassPermissions.
// Each run is its own process group, and wingman stops it when wingman gets SIGINT, SIGTERM, SIGHUP or SIGQUIT (see
// "Stopping runs"). So `nohup` does not protect wingman: the SIGHUP handler replaces an inherited "ignore" (Bun can't
// read it), and wingman exits when its terminal closes. To keep a long run going, start wingman under `setsid` or in a
// terminal multiplexer (tmux, screen).
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { constants } from "node:os";
import { dirname, join } from "node:path";
import type { ClaudeJsonResult, Effort, PermissionMode, Tier, TurnFailure, TurnOutcome, TurnRequest } from "../engine/types.ts";
import builder from "../claude/agents/builder.md" with { type: "text" };
import helper from "../claude/agents/helper.md" with { type: "text" };
import reviewer from "../claude/agents/reviewer.md" with { type: "text" };
import scout from "../claude/agents/scout.md" with { type: "text" };
import interview from "../claude/skills/interview/SKILL.md" with { type: "text" };

/**
 * Ported from tools/judge/judge.py child_env(), widened by verified-flags row 11 and plan/09: no ANTHROPIC_API_KEY
 * (-p always uses it when present), ANTHROPIC_AUTH_TOKEN or ANTHROPIC_PROFILE (both outrank the plan sign-in), no
 * CLAUDE* variable except CLAUDE_CODE_OAUTH_TOKEN (so the prompt-enhancer plugin's isHeadless() sees a headless run,
 * and an inherited CLAUDE_CODE_SIMPLE=1 can't make it bare), and no EVAL_* (EVAL_PROMPT_ENHANCER_MODE forces the
 * plugin on; fair.py drops them all). Variables Wingman needs on the child are set after this, never before.
 */
export function childEnv(env: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (v === undefined) continue;
    if (k === "ANTHROPIC_API_KEY" || k === "ANTHROPIC_AUTH_TOKEN" || k === "ANTHROPIC_PROFILE") continue;
    if (k.startsWith("CLAUDE") && k !== "CLAUDE_CODE_OAUTH_TOKEN") continue;
    if (k.startsWith("EVAL_")) continue;
    out[k] = v;
  }
  return out;
}

// Run-time copies of the shared unions: the request can come from config, and every value lands in argv.
const TIERS: readonly string[] = ["haiku", "sonnet", "opus", "fable"] satisfies Tier[];
const EFFORTS: readonly string[] = ["low", "medium", "high", "xhigh", "max"] satisfies Effort[];
const MODES: readonly string[] = ["default", "acceptEdits", "plan", "auto", "dontAsk"] satisfies PermissionMode[]; // no bypassPermissions

/**
 * What makes a request unsafe or impossible to put on the command line, or null. Checks types too: a request read
 * from config may not match TurnRequest. A value starting with "-" would parse as a flag.
 */
function refusal(r: TurnRequest): string | null {
  if (typeof r?.prompt !== "string") return "prompt";
  if (!TIERS.includes(r.model)) return `model ${JSON.stringify(r.model)}`;
  if (!EFFORTS.includes(r.effort)) return `effort ${JSON.stringify(r.effort)}`;
  if (!MODES.includes(r.permission_mode)) return `permission mode ${JSON.stringify(r.permission_mode)}`;
  if (r.session_id !== null && (typeof r.session_id !== "string" || !/^[A-Za-z0-9][\w-]*$/.test(r.session_id))) {
    return `session id ${JSON.stringify(r.session_id)}`;
  }
  if (badRules(r.allowed_tools)) return `allow-list ${JSON.stringify(r.allowed_tools)}`;
  if (r.disallowed_tools !== undefined && badRules(r.disallowed_tools)) return `deny list ${JSON.stringify(r.disallowed_tools)}`;
  if (!(Number.isFinite(r.max_budget_usd) && r.max_budget_usd > 0)) return `budget ${r.max_budget_usd}`;
  return null;
}

/** A permission-rule list that is not an array of non-empty strings, or has one that would parse as a flag. */
const badRules = (rules: unknown) =>
  !Array.isArray(rules) || rules.some((t) => typeof t !== "string" || !t.trim() || t.startsWith("-"));

/** The run's arguments. The prompt is not among them: it goes on stdin, as judge.py sends it, so `ps` never shows it. */
export function claudeArgs(r: TurnRequest): string[] {
  return [
    "-p",
    ...(r.session_id ? ["--resume", r.session_id] : []),
    "--model", r.model,
    "--effort", r.effort,
    "--permission-mode", r.permission_mode,
    "--max-budget-usd", String(r.max_budget_usd),
    "--output-format", "stream-json", "--verbose", // first event gives start-up time; the last is the json result
    // Both take every argument after them, up to the next flag: keep them apart, the allow-list last.
    ...(r.disallowed_tools?.length ? ["--disallowedTools", ...r.disallowed_tools] : []),
    ...(r.allowed_tools.length ? ["--allowedTools", ...r.allowed_tools] : []),
  ];
}

export const DEFAULT_TIMEOUT_MS = 30 * 60_000;

export interface RunOptions {
  /** The target project. The run starts there, so its CLAUDE.md, .claude/ agents, skills and hooks load. */
  cwd: string;
  /**
   * The session's total_cost_usd so far: `turn.total_cost_usd` after a finished turn, or `error.result.total_cost_usd`
   * after a `budget` or `run_error` failure; 0 or absent on a first turn. After a `timeout` or `process` failure there
   * is no total, so the next turn's cost also counts whatever the failed run spent. The caller keeps this: the driver
   * holds no state, so a restarted wingman resuming a session is still right.
   */
  previous_total_usd?: number;
  timeout_ms?: number;
  /** The command that starts Claude Code; the tests pass the fake. Default `claude`. */
  claude?: string[];
  /** Filtered through childEnv(); default this process's environment. */
  env?: Record<string, string | undefined>;
  /** Every stream event as it arrives. The `system`/`init` event lists the agents, tools and apiKeySource. */
  onEvent?: (event: Record<string, unknown>) => void;
  /**
   * Called once per turn, after the run ends and before the driver stops its process group, with what is still alive
   * in that group ("pid command" lines; empty when nothing is). For diagnostics: it costs one `ps` call.
   */
  onLeftovers?: (processes: string[]) => void;
}

/** After the result event, how long a run may take to exit (Stop and SessionEnd hooks, saving the session). */
export const EXIT_GRACE_MS = 10_000;

// ---- Stopping runs ----
// Each run is its own process group (spawn's `detached`: setsid), so stopping it reaches Claude's own children too:
// tools, hooks, MCP servers. After every turn, a normal one included, whatever is left in the group is stopped:
// wingman owns each run, and nothing from a finished turn outlives it. The cost: a terminal's Ctrl-C and Ctrl-\ now
// reach wingman only, so wingman passes them on.

/** Process groups of runs that may still have processes in them. */
const running = new Set<number>();
/** False when the group has no process left. */
const signalGroup = (pid: number, signal: NodeJS.Signals) => {
  try { process.kill(-pid, signal); return true; } catch { return false; }
};
/** Stops what is left in a run's group: TERM now (Claude Code can save the session), KILL 5 s later if anything is. */
function stopGroup(pid: number) {
  if (!signalGroup(pid, "SIGTERM")) {
    running.delete(pid);
    return;
  }
  setTimeout(() => { signalGroup(pid, "SIGKILL"); running.delete(pid); }, 5_000).unref();
}

/** "pid command" for each live (not zombie) process in the group. */
function groupMembers(pgid: number): string[] {
  const ps = Bun.spawnSync(["ps", "-A", "-o", "pgid=,stat=,pid=,command="]);
  return ps.stdout.toString().split("\n").flatMap((line) => {
    const m = line.trim().match(/^(\d+)\s+(\S+)\s+(\d+)\s+(.*)$/);
    return m && Number(m[1]) === pgid && !m[2]!.startsWith("Z") ? [`${m[3]} ${m[4]}`] : [];
  });
}

let guarding = false;

/**
 * If wingman exits or gets SIGINT, SIGTERM, SIGHUP or SIGQUIT while a run is going, the run is stopped too, not left
 * running unowned. When this is the signal's only listener, wingman then exits as the signal would have made it. When
 * the loop has its own listener (Ctrl-C to cancel a turn, say), the run is still stopped and the loop decides the rest.
 * ponytail: SIGTERM only on the way out; a child that ignores it outlives wingman. SIGKILL needs a wait we can't have there.
 */
function guardParentExit() {
  if (guarding) return;
  guarding = true;
  process.on("exit", () => running.forEach((pid) => signalGroup(pid, "SIGTERM")));
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP", "SIGQUIT"] as const) {
    process.on(signal, () => {
      running.forEach((pid) => signalGroup(pid, "SIGTERM"));
      if (process.listenerCount(signal) === 1) process.exit(128 + constants.signals[signal]);
    });
  }
}

/**
 * Runs one turn. Never throws: every failure comes back as `{ ok: false, error }`. A permission denial is not a
 * failure: the turn finishes and `turn.permission_denials` lists what was denied, so wingman can offer a rerun.
 * A result that arrived before a timeout still counts as a finished turn, so its session id and cost are kept.
 * Once the result is in, the run gets EXIT_GRACE_MS to exit; then its group is stopped and the turn returned.
 * `turn.model_usage` is the session's so far on a resume, like total_cost_usd (smoke test, 5 December 2026): turn 2
 * repeats turn 1's entries, so one turn's usage is the difference per model.
 * The driver logs nothing, prompt text included; the decision log is the engine's.
 */
export async function runTurn(req: TurnRequest, opts: RunOptions): Promise<TurnOutcome> {
  const fail = (error: TurnFailure): TurnOutcome => ({ ok: false, error });
  const timeout_ms = opts.timeout_ms ?? DEFAULT_TIMEOUT_MS;
  const seen: { result?: ClaudeJsonResult; startup?: number } = {};
  let proc: ReturnType<typeof spawn> | undefined;
  const timers: Timer[] = [];
  /** Resolves to `value` after `ms`; cleared when the turn ends, so no timer outlives it. */
  const after = <T>(ms: number, value: T) => new Promise<T>((r) => { timers.push(setTimeout(() => r(value), ms)); });
  let ended = false;
  /** Once per turn: report what the run left behind, then stop its group. */
  const end = () => {
    if (ended || !proc) return;
    ended = true;
    try { opts.onLeftovers?.(groupMembers(proc.pid)); } catch { /* a diagnostic must not break the turn */ }
    stopGroup(proc.pid);
  };
  const t0 = performance.now();
  try {
    const bad = refusal(req);
    // ponytail: TurnFailure has no "refused" kind, so a refusal is a process that never started (exit_code null).
    if (bad) return fail({ kind: "process", exit_code: null, stderr: `wingman refused the turn: bad ${bad}` });

    guardParentExit();
    proc = spawn(req, opts);
    running.add(proc.pid);
    const p = proc;
    const stderr = new Response(p.stderr).text().catch(() => ""); // drained from the start, so a chatty run never blocks
    const read = (async () => {
      const dec = new TextDecoder();
      let buf = "";
      /** True for the result event. */
      const take = (line: string): boolean => {
        let e: unknown;
        try { e = JSON.parse(line); } catch { return false; } // not an event
        if (!e || typeof e !== "object") return false;
        opts.onEvent?.(e as Record<string, unknown>);
        if ((e as { type?: unknown }).type !== "result") return false;
        seen.result = e as ClaudeJsonResult;
        return true;
      };
      for await (const chunk of p.stdout) {
        seen.startup ??= performance.now() - t0;
        buf += dec.decode(chunk, { stream: true });
        const lines = buf.split("\n");
        buf = lines.pop() ?? "";
        // With background tasks, cron and workflows off (see spawn()) and Monitor denied by wingman, the result is the
        // last event, except that an MCP task (an MCP server's long-running task) can still run in the background and
        // start another turn. Anything after the first result is cut off. Stop reading there, even if a child of the run
        // keeps stdout open.
        for (const line of lines) if (take(line)) return;
      }
      take(buf);
    })();
    const timedOut = after(timeout_ms, "timeout" as const);
    // Until the result event, stdout's end, or the timeout. Once the process has exited, the reader gets
    // EXIT_GRACE_MS more for what is still in the pipe; after that stdout counts as ended, even if a child of the run
    // still holds it open. (`ended`: no new timer once the turn is over.)
    const exitedThenGrace = p.exited.then(() => (ended ? undefined : Promise.race([read, after(EXIT_GRACE_MS, "grace")])));
    const first = await Promise.race([read, exitedThenGrace, timedOut]);

    const r = seen.result;
    if (!r) {
      // A run that exited on its own is a process failure, even if the timeout came first while stdout was held open.
      const gone = p.exitCode !== null || p.signalCode !== null;
      const exit_code = gone ? await p.exited : first === "timeout" ? "timeout" : await Promise.race([p.exited, timedOut]);
      if (exit_code === "timeout") return fail({ kind: "timeout", after_ms: timeout_ms });
      end(); // before reading stderr: a child the run left behind may still hold it open
      const text = await Promise.race([stderr, after(EXIT_GRACE_MS, "")]);
      return fail({ kind: "process", exit_code, stderr: text.slice(-2000) });
    }
    // The turn is done; the run may still be in its Stop or SessionEnd hooks. The finally stops it after the grace.
    await Promise.race([p.exited, timedOut, after(EXIT_GRACE_MS, "grace")]);
    if (r.subtype === "error_max_budget_usd") return fail({ kind: "budget", result: r });
    if (r.is_error || r.subtype !== "success") return fail({ kind: "run_error", result: r });
    const total = r.total_cost_usd ?? 0;
    const duration_ms = Math.round(performance.now() - t0); // wall time, start-up included: what the developer waited
    return {
      ok: true,
      turn: {
        text: r.result ?? "",
        session_id: r.session_id,
        turn_cost_usd: total - (opts.previous_total_usd ?? 0), // total_cost_usd is the whole session's on a resume
        total_cost_usd: total,
        model_usage: r.modelUsage ?? {}, // the session's so far on a resume, like total_cost_usd
        permission_denials: r.permission_denials ?? [],
        startup_ms: Math.round(seen.startup ?? duration_ms),
        duration_ms,
      },
    };
  } catch (e) {
    // A malformed request, a failed spawn (no `claude` on PATH, bad cwd) or a broken stream.
    return fail({ kind: "process", exit_code: proc?.exitCode ?? null, stderr: String(e).slice(-2000) });
  } finally {
    timers.forEach(clearTimeout);
    end(); // every turn: a run still going (timeout, hang after the result, a throw) and anything left behind
  }
}

function spawn(req: TurnRequest, opts: RunOptions) {
  return Bun.spawn([...(opts.claude ?? ["claude"]), ...claudeArgs(req)], {
    cwd: opts.cwd,
    // All set after childEnv(), which drops CLAUDE* variables, and over any value the parent had. Nothing in a turn
    // may outlive it (the group is stopped EXIT_GRACE_MS after the first result), so background work can only lose answers.
    env: {
      ...childEnv(opts.env ?? process.env),
      // Codebase questions go to Wingman's Sonnet scout, not Explore on the main model (verified-flags row 12, v2.1.198+).
      CLAUDE_CODE_DISABLE_EXPLORE_PLAN_AGENTS: "1",
      // Claude waits for a subagent before ending the turn. Otherwise a background helper's answer comes in a second
      // turn after the first result event, which the driver never reads (live check, 5 December 2026).
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
      // No /loop or CronCreate: a pending wakeup would start another turn after the result.
      CLAUDE_CODE_DISABLE_CRON: "1",
      // No workflows: they run in the background too, and could start another turn after the result.
      CLAUDE_CODE_DISABLE_WORKFLOWS: "1",
    },
    detached: true, // its own process group: see "Stopping runs"
    stdin: new Blob([req.prompt]),
    stdout: "pipe",
    stderr: "pipe",
  });
}

// ---- Wingman's files in the target project (step 7) ----

/**
 * Wingman's agents and skills, keyed by path under the target's .claude/. Text imports are inlined at build time,
 * so dist/wingman carries them and works from any folder. headless.test.ts fails if this list and claude/ disagree.
 */
export const CLAUDE_FILES: Readonly<Record<string, string>> = {
  "agents/builder.md": builder,
  "agents/helper.md": helper,
  "agents/reviewer.md": reviewer,
  "agents/scout.md": scout,
  "skills/interview/SKILL.md": interview,
};

export type InstallResult = { ok: true; added: string[]; present: string[] } | { ok: false; conflicts: string[] };

/**
 * True if `rel` is a plain file under `base`, false if it or a folder on the way is missing. Throws if a symlink or
 * a non-folder is on the way: following a symlink could lead a write out of .claude/ (say, into ~/.claude/agents).
 */
function plainFileAt(base: string, rel: string): boolean {
  const steps = rel.split("/");
  let path = base;
  for (let i = -1; i < steps.length; i++) { // -1 is .claude itself
    if (i >= 0) path = join(path, steps[i]!);
    let st;
    try { st = lstatSync(path); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
      throw e;
    }
    // lstat does not follow links, so a symlink is neither a folder nor a file here.
    if (i === steps.length - 1 ? !st.isFile() : !st.isDirectory()) throw new Error(`not plain: ${path}`);
  }
  return true;
}

/**
 * Adds CLAUDE_FILES to `<target>/.claude/`, beside what is there; call it once before a target's first turn. A file
 * already there with the same content is left alone. Any other file of the same name, or a symlink anywhere on the
 * path from `.claude` down, stops the install before anything is written and comes back in `conflicts`.
 * Throws if `target` does not exist, or on a disk error while writing.
 * ponytail: checks, then writes; a folder swapped for a symlink in between is not caught (needs a hostile local user).
 */
export function installClaudeFiles(target: string): InstallResult {
  const base = join(realpathSync(target), ".claude");
  const added: string[] = [], present: string[] = [], conflicts: string[] = [];
  for (const [rel, text] of Object.entries(CLAUDE_FILES)) {
    try {
      if (!plainFileAt(base, rel)) added.push(rel);
      else (readFileSync(join(base, rel), "utf8") === text ? present : conflicts).push(rel);
    } catch {
      conflicts.push(rel); // a symlink, a folder where a file goes, or unreadable
    }
  }
  if (conflicts.length) return { ok: false, conflicts };
  for (const rel of added) {
    const path = join(base, rel);
    mkdirSync(dirname(path), { recursive: true }); // every folder already there was checked: no symlinks
    writeFileSync(path, CLAUDE_FILES[rel]!, { flag: "wx" }); // wx: never overwrite, even one that appeared since the check
  }
  return { ok: true, added, present };
}
