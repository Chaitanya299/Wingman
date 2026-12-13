// engine/pipeline.ts: one prompt through the gate, the classifier (rule facts, one Haiku call, the combiner; ADR-0010),
// the rewriter and the router, then the driver; keeps the session's running totals and builds the decision log event
// (plan/05 "One turn, end to end", plan/09 "Data contracts"). The interface (P1-6) owns the screen and the keys: it
// calls prepare(), shows the result or the questions, then send() and writeLog().
import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { hasSecret } from "../prompt-enhancer/hooks/rewrite.js";
import { childEnv, installClaudeFiles, runTurn, type RunOptions } from "../drivers/headless.ts";
import {
  CLASSIFIER_VERSION,
  combine,
  modelInput,
  parseClassifierConfig,
  parseReading,
  SCHEMA,
  SYSTEM_PROMPT,
  type ClassifierConfig,
} from "./classifier/index.ts";
import { decide, type PassReason, type SessionContext } from "./gate.ts";
import { rewrite, type Added, type Question } from "./rewriter.ts";
import { EFFORT_LEVELS, fitEffort, parseConfig, route, type Decision, type RouteInput, type RouterConfig } from "./router/index.ts";
import type {
  AskSlot,
  ClassifierCall,
  ClassifierResult,
  DecisionLogEvent,
  Effort,
  ModelReading,
  ModelUsage,
  PermissionMode,
  PromptFacts,
  Tier,
  TurnOutcome,
} from "./types.ts";

// ---- Config (config/enhancer.toml, read at run time from Wingman's own folder, never the target's) ----

// A compiled binary (dist/wingman) runs from Bun's virtual folder, so its config is found next to the binary.
const ROOT = import.meta.dir.startsWith("/$bunfs") ? join(dirname(process.execPath), "..") : join(import.meta.dir, "..");
export const CONFIG_PATH = join(ROOT, "config", "enhancer.toml");

/** The router's [routing] table plus the classifier's [workflows] and [classifier] tables. */
export type Config = RouterConfig & { classifier: ClassifierConfig };

/** The config file, validated. Throws on a bad value, so Wingman never routes or classifies on a guess. */
export async function loadConfig(path = CONFIG_PATH): Promise<Config> {
  const raw = Bun.TOML.parse(await Bun.file(path).text()) as { routing?: unknown };
  return { ...parseConfig(raw.routing), classifier: parseClassifierConfig(raw) };
}

// ---- The classifier's one model call (ADR-0010; ported from tools/judge/judge.py claude()) ----

