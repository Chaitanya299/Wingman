// engine/pipeline.ts: one prompt through the gate, the classifier (one Haiku call when the rules are unsure), the
// rewriter and the router, then the driver; keeps the session's running totals and builds the decision log event
// (plan/05 "One turn, end to end", plan/09 "Data contracts"). The interface (P1-6) owns the screen and the keys: it
// calls prepare(), shows the result or the questions, then send() and writeLog().
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { hasSecret } from "../prompt-enhancer/hooks/rewrite.js";
import { childEnv, installClaudeFiles, runTurn, type RunOptions } from "../drivers/headless.ts";
import { classify, RULES } from "./classifier/index.ts";
import { decide, type PassReason, type SessionContext } from "./gate.ts";
import { rewrite, type Added, type Question } from "./rewriter.ts";
import { EFFORT_LEVELS, fitEffort, parseConfig, route, type Decision, type RouterConfig } from "./router/index.ts";
import type {
  ClassifierResult,
  DecisionLogEvent,
  Effort,
  ModelUsage,
  PermissionMode,
  TaskType,
  Tier,
  TurnOutcome,
} from "./types.ts";

// ---- Config (config/enhancer.toml, read at run time from Wingman's own folder, never the target's) ----

// A compiled binary (dist/wingman) runs from Bun's virtual folder, so its config is found next to the binary.
const ROOT = import.meta.dir.startsWith("/$bunfs") ? join(dirname(process.execPath), "..") : join(import.meta.dir, "..");
export const CONFIG_PATH = join(ROOT, "config", "enhancer.toml");

/** The [routing] table, validated. Throws on a bad value, so Wingman never routes on a guess. */
export async function loadConfig(path = CONFIG_PATH): Promise<RouterConfig> {
  return parseConfig((Bun.TOML.parse(await Bun.file(path).text()) as { routing?: unknown }).routing);
}

// ---- The Haiku fallback (plan/09 "The enhancer's own model calls"; ported from tools/judge/judge.py claude()) ----

/** judge.py's ISOLATION flags, all six confirmed by verified-flags row 9: no project settings, tools, skills or MCP. */
const ISOLATION = ["--safe-mode", "--tools", "", "--disable-slash-commands", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json"];
/** A hard limit, then the rules' answer. The developer's choice (2026-12-05): 4 s, not plan/05's 2 s, because 5 live
 *  calls took 2.4 to 3.3 s each (process start-up included), so 2 s would cut off every call. */
export const HAIKU_TIMEOUT_MS = 4000;

const HAIKU_SYSTEM = `You label a developer's message to a coding agent with its task type. Types:
quick_edit: rename, typo, one-line change in a named file
bug_fix: fix a bug whose cause is known
debug: find the cause of a bug that is not known
performance: slow, memory, timeouts
security: vulnerabilities, auth, secrets, permissions
feature: add or implement new behaviour
ui_change: buttons, pages, layout, CSS, components
api_integration: endpoints, webhooks, SDKs, outside services
refactor: restructure without changing behaviour
migration: migrate or upgrade a framework, language or version
tests: add, fix or cover tests
codebase_question: how does, where is, what calls (this repo)
concept_question: explain a general concept
design_decision: should we, best way, architecture, X vs Y
planning: plan, break down, roadmap
code_review: review a change, diff or PR
writing: README, docs, PR description, release notes
data_script: SQL, queries, scripts, CSV, parsing
devops_config: CI, Docker, deploy, env, YAML config
housekeeping: commit message, changelog, formatting, summarise logs
If the message holds two jobs of different types, second_type is the other one; otherwise null.
Reply with one JSON object and nothing else: {"task_type": "<type>", "second_type": "<type>" | null}`;

export interface HaikuOptions {
  /** The command that starts Claude Code; the tests pass a fake. Default `claude`. */
  claude?: string[];
  timeout_ms?: number;
  /** Filtered through childEnv(); default this process's environment. */
  env?: Record<string, string | undefined>;
}

type Pick = { task_type: TaskType; second_type: TaskType | null };
const isType = (x: unknown): x is TaskType => typeof x === "string" && Object.hasOwn(RULES.types, x) && !x.startsWith("_");

/** The task type in a model's reply, or null when the reply holds no valid one. */
export function parsePick(reply: string): Pick | null {
  try {
    const o = JSON.parse(/\{[\s\S]*\}/.exec(reply)?.[0] ?? "") as Record<string, unknown>;
    if (!isType(o.task_type)) return null;
    return { task_type: o.task_type, second_type: isType(o.second_type) && o.second_type !== o.task_type ? o.second_type : null };
  } catch {
    return null;
  }
}

/** plan/08: every run carries a budget limit (checklist 8.10). One short Haiku call costs well under a cent. */
const HAIKU_BUDGET_USD = "0.05";

/** One Haiku call through Claude Code on the plan. null on any failure or after the timeout: the prompt then goes as typed
 *  (ADR-0010). */
export async function askHaiku(prompt: string, o: HaikuOptions = {}): Promise<Pick | null> {
  const cmd = [...(o.claude ?? ["claude"]), "-p", "--model", "haiku", "--effort", "low", "--max-budget-usd", HAIKU_BUDGET_USD,
    "--system-prompt", HAIKU_SYSTEM, ...ISOLATION];
  let p: ReturnType<typeof Bun.spawn>;
  try {
    // The prompt goes on stdin, as in judge.py, so `ps` never shows it. Its own process group, as in the driver, so
    // the timeout stops anything the call started too.
    p = Bun.spawn(cmd, { stdin: new Blob([prompt]), stdout: "pipe", stderr: "ignore", env: childEnv(o.env ?? process.env), detached: true });
  } catch {
    return null;
  }
  const stop = () => {
    try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill("SIGKILL"); }
  };
  // Its own group no longer gets the terminal's Ctrl-C, so a wingman that exits mid-call stops it here. ponytail: a
  // bare Ctrl-C with no SIGINT handler skips 'exit'; the interface's own handler (P1-6) exits through it.
  process.once("exit", stop);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((done) => {
    timer = setTimeout(() => {
      stop();
      done(null);
    }, o.timeout_ms ?? HAIKU_TIMEOUT_MS);
  });
  const work = (async () => {
    const out = await new Response(p.stdout as ReadableStream).text();
    const d = JSON.parse(out) as { is_error?: boolean; result?: unknown };
    return d.is_error ? null : parsePick(String(d.result ?? ""));
  })().catch(() => null);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
    process.off("exit", stop);
  }
}

