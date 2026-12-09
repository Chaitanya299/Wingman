// engine/router/index.ts: picks the model and effort for each turn (plan/08) and splits side jobs (plan/06, Split jobs).
// Phase 1: the classifier's tier_hint as given (ADR-0010: the workflow's tier, or a reliable type's), no switch-cost
// pricing. Pure: no I/O, no model call; the pipeline reads config/enhancer.toml at run time and passes parseConfig()'s
// result. Rules R1 to R14 and the edge cases are in README.md.
import type { ClassifierResult, Effort, Route, TaskType, Tier } from "../types.ts";
import { RULES } from "../classifier/index.ts";

const TIERS: Tier[] = ["haiku", "sonnet", "opus", "fable"];
const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];
const rank = (t: Tier) => TIERS.indexOf(t);
const higher = (a: Tier, b: Tier) => (rank(a) >= rank(b) ? a : b);
const Name = (t: Tier) => t[0]!.toUpperCase() + t.slice(1);
const label = (t: string) => t.replace(/_/g, " ");
const k = (tokens: number) => `~${Math.round(tokens / 1000)}k tokens`;

// ---- Effort (R12, checklist 8.12) ----

/**
 * Levels each model accepts: code.claude.com/docs/en/model-config#adjust-effort-level ("Fable models" and "Opus 5.5,
 * Sonnet 5.5, Haiku 5.5": low to max) and platform.claude.com/docs/en/build-with-claude/effort, read 2026-12-05.
 * Keyed by Tier, so a new tier does not compile until its levels are listed. Re-check at each model release.
 */
export const EFFORT_LEVELS: Record<Tier, Effort[]> = {
  haiku: EFFORTS,
  sonnet: EFFORTS,
  opus: EFFORTS,
  fable: EFFORTS,
};

/** The highest accepted level at or below `e`, as Claude Code itself falls back; else the lowest accepted. */
export function fitEffort(levels: Effort[], e: Effort): Effort {
  const ok = EFFORTS.filter((x) => levels.includes(x));
  return ok.filter((x) => EFFORTS.indexOf(x) <= EFFORTS.indexOf(e)).at(-1) ?? ok[0]!;
}

const step = (e: Effort, by: number) => EFFORTS[Math.min(EFFORTS.length - 1, Math.max(0, EFFORTS.indexOf(e) + by))]!;
// ponytail: Claude Code's default is medium on all four models; Haiku gets low (housekeeping). Phase 3 tunes effort.
const baseEffort = (t: Tier): Effort => (t === "haiku" ? "low" : "medium");

// ---- Settings ([routing] in config/enhancer.toml) ----

export interface RouterConfig {
  /** Models the router may propose (checklist 8.7). */
  allowed_models: Tier[];
  /** The pipeline's tier for a prompt sent as typed before the session has a model. The router itself doesn't read it. */
  default_tier: Tier;
  /** Ask before an upward main-session switch that re-reads more tokens than this. */
  ask_above_tokens: number;
}

const isTier = (x: unknown): x is Tier => TIERS.includes(x as Tier);

/** Validates the [routing] table; throws on a bad value instead of routing on a guess. */
export function parseConfig(raw: unknown): RouterConfig {
  const r = (raw ?? {}) as Record<string, unknown>;
  const allowed = r.allowed_models;
  if (!Array.isArray(allowed) || allowed.length === 0 || !allowed.every(isTier))
    throw new Error(`[routing] allowed_models must be a non-empty list of ${TIERS.join(", ")}`);
  if (!isTier(r.default_tier)) throw new Error(`[routing] default_tier must be one of ${TIERS.join(", ")}`);
  const ask = r.ask_above_tokens;
  if (typeof ask !== "number" || !(ask >= 0)) throw new Error("[routing] ask_above_tokens must be a number >= 0");
  return { allowed_models: allowed, default_tier: r.default_tier, ask_above_tokens: ask };
}

// ---- Contract ----

export interface RouteInput {
  classified: Pick<
    ClassifierResult,
    "workflow" | "task_type" | "second_job" | "risk_high" | "domain" | "output_kind" | "tier_hint"
  >;
  session: {
    /** The main session's model now; null before the first turn. */
    model: Tier | null;
    /** This prompt starts a new task: a topic shift, /clear, or the last task finished. */
    new_task: boolean;
    /** What a switch would re-read: the last turn's input plus cache read and cache write tokens. 0, NaN or
     * missing means unknown, which counts as large. */
    context_tokens: number;
  };
  /** A model the developer named for this task. Holds for every turn of the task; cleared at the next one. */
  requested?: Tier | null;
  /** The developer's words go alone (the "pass" policy, or a long prompt): no delegation (R10), no side route (R11).
   * Types still set the floor. */
  words_only?: boolean;
}

export type SideRoute = Route & { after_main: boolean };

export interface Decision {
  /** The main job; this is what goes into the decision log. On a delegate turn its model is the subagent's. */
  route: Route;
  /** The main session's model and effort for this turn: what the pipeline passes to the driver. Equal to route's
   * model and effort, except on a delegate turn, where the session keeps its model at its base effort. */
  session_model: Tier;
  session_effort: Effort;
  /** Confirm with the developer before the turn; route.reason says why. */
  ask: boolean;
  /** The second job when a prompt splits; null when there is none or it stays in one brief. */
  side: SideRoute | null;
}