/** judge.py's ISOLATION flags, all six confirmed by verified-flags row 9: no project settings, tools, skills or MCP. */
const ISOLATION = ["--safe-mode", "--tools", "", "--disable-slash-commands", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json"];
/** A hard limit, then the prompt goes as typed. Set from data (classifier v2 step 5b, the developer's "Measure, then
 *  set it", 8 December 2026). At 4 s, 50 of 189 v2 calls timed out, against Part A's 5% budget. With a 15 s limit,
 *  63 calls took p50 3.7 s, p95 4.6 s and at most 4.9 s, process start-up included. 6 s leaves about 1 s over the
 *  slowest call. It bounds only the worst case: a call that answers sooner returns sooner. */
export const HAIKU_TIMEOUT_MS = 6000;

export interface HaikuOptions {
  /** The command that starts Claude Code; the tests pass a fake. Default `claude`. */
  claude?: string[];
  timeout_ms?: number;
  /** Filtered through childEnv(); default this process's environment. */
  env?: Record<string, string | undefined>;
}

/** plan/08: every run carries a budget limit (checklist 8.10). One short Haiku call costs well under a cent. */
const HAIKU_BUDGET_USD = "0.05";

type Reply = { subtype?: unknown; is_error?: unknown; result?: unknown; structured_output?: unknown; total_cost_usd?: unknown; modelUsage?: unknown };

/** The validated answer in Claude Code's reply: `structured_output` (where --json-schema puts it, live check of 8
 *  December), else the `result` text parsed as JSON. */
function readingOf(d: Reply): ModelReading | null {
  if (d.structured_output !== undefined) return parseReading(d.structured_output);
  try {
    return parseReading(JSON.parse(String(d.result ?? "")));
  } catch {
    return null;
  }
}

/** One classifier call through Claude Code on the plan, with the strict schema. `reading` is null on any failure or
 *  after the timeout: the prompt then goes as typed (checklist 4.8). `call` is the decision log's record of it. */
export async function askClassifier(input: string, o: HaikuOptions = {}): Promise<{ reading: ModelReading | null; call: ClassifierCall }> {
  const t0 = performance.now();
  const record = (outcome: ClassifierCall["outcome"], d: Reply = {}): ClassifierCall => ({
    outcome,
    ms: Math.round(performance.now() - t0),
    cost_usd: typeof d.total_cost_usd === "number" ? d.total_cost_usd : 0,
    model_id: d.modelUsage && typeof d.modelUsage === "object" ? (Object.keys(d.modelUsage)[0] ?? null) : null,
    version: CLASSIFIER_VERSION,
  });
  const cmd = [...(o.claude ?? ["claude"]), "-p", "--model", "haiku", "--effort", "low", "--max-budget-usd", HAIKU_BUDGET_USD,
    "--system-prompt", SYSTEM_PROMPT, "--json-schema", JSON.stringify(SCHEMA), ...ISOLATION];
  let p: ReturnType<typeof Bun.spawn>;
  try {
    // The input goes on stdin, as in judge.py, so `ps` never shows it. Its own process group, as in the driver, so
    // the timeout stops anything the call started too.
    p = Bun.spawn(cmd, { stdin: new Blob([input]), stdout: "pipe", stderr: "ignore", env: childEnv(o.env ?? process.env), detached: true });
  } catch {
    return { reading: null, call: record("error") };
  }
  const stop = () => {
    try { process.kill(-p.pid, "SIGKILL"); } catch { p.kill("SIGKILL"); }
  };
  // Its own group no longer gets the terminal's Ctrl-C, so a wingman that exits mid-call stops it here. ponytail: a
  // bare Ctrl-C with no SIGINT handler skips 'exit'; the interface's own handler (P1-6) exits through it.
  process.once("exit", stop);
  type Out = { reading: ModelReading | null; call: ClassifierCall };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<Out>((done) => {
    timer = setTimeout(() => {
      stop();
      done({ reading: null, call: record("timeout") });
    }, o.timeout_ms ?? HAIKU_TIMEOUT_MS);
  });
  const work = (async (): Promise<Out> => {
    const d = JSON.parse(await new Response(p.stdout as ReadableStream).text()) as Reply;
    // The schema was not met after Claude Code's own retries: an answer, but not a usable one.
    if (d.subtype === "error_max_structured_output_retries") return { reading: null, call: record("invalid", d) };
    if (d.is_error !== false || d.subtype !== "success") return { reading: null, call: record("error", d) };
    const reading = readingOf(d);
    return { reading, call: record(reading ? "ok" : "invalid", d) };
  })().catch(() => ({ reading: null, call: record("error") }));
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
  /** The last prompt as typed, so the classifier can tell a continuation from a new task. null when it held a secret. */
  previous_prompt: string | null;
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
  previous_prompt: null,
  installed: false,
});

// ---- prepare(): gate, classify, rewrite, route ----

export interface PrepareOptions {
  config: Config;
  /** Answers to an Ask's questions, keyed by Question.slot. Pass the Ask's `classified` and `call` with them. */
  answers?: Record<string, string>;
  /** The Ask's classification, so answering does not classify (or call Haiku) again. */
  classified?: ClassifierResult;
  /** The Ask's model call, so the decision log of the answered turn still records it. */
  call?: ClassifierCall | null;
  /** The Ask's gate-and-rules time, for the same reason. */
  rules_ms?: number | null;
  /** A model the developer named for this task. */
  requested?: Tier | null;
  /** --raw: send as typed, no classifying or routing. */
  raw?: boolean;
  /** false: no model call, so every classified prompt goes as typed, as after a failed call. Only tests set it; they
   *  drive the rewriter through `classified`. The wingman command never sets it. */
  haiku?: HaikuOptions | false;
}