// ---- Session state: what the pipeline carries between turns. The caller keeps it; the pipeline holds none. ----

export interface SessionState {
  /** null before the first turn, and after a turn that failed before Claude Code gave a session id. */
  session_id: string | null;
  /** The main session's model and effort now; null before the first turn. */
  model: Tier | null;
  effort: Effort | null;
  /** The session's total_cost_usd so far (the driver's previous_total_usd). */
  total_cost_usd: number;
  /** modelUsage after the last turn. Session-wide on --resume, so a turn's own figures are the difference. */
  model_usage: Record<string, ModelUsage>;
  /** What a model switch would re-read: the last turn's input, cache read and cache write on the session's model. */
  context_tokens: number;
  last_reply: string | null;
  /** The last classified prompt's mentions, for topic_shift. */
  previous: { files: string[]; symbols: string[] } | null;
  /** Wingman's agents and skill are in the target's .claude/. */
  installed: boolean;
}

export const newSession = (): SessionState => ({
  session_id: null,
  model: null,
  effort: null,
  total_cost_usd: 0,
  model_usage: {},
  context_tokens: 0,
  last_reply: null,
  previous: null,
  installed: false,
});

// ---- prepare(): gate, classify, rewrite, route ----

export interface PrepareOptions {
  config: RouterConfig;
  /** Answers to an Ask's questions, keyed by Question.slot. Pass the Ask's `classified` with them. */
  answers?: Record<string, string>;
  /** The Ask's classification, so answering does not classify (or call Haiku) again. */
  classified?: ClassifierResult;
  /** A model the developer named for this task. */
  requested?: Tier | null;
  /** --raw: send as typed, no classifying or routing. */
  raw?: boolean;
  /** false: rules only, no model call. Only tests set it, to drive the rewriter: an unsure result is rewritten from the
   *  rules' guess, not sent as typed (ADR-0010's fail-open covers a failed call). The wingman command never sets it. */
  haiku?: HaikuOptions | false;
}