// ---- Rules ----

const CHANGES = new Set<string>(["code_change", "command"]);
const RISKY_TYPES = new Set<TaskType>(["migration", "security"]);
const ONE_OFF = new Set<TaskType>(["housekeeping", "codebase_question"]); // not progress: never delegated (ADR-0012)

type C = RouteInput["classified"];
/** R5: a high-risk change (auth, payments, data deletion, migrations, production config; checklist 8.8), a migration or
 * security task when a type is set, or a change in the security domain never goes below Opus. */
const floorOf = (c: C, type: TaskType | null, output: string): Tier =>
  CHANGES.has(output) && (c.risk_high || (type !== null && RISKY_TYPES.has(type)) || c.domain === "security") ? "opus" : "haiku";

/** The main job's type. An "unknown" workflow counts as no type; the pipeline sends those as typed anyway. */
const typeOf = (c: C): TaskType | null => (c.workflow === "unknown" ? null : c.task_type);
/** What reasons call the main job: its type, else its workflow ("change task"). */
const subject = (c: C) => `${label(typeOf(c) ?? c.workflow)} task`;

type Agent = NonNullable<Route["delegate_to"]>;
/** The `model:` each file in claude/agents/ pins; a test fails if a file changes. Delegation relies on the pin, never
 * on a per-invocation model, so a route that needs another model stays in the main session (R10, R11). */
export const PINS: Record<Agent, Tier> = { builder: "sonnet", helper: "haiku", reviewer: "opus", scout: "sonnet" };

/** R10, R11: the subagent for a job on `tier`, or null when that subagent is pinned to another model. */
function agentFor(t: TaskType, tier: Tier): Agent | null {
  const a: Agent =
    t === "housekeeping" ? "helper" : t === "code_review" ? "reviewer" : RULES.types[t].output === "answer" ? "scout" : "builder";
  return PINS[a] === tier ? a : null;
}

/** R6: the nearest allowed tier, up first (no Fable unless asked for), then down, never below the floor without asking. */
function allow(want: Tier, floor: Tier, cfg: RouterConfig, fableOk: boolean): { tier: Tier; ask: string | null } {
  const ok = cfg.allowed_models;
  if (ok.includes(want)) return { tier: want, ask: null };
  const up = TIERS.filter((t) => rank(t) > rank(want) && ok.includes(t) && (t !== "fable" || fableOk));
  const down = TIERS.filter((t) => rank(t) < rank(want) && rank(t) >= rank(floor) && ok.includes(t)).reverse();
  const near = up[0] ?? down[0];
  if (near) return { tier: near, ask: null };
  if (ok.includes("fable")) return { tier: "fable", ask: `${Name(want)} is not allowed, and Fable needs your OK` };
  return { tier: TIERS.filter((t) => ok.includes(t)).at(-1)!, ask: `no allowed model at ${Name(floor)} or above` };
}

interface Choice {
  tier: Tier;
  floor: Tier;
  /** Why the floor is Opus, for the reason line. */
  floorWhy: string;
  why: string;
  /** The developer's request was used. */
  honoured: boolean;
  ask: boolean;
}

/** R1 to R6: the tier this task should run on. The floor covers the second job too: when it stays in one brief it runs
 * on this session, so a risky second job lifts the session (E38). */
function pickTier(c: C, requested: Tier | null, cfg: RouterConfig): Choice {
  const second = c.second_job?.task_type ?? null;
  const mainFloor = floorOf(c, typeOf(c), c.output_kind);
  const floor = higher(mainFloor, second ? floorOf(c, second, RULES.types[second].output) : "haiku");
  const floorWhy =
    second && floor !== mainFloor ? `the ${label(second)} part stays on Opus or above` : "risky change stays on Opus or above";
  let tier = c.tier_hint;
  let why = subject(c);
  if (tier === "fable") [tier, why] = ["opus", "Fable only on request"];
  if (rank(tier) < rank(floor)) [tier, why] = [floor, floorWhy];
  let honoured = false;
  if (requested && !cfg.allowed_models.includes(requested)) why = `${Name(requested)} was asked for but is not allowed`;
  else if (requested && rank(requested) < rank(floor)) why = `${floorWhy}, not ${Name(requested)}`;
  else if (requested) {
    [tier, honoured] = [requested, true];
    why = requested === "fable" ? "you asked for Fable, which counts against the Team plan" : `you asked for ${Name(requested)}`;
  }
  const a = allow(tier, floor, cfg, honoured && requested === "fable");
  if (a.tier !== tier) why = a.ask ?? `${Name(tier)} is not allowed`;
  return { tier: a.tier, floor, floorWhy, why, honoured, ask: a.ask !== null };
}

// ponytail: Phase 1 prices nothing (handoff P1-4). Phase 3 prices the re-read from measured cache data in the log.
const switchCost = (_to: Tier, _tokens: number) => 0;