/** Ready to send. `text` is what Claude gets; `prompt` is what the developer typed. */
export interface Ready {
  kind: "ready";
  prompt: string;
  text: string;
  /** Sent as typed without a usable classification: a control message, a secret, --raw, an engine error, a failed model
   *  call or an "unknown" workflow. */
  pass_through: boolean;
  /** Why:
   *  - the gate's pass reason, "raw" or "error";
   *  - "unsure": the model call gave no usable answer; "unknown": the model could not tell the workflow. Both go as
   *    typed (checklist 4.8, ADR-0010);
   *  - "as typed": classified and routed, and the workflow's policy (or a long prompt) sends the developer's words only,
   *    with any answers as `slot: answer` lines;
   *  - "facts" or "brief": the rewriter added to it, under that workflow policy;
   *  - "brief too long" (over the rewriter's 4,000-character cap even after dropping the scout summary and pointers) or
   *    "rewrite refused" (the rewriter's guard refused its own text): the prompt and the answers go as typed. */
  reason: PassReason | "raw" | "error" | "unsure" | "unknown" | "as typed" | "facts" | "brief" | "brief too long" | "rewrite refused";
  /** The engine error that made this a pass-through, shown in one line (checklist 4.8). */
  error?: string;
  /** The prompt or the text sent looks like it holds a secret: send with a warning, log no text. */
  secret: boolean;
  /** Set when the model answered, "unknown" included; null on every other pass-through. */
  classified: ClassifierResult | null;
  /** The classifier's model call, for the decision log; null when none was made. */
  call: ClassifierCall | null;
  /** null on a pass-through, except "unsure" and "unknown", which carry the router's model choice only (ADR-0010).
   *  `ask` set means: confirm with the developer first (decision.route.reason says why). */
  decision: Decision | null;
  added: Added[];
  /** Pointers or a scout summary the rewriter's guard kept out, for the review screen. */
  dropped: Added[];
  model: Tier;
  effort: Effort;
  /** Wingman asked the developer before this turn. */
  asked: boolean;
  latency_ms: number;
  /** The gate and rules alone, before any model call (evals/CONTRACT.md, Part A); null when they did not run. */
  rules_ms: number | null;
}

/** The rewriter needs facts only the developer has. Show the questions, then call prepare() with the answers. */
export interface Ask {
  kind: "ask";
  questions: Question[];
  /** Vague and large: offer /interview instead; `questions` may be empty. */
  interview: boolean;
  classified: ClassifierResult;
  /** Pass it back with the answers. */
  call: ClassifierCall | null;
  latency_ms: number;
  /** Pass it back with the answers, like `call`. */
  rules_ms: number | null;
}

export type Prepared = Ready | Ask;

const label = (t: string) => t.replace(/_/g, " ");
/** Why the rewriter sent the prompt (and any answers) instead of a brief. */
export const sendReason = (r: string): Ready["reason"] =>
  r.startsWith("size:") ? "brief too long" : r.startsWith("guard:") ? "rewrite refused" : "as typed";

/** What the router gets of a classification (ADR-0010); keepModel routes the same, so a declined switch cannot dodge the
 *  floor. An "unknown" workflow routes as a change (it has no type), so the floor can only add Opus. "pass", a long
 *  prompt and "unknown" send the developer's words only: `words_only` keeps the types' floors but turns off delegation
 *  and the side route, so no line is added (round-2 review, finding 3). */
export function routeView(c: ClassifierResult): Pick<RouteInput, "classified" | "words_only"> {
  if (c.workflow === "unknown") return { classified: { ...c, output_kind: "code_change" }, words_only: true };
  return { classified: c, words_only: c.policy === "pass" || c.long };
}