/** Ready to send. `text` is what Claude gets; `prompt` is what the developer typed. */
export interface Ready {
  kind: "ready";
  prompt: string;
  text: string;
  /** Sent as typed (control message, secret, --raw, or an engine error). */
  pass_through: boolean;
  /** Why: the gate's pass reason, "raw", "error", "already clear", "brief", "brief too long" (over the rewriter's
   *  4,000-character cap even after dropping the scout summary and pointers) or "rewrite refused" (the rewriter's
   *  guard refused its own brief). In the last two the prompt and the developer's answers go as typed. "unsure": the
   *  rules were unsure and the Haiku call gave no usable answer, so the prompt goes as typed (checklist 4.8, ADR-0010). */
  reason: PassReason | "raw" | "error" | "unsure" | "already clear" | "brief" | "brief too long" | "rewrite refused";
  /** The engine error that made this a pass-through, shown in one line (checklist 4.8). */
  error?: string;
  /** An "unsure" pass-through's file and symbol mentions (rule facts), kept for the next prompt's `previous`. */
  mentions?: { files: string[]; symbols: string[] };
  /** The prompt or the text sent looks like it holds a secret: send with a warning, log no text. */
  secret: boolean;
  classified: ClassifierResult | null;
  /** null on a pass-through, except an "unsure" one, which carries the router's model choice only (ADR-0010). `ask` set
   *  means: confirm with the developer first (decision.route.reason says why). */
  decision: Decision | null;
  added: Added[];
  /** Pointers or a scout summary the rewriter's guard kept out, for the review screen. */
  dropped: Added[];
  model: Tier;
  effort: Effort;
  /** Wingman asked the developer before this turn. */
  asked: boolean;
  latency_ms: number;
}

/** The rewriter needs facts only the developer has. Show the questions, then call prepare() with the answers. */
export interface Ask {
  kind: "ask";
  questions: Question[];
  /** Vague and large: offer /interview instead; `questions` may be empty. */
  interview: boolean;
  classified: ClassifierResult;
  latency_ms: number;
}

export type Prepared = Ready | Ask;

const label = (t: TaskType) => t.replace(/_/g, " ");
/** Why the rewriter sent the prompt (and any answers) instead of a brief. */
export const sendReason = (r: string): Ready["reason"] =>
  r.startsWith("size:") ? "brief too long" : r.startsWith("guard:") ? "rewrite refused" : "already clear";