const make = (
  mode: Route["mode"],
  model: Tier,
  effort: Effort,
  reason: string,
  delegate_to: Route["delegate_to"] = null,
  cost = 0,
): Route => ({
  model,
  effort: fitEffort(EFFORT_LEVELS[model], effort),
  mode,
  delegate_to,
  switch_cost_estimate: cost,
  reason,
});

/** R7 to R10: stay, switch, start a new session, or delegate the main job. Phase 3's evidence and routine rules go here. */
function placeMain(p: Choice, input: RouteInput, cfg: RouterConfig): { route: Route; ask: boolean } {
  const { session: s, classified: c } = input;
  const want = p.tier;
  const out = (route: Route, ask = false) => ({ route, ask: ask || p.ask });
  const cur = s.model;

  if (cur === null || s.new_task) {
    return cur === want
      ? out(make("stay", want, baseEffort(want), `Stay on ${Name(want)}: ${p.why}, already the session's model.`))
      : out(make("new_session", want, baseEffort(want), `New session on ${Name(want)}: ${p.why}; nothing to re-read.`));
  }
  if (cur === want) return out(make("stay", want, baseEffort(want), `Stay on ${Name(want)}: ${p.why}.`));

  // R9: the only mid-task switches.
  const forced = !cfg.allowed_models.includes(cur)
    ? `${Name(cur)} is no longer allowed${p.ask ? `; ${p.why}` : ""}` // with the R6 gap when the floor is out of reach
    : p.honoured
      ? p.why
      : rank(cur) < rank(p.floor)
        ? p.ask
          ? p.why // R6 could not reach the floor: name the gap (E20)
          : p.floorWhy
        : null;
  if (forced) {
    const t = s.context_tokens;
    const known = Number.isFinite(t) && t > 0; // a running session is never empty: 0, NaN or missing is unknown
    const big = rank(want) > rank(cur) && (!known || t > cfg.ask_above_tokens);
    const reason = `Switch to ${Name(want)}: ${forced}; re-reads ${known ? k(t) : "an unknown number of tokens"}.`;
    return out(make("switch", want, baseEffort(want), reason, null, switchCost(want, s.context_tokens)), big);
  }

  if (rank(want) < rank(cur)) {
    const type = typeOf(c); // R10 needs a type and words_only false: without either, the turn stays under R8
    const agent = !input.words_only && type && ONE_OFF.has(type) ? agentFor(type, want) : null;
    if (agent) {
      const reason = `Delegate to ${agent} on ${Name(want)}: one-off ${subject(c)}, the ${Name(cur)} cache stays.`;
      return out(make("delegate", want, baseEffort(want), reason, agent));
    }
    const effort = step(baseEffort(cur), p.floor === "opus" ? 0 : -1);
    const reason = `Stay on ${Name(cur)} at ${effort} effort: ${subject(c)} wants ${Name(want)}, no switch mid-task.`;
    return out(make("stay", cur, effort, reason));
  }
  const effort = step(baseEffort(cur), 1);
  const reason = `Stay on ${Name(cur)} at ${effort} effort: ${subject(c)} wants ${Name(want)}, effort before a switch.`;
  return out(make("stay", cur, effort, reason));
}

/** R11: a second job on a lower tier that can run alone goes to a subagent; otherwise it stays in the main brief. Its
 * relation says what it needs: after_main the main job's result, independent nothing, same_brief its context (one
 * brief). `mainTier` is the main session's model, also when the main job itself is delegated. */
function splitSide(mainTier: Tier, input: RouteInput, cfg: RouterConfig): SideRoute | null {
  const c = input.classified;
  const job = c.second_job;
  if (!job || input.words_only) return null; // words alone carry no split line
  const t = job.task_type;
  const rule = RULES.types[t]; // the classifier's per-type table, read, not copied
  const floor = floorOf(c, t, rule.output);
  const want = allow(higher(rule.tier === "fable" ? "opus" : rule.tier, floor), floor, cfg, false);
  const agent = t === "progress" ? null : agentFor(t, want.tier); // ADR-0012: a status question stays in the main brief
  if (rank(want.tier) >= rank(mainTier) || job.relation === "same_brief" || want.ask || !agent) return null;
  const when = job.relation === "independent" ? "alongside the main job" : "after the main job";
  const reason = `${label(t)}: ${agent} on ${Name(want.tier)} ${when}; the ${Name(mainTier)} session is not switched.`;
  return { ...make("delegate", want.tier, baseEffort(want.tier), reason, agent), after_main: job.relation === "after_main" };
}

/** Routes one turn: the main job's Route, whether to ask first, and the side job's Route when the prompt splits. */
export function route(input: RouteInput, cfg: RouterConfig): Decision {
  const p = pickTier(input.classified, input.requested ?? null, cfg);
  const { route: r, ask } = placeMain(p, input, cfg);
  const delegated = r.mode === "delegate";
  const session_model = delegated ? (input.session.model ?? r.model) : r.model;
  const session_effort = delegated ? fitEffort(EFFORT_LEVELS[session_model], baseEffort(session_model)) : r.effort;
  return { route: r, session_model, session_effort, ask, side: splitSide(session_model, input, cfg) };
}