/** The steps before a turn. Never throws: on any engine error the prompt goes as typed on the current model. */
export async function prepare(prompt: string, state: SessionState, opts: PrepareOptions): Promise<Prepared> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  let rules_ms = opts.rules_ms ?? null;
  // Checklist 4.8: a pass-through keeps the session's model; on a first turn, the configured default.
  const pass = (text: string, reason: Ready["reason"], extra: Partial<Ready> = {}): Ready => {
    const model = state.model ?? opts.config?.default_tier ?? "sonnet";
    return {
      kind: "ready", prompt, text, pass_through: true, reason, secret: hasSecret(prompt), classified: null, call: null,
      decision: null, added: [], dropped: [], model, effort: state.effort ?? fitEffort(EFFORT_LEVELS[model], "medium"),
      asked: false, latency_ms: ms(), rules_ms, ...extra,
    };
  };
  // ADR-0010 fail-open, after a failed call or an "unknown" workflow: the typed prompt, on the model the router picks
  // with the session's model as the hint. So the router's own rules apply: a named model, the risk floor, confirm before
  // an upward switch (8.6), Fable's note, and allowed_models. No type, so no split, delegation or new session.
  // ponytail: the floor reads the keyword risk and the domain words (and the model's risk_high when it answered), as a
  // change, so this can only add Opus, never drop it; with no usable classification, keepModel offers "do not send"
  // rather than "stay" when a switch is declined.
  const asTyped = (why: "unsure" | "unknown", call: ClassifierCall | null, from: ClassifierResult | PromptFacts): Ready => {
    const hint = state.model ?? opts.config.default_tier;
    const c = "reading" in from ? from : null;
    const d = route(
      {
        classified: "reading" in from
          ? { ...routeView(from).classified, tier_hint: hint }
          : {
              workflow: "unknown", task_type: null, second_job: null, risk_high: from.risk_keywords,
              domain: from.domain ?? "backend", // only "security" changes the floor
              output_kind: "code_change", tier_hint: hint,
            },
        words_only: true,
        session: { model: state.model, new_task: state.session_id === null, context_tokens: state.context_tokens },
        requested: opts.requested ?? null,
      },
      opts.config,
    );
    const model = d.session_model;
    const effort = model === state.model && state.effort ? state.effort : d.session_effort;
    // Nothing forced (no named model, no floor or allowed-model change, no confirm): say why it went as typed. Otherwise
    // keep the router's reason, with its floor or Fable note. A named model counts only when it was used (round-4 review, M1).
    const forced = d.ask || model !== hint || model === opts.requested;
    const said = why === "unsure" ? "the classifier gave no answer" : "the classifier could not tell what kind of job this is";
    const reason = forced ? d.route.reason : `As typed on ${model}: ${said}.`;
    const decision: Decision = { ...d, route: { ...d.route, effort, reason }, session_effort: effort, side: null };
    return pass(prompt, why, { model, effort, decision, call, classified: c });
  };
  try {
    if (opts.raw) return pass(prompt, "raw");
    const ctx: SessionContext = { last_reply: state.last_reply ?? undefined, previous_prompt: state.previous_prompt ?? undefined };
    let c = opts.classified;
    let call = opts.call ?? null;
    if (!c) {
      const r0 = performance.now();
      const d = decide(prompt, ctx);
      rules_ms = Math.round((performance.now() - r0) * 10) / 10;
      if ("pass_through" in d) return pass(d.pass_through.text, d.pass_through.reason);
      if (opts.haiku === false) return asTyped("unsure", null, d.facts);
      const res = await askClassifier(modelInput(prompt, ctx, d.facts), opts.haiku);
      call = res.call;
      if (!res.reading) return asTyped("unsure", call, d.facts);
      c = combine(prompt, d.facts, res.reading, opts.config.classifier);
    }
    // Also for a classification passed back in (a re-route), so an "unknown" workflow never reaches the rewriter.
    if (c.workflow === "unknown") return asTyped("unknown", call, c);
    const answers = opts.answers;
    const rw = rewrite({ result: c, answers });
    if (rw.kind === "ask") return { kind: "ask", questions: rw.questions, interview: rw.interview, classified: c, call, latency_ms: ms(), rules_ms };

    // "pass" (and a long prompt) sends the developer's words only, so nothing that needs a line added: no delegation and no
    // split. The model choice and the risk floor, both jobs' types included, still apply.
    const decision = route(
      {
        ...routeView(c),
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
    // The router delegates only a typed job, and never under words_only (R10): never under "pass" or on a long prompt.
    // Under "facts" or "brief" a turn the rewriter sent as typed can still be delegated, so the line goes on it too.
    const r = decision.route;
    const s = decision.side;
    const second = c.second_job?.task_type;
    if (r.mode === "delegate" && r.delegate_to) {
      if (!second) add("delegate", `Hand this to the ${r.delegate_to} subagent.`, r.reason);
      else {
        add("delegate", `Hand the ${label(c.task_type ?? c.workflow)} part to the ${r.delegate_to} subagent.`, r.reason);
        if (!s?.delegate_to) add("delegate", `Do the ${label(second)} part yourself.`, r.reason);
      }
    }
    if (s?.delegate_to && second) {
      const when = s.after_main ? "When the main job is done, hand" : "Meanwhile, hand";
      add("side_job", `${when} the ${label(second)} part to the ${s.delegate_to} subagent.`, s.reason);
    }
    const reason = rw.kind === "brief" ? (c.policy === "facts" ? "facts" : "brief") : sendReason(rw.reason);
    return {
      kind: "ready", prompt, text, pass_through: false, reason,
      secret: hasSecret(prompt) || hasSecret(text), classified: c, call, decision, added,
      dropped: rw.kind === "brief" ? rw.dropped : [], model: decision.session_model, effort: decision.session_effort,
      asked: answers !== undefined, latency_ms: ms(), rules_ms,
    };
  } catch (e) {
    return pass(prompt, "error", { error: e instanceof Error ? e.message : String(e) });
  }
}

/** The review screen's merge key: one job, no side route. The second job stays in the brief for the main session,
 *  on the main job's model (the side job's was lower, checklist 6.10). */
export function mergeJobs(p: Ready): Ready {
  const d = p.decision;
  const second = p.classified?.second_job?.task_type;
  if (!d?.side || !second) return p;
  let text = p.text;
  const added = p.added.filter((a) => a.tag !== "side_job");
  for (const a of p.added) if (a.tag === "side_job") text = text.replace(`\n\n${a.text}`, "");
  if (d.route.mode === "delegate") {
    const line = `Do the ${label(second)} part yourself.`;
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
    { ...routeView(p.classified), session: { model: state.model, new_task: false, context_tokens: state.context_tokens }, requested: state.model },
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
    // The classifier reads a bounded slice of it next turn; a prompt that looks like it holds a secret is not kept.
    previous_prompt: p.secret ? null : p.prompt,
  });
  const keepText = !opts.no_text && !p.secret; // a prompt that looks like it holds a secret is never logged
  const { prompt: _typed, ...classifier } = p.classified ?? { prompt: "" };
  // mentions hold the prompt's file names and backticked spans word for word, and the model's question can quote the
  // prompt: without text, only has_check and the question's slot stay.
  const c = p.classified;
  if (c && !keepText) {
    const slotOnly = (a: { slot: AskSlot; question: string } | null) => (a ? { slot: a.slot, question: "" } : null);
    Object.assign(classifier, {
      mentions: { ...c.mentions, files: [], symbols: [] },
      ask: slotOnly(c.ask),
      reading: { ...c.reading, ask: slotOnly(c.reading.ask) },
    });
  }
  const event: DecisionLogEvent = {
    session_id: next.session_id ?? "",
    turn_id: crypto.randomUUID(),
    classifier: c ? (classifier as Omit<ClassifierResult, "prompt">) : null,
    classifier_call: p.call ?? null,
    route: p.decision?.route ?? null,
    chars_added: Math.max(0, p.text.length - p.prompt.length),
    enhancer_latency_ms: p.latency_ms,
    rules_ms: p.rules_ms,
    sent_chars: p.text.length,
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