/** The steps before a turn. Never throws: on any engine error the prompt goes as typed on the current model. */
export async function prepare(prompt: string, state: SessionState, opts: PrepareOptions): Promise<Prepared> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  // Checklist 4.8: a pass-through keeps the session's model; on a first turn, the configured default.
  const pass = (text: string, reason: Ready["reason"], extra: Partial<Ready> = {}): Ready => {
    const model = state.model ?? opts.config?.default_tier ?? "sonnet";
    return {
      kind: "ready", prompt, text, pass_through: true, reason, secret: hasSecret(prompt), classified: null, decision: null,
      added: [], dropped: [], model, effort: state.effort ?? fitEffort(EFFORT_LEVELS[model], "medium"),
      asked: false, latency_ms: ms(), ...extra,
    };
  };
  // ADR-0010 fail-open: the typed prompt, on the model the router picks with the session's model as the hint. So the
  // router's own rules apply: a named model, the risk floor, confirm before an upward switch (8.6), Fable's note, and
  // allowed_models. The rules' guess decides no text, question, split, delegation or new session, and is not carried
  // (a re-prepare could act on it); only its mentions are kept, for `previous`.
  // ponytail: the floor reads the rules' risk, domain and type, so an unsure guess can only add Opus, never drop it; and
  // with no classification on the Ready, keepModel offers "do not send" rather than "stay" when a switch is declined.
  const unsure = (c: ClassifierResult): Ready => {
    const hint = state.model ?? opts.config.default_tier;
    const d = route(
      {
        classified: { ...c, tier_hint: hint, decided_by: "rules", second_type: null, output_kind: "code_change" },
        session: { model: state.model, new_task: state.session_id === null, context_tokens: state.context_tokens },
        requested: opts.requested ?? null,
      },
      opts.config,
    );
    const model = d.session_model;
    const effort = model === state.model && state.effort ? state.effort : d.session_effort;
    // Nothing forced (no named model, no floor or allowed-model change, no confirm): the router's reason would only name
    // the guessed type, so say why it went as typed. Otherwise keep the router's reason, with its floor or Fable note.
    // A named model counts only when it was used: one the floor refused on a session already above it leaves the
    // router's downward-stay reason, which names the guessed type (round-4 review, M1).
    const forced = d.ask || model !== hint || model === opts.requested;
    const reason = forced ? d.route.reason : `As typed on ${model}: the rules were unsure and Haiku gave no answer.`;
    const decision: Decision = { ...d, route: { ...d.route, effort, reason }, session_effort: effort, side: null };
    return pass(prompt, "unsure", { model, effort, decision, mentions: { files: c.mentions.files, symbols: c.mentions.symbols } });
  };
  try {
    if (opts.raw) return pass(prompt, "raw");
    const ctx: SessionContext = { last_reply: state.last_reply ?? undefined, previous: state.previous };
    let c = opts.classified;
    if (!c) {
      const d = decide(prompt, ctx);
      if ("pass_through" in d) return pass(d.pass_through.text, d.pass_through.reason);
      c = d.classified;
      if (c.decided_by === "needs_model" && opts.haiku !== false) {
        const pick = await askHaiku(prompt, opts.haiku);
        // ADR-0010: no model answer means the prompt goes as typed, never a rewrite built on the rules' guess.
        if (!pick) return unsure(c);
        c = classify(prompt, { ...ctx, ...pick });
      }
    }
    const answers = opts.answers;
    const rw = rewrite({ result: c, answers });
    if (rw.kind === "ask") return { kind: "ask", questions: rw.questions, interview: rw.interview, classified: c, latency_ms: ms() };

    const decision = route(
      {
        classified: c,
        session: { model: state.model, new_task: state.session_id === null || c.topic_shift, context_tokens: state.context_tokens },
        requested: opts.requested ?? null,
      },
      opts.config,
    );
    // ponytail: the 4,000-character cap covers the rewriter's text; the routing lines below add at most ~150.
    let text = rw.text;
    const added = rw.kind === "brief" ? [...rw.added] : [];
    const add = (tag: string, line: string, why: string) => {
      text += `\n\n${line}`;
      added.push({ tag, text: line, why });
    };
    // A delegate turn keeps the session on its model; the agent file pins the subagent's (router R10). With no side
    // route, a second job stays with the main session (P1-4 review, N5), so the line names only the main job's part.
    const r = decision.route;
    const s = decision.side;
    if (r.mode === "delegate" && r.delegate_to) {
      if (!c.second_type) add("delegate", `Hand this to the ${r.delegate_to} subagent.`, r.reason);
      else {
        add("delegate", `Hand the ${label(c.task_type)} part to the ${r.delegate_to} subagent.`, r.reason);
        if (!s?.delegate_to) add("delegate", `Do the ${label(c.second_type)} part yourself.`, r.reason);
      }
    }
    if (s?.delegate_to && c.second_type) {
      const when = s.after_main ? "When the main job is done, hand" : "Meanwhile, hand";
      add("side_job", `${when} the ${label(c.second_type)} part to the ${s.delegate_to} subagent.`, s.reason);
    }
    return {
      kind: "ready", prompt, text, pass_through: false, reason: rw.kind === "brief" ? "brief" : sendReason(rw.reason),
      secret: hasSecret(prompt) || hasSecret(text), classified: c, decision, added,
      dropped: rw.kind === "brief" ? rw.dropped : [], model: decision.session_model, effort: decision.session_effort,
      asked: answers !== undefined, latency_ms: ms(),
    };
  } catch (e) {
    return pass(prompt, "error", { error: e instanceof Error ? e.message : String(e) });
  }
}

/** The review screen's merge key: one job, no side route. The second job stays in the brief for the main session,
 *  on the main job's model (the side job's was lower, checklist 6.10). */
export function mergeJobs(p: Ready): Ready {
  const d = p.decision;
  if (!d?.side || !p.classified?.second_type) return p;
  let text = p.text;
  const added = p.added.filter((a) => a.tag !== "side_job");
  for (const a of p.added) if (a.tag === "side_job") text = text.replace(`\n\n${a.text}`, "");
  if (d.route.mode === "delegate") {
    const line = `Do the ${label(p.classified.second_type)} part yourself.`;
    text += `\n\n${line}`;
    added.push({ tag: "delegate", text: line, why: "merged by the developer" });
  }
  return { ...p, text, added, decision: { ...d, side: null } };
}

/** The developer said no to a switch the router asked about (checklist 8.6): stay on the session's model. The logged
 *  route says so. null when there is no current model to keep (a first turn), or the risk floor or allowed_models
 *  rule it out: then nothing is sent. */
export function keepModel(p: Ready, state: SessionState, config: RouterConfig): Ready | null {
  const d = p.decision;
  if (!d || !p.classified || !state.model || !state.effort) return null;
  // Staying is what naming the current model would do (router R4): refused below the risk floor or outside
  // allowed_models (checklists 8.7, 8.8), and then nothing is sent.
  const stay = route(
    { classified: p.classified, session: { model: state.model, new_task: false, context_tokens: state.context_tokens }, requested: state.model },
    config,
  );
  if (stay.route.model !== state.model || stay.ask) return null;
  const kept = { ...d.route, mode: "stay" as const, model: state.model, effort: state.effort, delegate_to: null,
    switch_cost_estimate: 0, reason: `the developer kept ${state.model}` };
  return { ...p, model: state.model, effort: state.effort, decision: { ...d, ask: false, route: kept, session_model: state.model, session_effort: state.effort } };
}

// ---- send(): one turn through the driver ----

/** Per turn, when the caller gives none. plan/09's example cap. */
export const DEFAULT_BUDGET_USD = 2;

export interface SendOptions {
  /** The target project. */
  cwd: string;
  permission_mode?: PermissionMode;
  allowed_tools?: string[];
  /** Deny rules; a deny rule wins over an allow rule. */
  disallowed_tools?: string[];
  max_budget_usd?: number;
  /** --no-text: the log keeps no prompt text. */
  no_text?: boolean;
  /** Passed to the driver: claude, env, timeout_ms, onEvent, onLeftovers. */
  run?: Omit<RunOptions, "cwd" | "previous_total_usd">;
}

export type Sent =
  | { kind: "turn"; outcome: TurnOutcome; state: SessionState; event: DecisionLogEvent | null }
  /** The target already has a different file where Wingman's agents or skill go; nothing was run or written. */
  | { kind: "install_conflict"; conflicts: string[] }
  /** Wingman's files could not be installed (the target is missing or not writable); nothing was run. */
  | { kind: "install_error"; error: string };

const COUNTS = ["inputTokens", "outputTokens", "thinkingTokens", "cacheReadInputTokens", "cacheCreationInputTokens",
  "cacheCreationEphemeral5mInputTokens", "cacheCreationEphemeral1hInputTokens", "webSearchRequests", "costUSD"] as const;

/** One turn's usage per model: the session totals now minus before. Models the turn did not use are left out. */
export function usageDelta(now: Record<string, ModelUsage>, before: Record<string, ModelUsage>): Record<string, ModelUsage> {
  const out: Record<string, ModelUsage> = {};
  for (const [m, u] of Object.entries(now)) {
    const d: ModelUsage = { ...u };
    for (const k of COUNTS) if (typeof u[k] === "number") d[k] = u[k] - (before[m]?.[k] ?? 0);
    d.costUSD = Math.round(d.costUSD * 1e9) / 1e9; // no float noise in the log
    if (COUNTS.some((k) => (d[k] ?? 0) !== 0)) out[m] = d;
  }
  return out;
}

/** Runs a prepared prompt. Never throws: a failed turn comes back as the driver's TurnFailure. */
export async function send(p: Ready, state: SessionState, opts: SendOptions): Promise<Sent> {
  // Wingman's agents and skill go in before the target's first turn (plan/09 "Supporting files"). A conflict stops
  // the turn: delegation relies on the agent files' model pins (router R10).
  if (!state.installed) {
    let inst: ReturnType<typeof installClaudeFiles>;
    try {
      inst = installClaudeFiles(opts.cwd);
    } catch (e) {
      return { kind: "install_error", error: e instanceof Error ? e.message : String(e) };
    }
    if (!inst.ok) return { kind: "install_conflict", conflicts: inst.conflicts };
  }
  // What a model switch would re-read: the last main-session request's input, cache read and cache write. modelUsage
  // adds up every request in the run (verified-flags row 2), so it is only the fallback, an upper bound.
  let lastContext: number | null = null;
  const onEvent = (e: Record<string, unknown>) => {
    opts.run?.onEvent?.(e);
    if (e.type !== "assistant" || e.parent_tool_use_id) return; // a subagent's request has a parent_tool_use_id
    const u = (e.message as { usage?: Record<string, unknown> } | undefined)?.usage;
    const n = (k: string) => (typeof u?.[k] === "number" ? (u[k] as number) : 0);
    const sum = n("input_tokens") + n("cache_read_input_tokens") + n("cache_creation_input_tokens");
    if (sum > 0) lastContext = sum; // a zero-usage (synthetic) event keeps the figure an earlier request gave
  };
  // A new session starts from nothing: no --resume, no earlier totals to subtract.
  const fresh = p.decision?.route.mode === "new_session" || state.session_id === null;
  const before = fresh ? { session_id: null, total: 0, usage: {} } : { session_id: state.session_id, total: state.total_cost_usd, usage: state.model_usage };
  const outcome = await runTurn(
    {
      prompt: p.text,
      session_id: before.session_id,
      model: p.model,
      effort: p.effort,
      permission_mode: opts.permission_mode ?? "acceptEdits",
      allowed_tools: opts.allowed_tools ?? [],
      disallowed_tools: opts.disallowed_tools ?? [],
      max_budget_usd: opts.max_budget_usd ?? DEFAULT_BUDGET_USD,
    },
    { ...opts.run, onEvent, cwd: opts.cwd, previous_total_usd: before.total },
  );

  // What Claude Code reported: a finished turn, or a budget or run error, which still carries a result.
  const res = outcome.ok
    ? { session_id: outcome.turn.session_id, total: outcome.turn.total_cost_usd, usage: outcome.turn.model_usage, text: outcome.turn.text, startup_ms: outcome.turn.startup_ms }
    : outcome.error.kind === "budget" || outcome.error.kind === "run_error"
      ? { session_id: outcome.error.result.session_id, total: outcome.error.result.total_cost_usd, usage: outcome.error.result.modelUsage ?? {}, text: outcome.error.result.result ?? "", startup_ms: 0 }
      : null;
  const next: SessionState = { ...state, installed: true };
  // ponytail: a timeout or crash has no result, so no log line and no totals; the next turn's cost then includes it.
  if (!res) return { kind: "turn", outcome, state: next, event: null };

  const turn_usage = usageDelta(res.usage, before.usage);
  const onModel = Object.entries(turn_usage).find(([m]) => m.includes(p.model))?.[1];
  Object.assign(next, {
    session_id: res.session_id || before.session_id,
    model: p.model,
    effort: p.effort,
    total_cost_usd: res.total,
    model_usage: res.usage,
    // 0 means unknown, which the router counts as large.
    context_tokens: lastContext ?? (onModel ? onModel.inputTokens + onModel.cacheReadInputTokens + onModel.cacheCreationInputTokens : 0),
    last_reply: res.text,
    previous: p.classified ? { files: p.classified.mentions.files, symbols: p.classified.mentions.symbols } : (p.mentions ?? state.previous),
  });
  const keepText = !opts.no_text && !p.secret; // a prompt that looks like it holds a secret is never logged
  const { prompt: _typed, ...classifier } = p.classified ?? { prompt: "" };
  // mentions hold the prompt's file names and backticked spans word for word: without text, only has_check stays.
  if (p.classified && !keepText) Object.assign(classifier, { mentions: { ...p.classified.mentions, files: [], symbols: [] } });
  const event: DecisionLogEvent = {
    session_id: next.session_id ?? "",
    turn_id: crypto.randomUUID(),
    classifier: p.classified ? (classifier as Omit<ClassifierResult, "prompt">) : null,
    route: p.decision?.route ?? null,
    chars_added: Math.max(0, p.text.length - p.prompt.length),
    enhancer_latency_ms: p.latency_ms,
    pass_through: p.pass_through,
    reason: p.reason,
    asked_question: p.asked,
    actual_cost_usd: Math.round((res.total - before.total) * 1e6) / 1e6,
    model_usage: turn_usage,
    startup_ms: res.startup_ms,
    prompt_text: keepText ? p.prompt : null,
    rewritten_text: keepText && !p.pass_through ? p.text : null,
  };
  return { kind: "turn", outcome, state: next, event };
}

// ---- The decision log: one JSON line per turn, on this machine only (plan/12 "Logging prompt text") ----

/** Outside every repository, so git never tracks it. */
export const LOG_DIR = join(homedir(), ".wingman", "log");
const KEEP_DAYS = 30;

/** Appends the event to today's file and deletes day files older than 30 days. */
export function writeLog(event: DecisionLogEvent, dir = LOG_DIR, now = new Date()): string {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  // The local day: a turn at 4 am belongs to that morning's file, not to yesterday's in UTC.
  const day = new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
  const file = join(dir, `decisions-${day}.jsonl`);
  appendFileSync(file, JSON.stringify(event) + "\n", { mode: 0o600 });
  for (const f of readdirSync(dir)) {
    const day = /^decisions-(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(f)?.[1];
    if (day && now.getTime() - Date.parse(day) > KEEP_DAYS * 86_400_000) unlinkSync(join(dir, f));
  }
  return file;
}
