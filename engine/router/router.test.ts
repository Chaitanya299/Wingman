// engine/router/router.test.ts: one row per rule (R) and per edge case (E) in README.md.
import { expect, test } from "bun:test";
import type { TaskType, Tier } from "../types.ts";
import { RULES } from "../classifier/index.ts";
import { EFFORT_LEVELS, fitEffort, parseConfig, PINS, route, type RouteInput, type RouterConfig } from "./index.ts";

const ALL: Tier[] = ["haiku", "sonnet", "opus", "fable"];
const CFG: RouterConfig = { allowed_models: ALL, default_tier: "opus", ask_above_tokens: 100_000 };

const cls = (o: Partial<RouteInput["classified"]> = {}): RouteInput["classified"] => ({
  task_type: "feature",
  second_type: null,
  risk: "low",
  domain: "backend",
  output_kind: "code_change",
  tier_hint: "opus",
  decided_by: "rules",
  ...o,
});
/** A turn inside a running task on `model`. */
const mid = (model: Tier | null, context_tokens = 20_000) => ({ model, new_task: false, context_tokens });
const fresh = { model: null, new_task: true, context_tokens: 0 };
const boundary = (model: Tier, context_tokens = 20_000) => ({ model, new_task: true, context_tokens });

const MIGRATION = { task_type: "migration", risk: "high", tier_hint: "opus" } as const;
const BUG_FIX = { task_type: "bug_fix", tier_hint: "sonnet" } as const;
const DEBUG = { task_type: "debug", tier_hint: "opus" } as const;
const HOUSEKEEPING = { task_type: "housekeeping", output_kind: "document", tier_hint: "haiku" } as const;
const QUESTION = { task_type: "codebase_question", output_kind: "answer", tier_hint: "sonnet" } as const;
const DEVOPS = { task_type: "devops_config", risk: "medium", domain: "infra", tier_hint: "sonnet" } as const;

type Row = [id: string, input: RouteInput, want: object, cfg?: Partial<RouterConfig>];

const ROWS: Row[] = [
  // ---- Rules ----
  ["R1 tier from tier_hint", { classified: cls({ task_type: "quick_edit", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet", effort: "medium", mode: "new_session", delegate_to: null }, ask: false, side: null }],
  ["R1 housekeeping on Haiku at low effort (R12)", { classified: cls({ task_type: "housekeeping", output_kind: "document", tier_hint: "haiku" }), session: fresh },
    { route: { model: "haiku", effort: "low", mode: "new_session" } }],
  ["R2 unsure goes to the default tier", { classified: cls({ ...BUG_FIX, decided_by: "needs_model" }), session: fresh },
    { route: { model: "opus", mode: "new_session" } }],
  ["R2 a Haiku call that decided is trusted", { classified: cls({ ...BUG_FIX, decided_by: "haiku" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["R4 a request is used when allowed and safe", { classified: cls(DEBUG), session: fresh, requested: "sonnet" },
    { route: { model: "sonnet", mode: "new_session" } }],
  ["R5 high-risk change floors at Opus", { classified: cls({ ...BUG_FIX, risk: "high" }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 a migration task floors at Opus even when its risk is not high", { classified: cls({ ...MIGRATION, risk: "medium", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 security-domain command floors at Opus", { classified: cls({ ...BUG_FIX, domain: "security", output_kind: "command" }), session: fresh },
    { route: { model: "opus" } }],
  ["R6 not-allowed tier moves down when nothing above is allowed", { classified: cls(DEBUG), session: fresh },
    { route: { model: "sonnet" }, ask: false }, { allowed_models: ["haiku", "sonnet"] }],
  ["R6 Fable is not a fallback unless asked for", { classified: cls(BUG_FIX), session: fresh },
    { route: { model: "haiku" }, ask: false }, { allowed_models: ["haiku", "fable"] }],
  ["R10 one-off piece is delegated, never a switch", { classified: cls(HOUSEKEEPING), session: mid("sonnet") },
    { route: { model: "haiku", mode: "delegate", delegate_to: "helper" }, session_model: "sonnet", session_effort: "medium" }],
  ["R11 second job on Sonnet that changes files goes to builder", { classified: cls({ second_type: "writing" }), session: fresh },
    { route: { model: "opus" }, side: { model: "sonnet", mode: "delegate", delegate_to: "builder", after_main: true } }],
  ["R11 second job that is an answer goes to scout", { classified: cls({ ...DEBUG, second_type: "concept_question" }), session: fresh },
    { side: { model: "sonnet", delegate_to: "scout" } }],
  ["R11 a review under a requested Fable goes to reviewer", { classified: cls({ second_type: "code_review" }), session: fresh, requested: "fable" },
    { route: { model: "fable" }, side: { model: "opus", delegate_to: "reviewer", after_main: true } }],

  // ---- Edge cases ----
  ["E1 first turn starts a session", { classified: cls(DEBUG), session: fresh },
    { route: { model: "opus", mode: "new_session", switch_cost_estimate: 0 } }],
  ["E2 new task on the same tier stays", { classified: cls(DEBUG), session: boundary("opus") },
    { route: { model: "opus", mode: "stay" } }],
  ["E3 new task on another tier late in a long conversation: new session, no question", { classified: cls(BUG_FIX), session: boundary("opus", 400_000) },
    { route: { model: "sonnet", mode: "new_session" }, ask: false }],
  ["E4 mid-task turn that wants a higher tier raises effort instead", { classified: cls(DEBUG), session: mid("sonnet") },
    { route: { model: "sonnet", effort: "high", mode: "stay" }, ask: false }],
  ["E5 mid-task routine turn lowers effort instead", { classified: cls(BUG_FIX), session: mid("opus") },
    { route: { model: "opus", effort: "low", mode: "stay" } }],
  ["E5 risky work never gets a lower effort", { classified: cls({ ...MIGRATION }), session: mid("fable") },
    { route: { model: "fable", effort: "medium", mode: "stay" } }],
  ["E6 mid-task commit message goes to helper; the session keeps Opus (finding 11)", { classified: cls(HOUSEKEEPING), session: mid("opus", 300_000) },
    { route: { model: "haiku", effort: "low", mode: "delegate", delegate_to: "helper", switch_cost_estimate: 0 }, session_model: "opus", session_effort: "medium", ask: false }],
  ["E7 mid-task codebase question goes to scout", { classified: cls(QUESTION), session: mid("opus") },
    { route: { model: "sonnet", mode: "delegate", delegate_to: "scout" }, session_model: "opus" }],
  ["E8 mid-task risky change on Sonnet switches up", { classified: cls({ ...BUG_FIX, risk: "high", tier_hint: "opus" }), session: mid("sonnet") },
    { route: { model: "opus", mode: "switch" }, ask: false }],
  ["E9 upward switch late in a long conversation asks", { classified: cls({ ...BUG_FIX, risk: "high", tier_hint: "opus" }), session: mid("sonnet", 150_000) },
    { route: { model: "opus", mode: "switch" }, ask: true }],
  ["E10 upward switch early does not ask", { classified: cls(DEBUG), session: mid("sonnet", 5_000), requested: "opus" },
    { route: { model: "opus", mode: "switch" }, ask: false }],
  ["E11 Fable requested mid-task switches and asks when the re-read is large", { classified: cls(DEBUG), session: mid("opus", 150_000), requested: "fable" },
    { route: { model: "fable", mode: "switch", reason: expect.stringContaining("Team plan") }, ask: true }],
  ["E11 later turns of that task stay on Fable", { classified: cls(BUG_FIX), session: mid("fable", 160_000), requested: "fable" },
    { route: { model: "fable", effort: "medium", mode: "stay" }, ask: false }],
  ["E12 Fable requested at a boundary starts a new session", { classified: cls(DEBUG), session: boundary("opus", 150_000), requested: "fable" },
    { route: { model: "fable", mode: "new_session" }, ask: false }],
  ["E13 Fable requested but not allowed is ignored", { classified: cls(DEBUG), session: fresh, requested: "fable" },
    { route: { model: "opus", reason: expect.stringContaining("not allowed") }, ask: false }, { allowed_models: ["haiku", "sonnet", "opus"] }],
  ["E14 a request below the floor loses to it", { classified: cls(MIGRATION), session: fresh, requested: "haiku" },
    { route: { model: "opus", reason: expect.stringContaining("not Haiku") } }],
  ["E15 unsure goes to Opus even for a Haiku hint", { classified: cls({ task_type: "housekeeping", output_kind: "document", tier_hint: "haiku", decided_by: "needs_model" }), session: fresh },
    { route: { model: "opus" } }],
  ["E16 a Sonnet-first policy, unsure, Haiku hint: Sonnet", { classified: cls({ task_type: "housekeeping", output_kind: "document", tier_hint: "haiku", decided_by: "needs_model" }), session: fresh },
    { route: { model: "sonnet" } }, { default_tier: "sonnet" }],
  ["E16 a Sonnet-first policy, unsure, Opus hint: Opus", { classified: cls({ ...DEBUG, decided_by: "needs_model" }), session: fresh },
    { route: { model: "opus" } }, { default_tier: "sonnet" }],
  ["E17 an unrequested Fable hint becomes Opus", { classified: cls({ tier_hint: "fable" }), session: fresh },
    { route: { model: "opus", reason: expect.stringContaining("Fable only on request") } }],
  ["E18 a tier that is not allowed moves up first", { classified: cls(BUG_FIX), session: fresh },
    { route: { model: "opus" }, ask: false }, { allowed_models: ["haiku", "opus"] }],
  ["E19 risky work with only Fable at the floor asks", { classified: cls(MIGRATION), session: fresh },
    { route: { model: "fable" }, ask: true }, { allowed_models: ["sonnet", "fable"] }],
  ["E20 risky work with nothing at the floor asks", { classified: cls(MIGRATION), session: fresh },
    { route: { model: "sonnet", reason: expect.stringContaining("no allowed model at Opus") }, ask: true }, { allowed_models: ["haiku", "sonnet"] }],
  ["E21 session model no longer allowed switches, down without asking", { classified: cls(DEBUG), session: mid("fable", 400_000) },
    { route: { model: "opus", mode: "switch" }, ask: false }, { allowed_models: ["haiku", "sonnet", "opus"] }],
  ["E21 a disallowed session model with risky work names both facts", { classified: cls(MIGRATION), session: mid("opus", 30_000) },
    { route: { model: "sonnet", mode: "switch", reason: expect.stringMatching(/Opus is no longer allowed; no allowed model at Opus or above/) }, ask: true }, { allowed_models: ["haiku", "sonnet"] }],
  ["E22 an answer about a risky topic has no floor", { classified: cls({ task_type: "concept_question", risk: "high", domain: "security", output_kind: "answer", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["E23 side job that needs the result runs after, on helper", { classified: cls({ ...MIGRATION, second_type: "housekeeping" }), session: fresh },
    { route: { model: "opus", mode: "new_session" }, side: { model: "haiku", effort: "low", mode: "delegate", delegate_to: "helper", after_main: true } }],
  ["E24 independent side job runs alongside", { classified: cls({ second_type: "housekeeping" }), session: fresh, side_needs: "nothing" },
    { side: { model: "haiku", delegate_to: "helper", after_main: false } }],
  ["E25 side job that needs the main context stays in one brief", { classified: cls({ ...DEBUG, second_type: "tests" }), session: fresh },
    { route: { model: "opus" }, side: null }],
  ["E25 the pipeline can say a side job needs the context", { classified: cls({ second_type: "housekeeping" }), session: fresh, side_needs: "context" },
    { side: null }],
  ["E26 both jobs on the same tier stay in one brief", { classified: cls({ task_type: "quick_edit", second_type: "ui_change", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet" }, side: null }],
  ["E27 a risky side job is lifted to the main tier: one brief", { classified: cls({ ...MIGRATION, second_type: "devops_config" }), session: fresh },
    { side: null }],
  ["E28 side tier not allowed: helper is pinned to Haiku, so one brief (finding 12)", { classified: cls({ ...MIGRATION, second_type: "housekeeping" }), session: fresh },
    { route: { model: "opus" }, side: null }, { allowed_models: ["sonnet", "opus"] }],
  ["E28 moved up to the main tier: one brief", { classified: cls({ ...BUG_FIX, second_type: "housekeeping" }), session: fresh },
    { route: { model: "sonnet" }, side: null }, { allowed_models: ["sonnet", "opus"] }],
  ["E29 side job on a lower tier never switches the main session", { classified: cls({ ...DEBUG, second_type: "housekeeping" }), session: mid("opus", 300_000) },
    { route: { model: "opus", mode: "stay" }, ask: false, side: { model: "haiku", mode: "delegate", delegate_to: "helper" } }],
  ["E29 side job of a delegated main job goes lower still", { classified: cls({ ...QUESTION, second_type: "housekeeping" }), session: mid("opus") },
    { route: { model: "sonnet", delegate_to: "scout" }, session_model: "opus", side: { model: "haiku", delegate_to: "helper" } }],
  ["E34 context size 0 counts as unknown and asks (finding 16)", { classified: cls(DEBUG), session: mid("sonnet", 0), requested: "fable" },
    { route: { model: "fable", mode: "switch", reason: expect.stringContaining("unknown") }, ask: true }],
  ["E34 context size NaN counts as unknown and asks", { classified: cls(DEBUG), session: mid("sonnet", NaN), requested: "fable" },
    { route: { model: "fable", mode: "switch", reason: expect.not.stringContaining("NaN") }, ask: true }],
  ["E34 a missing context size counts as unknown and asks", { classified: cls(DEBUG), session: { model: "sonnet", new_task: false } as RouteInput["session"], requested: "fable" },
    { route: { model: "fable", mode: "switch" }, ask: true }],
  ["E34 an unknown size on a downward switch does not ask", { classified: cls(DEBUG), session: mid("fable", NaN), requested: "opus" },
    { route: { model: "opus", mode: "switch" }, ask: false }],
  ["E35 high-risk housekeeping on Fable stays: the helper is pinned to Haiku (finding 12)", { classified: cls({ ...HOUSEKEEPING, output_kind: "command", risk: "high" }), session: mid("fable", 50_000) },
    { route: { model: "fable", effort: "medium", mode: "stay", delegate_to: null }, session_model: "fable" }],
  ["E36 a delegated codebase question keeps its writing side job (finding 13)", { classified: cls({ ...QUESTION, second_type: "writing" }), session: mid("opus", 50_000) },
    { route: { model: "sonnet", mode: "delegate", delegate_to: "scout" }, session_model: "opus", session_effort: "medium",
      side: { model: "sonnet", mode: "delegate", delegate_to: "builder", after_main: true } }],
  ["E37 a DevOps change below high risk is not floored (decision A)", { classified: cls(DEVOPS), session: fresh },
    { route: { model: "sonnet" } }],
  ["E37 an infra-domain fix below high risk is not floored", { classified: cls({ ...BUG_FIX, domain: "infra" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["E37 a DevOps change at high risk floors at Opus", { classified: cls({ ...DEVOPS, risk: "high" }), session: fresh },
    { route: { model: "opus" } }],
  ["E38 housekeeping + a security part, first turn: Opus, one brief", { classified: cls({ ...HOUSEKEEPING, second_type: "security" }), session: fresh },
    { route: { model: "opus", mode: "new_session", reason: expect.stringContaining("security part") }, session_model: "opus", side: null }],
  ["E38 housekeeping + a security part on a Haiku session switches up", { classified: cls({ ...HOUSEKEEPING, second_type: "security" }), session: mid("haiku", 30_000) },
    { route: { model: "opus", mode: "switch" }, session_model: "opus", ask: false, side: null }],
  ["E38 codebase question + a migration part on a long Sonnet session asks", { classified: cls({ ...QUESTION, second_type: "migration" }), session: mid("sonnet", 150_000) },
    { route: { model: "opus", mode: "switch", reason: expect.stringContaining("migration part") }, session_model: "opus", ask: true, side: null }],
  ["E38 on an Opus session the main job is not handed to the helper", { classified: cls({ ...HOUSEKEEPING, second_type: "security" }), session: mid("opus", 30_000) },
    { route: { model: "opus", mode: "stay", delegate_to: null }, session_model: "opus", side: null }],
  ["E38 with no allowed model at Opus: the highest allowed, with ask", { classified: cls({ ...QUESTION, second_type: "security" }), session: fresh },
    { route: { model: "sonnet" }, ask: true, side: null }, { allowed_models: ["haiku", "sonnet"] }],
  ["E39 a concept question whose second type is security goes to Opus for the second job", { classified: cls({ task_type: "concept_question", output_kind: "answer", tier_hint: "sonnet", second_type: "security" }), session: fresh },
    { route: { model: "opus", mode: "new_session", reason: expect.stringContaining("security part") }, session_model: "opus", side: null }],
  ["E20 a forced mid-task switch that cannot reach the floor names the gap", { classified: cls({ ...HOUSEKEEPING, second_type: "migration" }), session: mid("haiku", 30_000) },
    { route: { model: "sonnet", mode: "switch", reason: expect.stringContaining("no allowed model at Opus") }, session_model: "sonnet", ask: true, side: null }, { allowed_models: ["haiku", "sonnet"] }],
];

for (const [id, input, want, cfg] of ROWS) {
  test(id, () => {
    const d = route(input, { ...CFG, ...cfg });
    // R6, R12, R13, R14 hold on every decision. Checked first: Bun's toMatchObject writes asymmetric matchers into d.
    const allowed = cfg?.allowed_models ?? ALL;
    for (const r of [d.route, d.side].filter((x) => x !== null)) {
      expect(EFFORT_LEVELS[r.model]).toContain(r.effort);
      expect(r.switch_cost_estimate).toBe(0);
      expect(r.reason).toMatch(/^[^\n]{10,160}$/);
      if (!d.ask) expect(allowed).toContain(r.model);
      expect(r.delegate_to === null).toBe(r.mode !== "delegate");
    }
    if (d.side) expect(d.side.mode).toBe("delegate");
    // Finding 11: the session's model and effort, which the driver gets.
    expect(EFFORT_LEVELS[d.session_model]).toContain(d.session_effort);
    if (d.route.mode === "delegate") expect(d.session_model).toBe(input.session.model!);
    else expect([d.session_model, d.session_effort]).toEqual([d.route.model, d.route.effort]);
    // Finding 12: a delegated job runs on the model its agent file pins.
    for (const r of [d.route, d.side]) if (r?.delegate_to) expect(r.model).toBe(PINS[r.delegate_to]);
    expect(d).toMatchObject(want);
  });
}

// R3: Fable is never chosen unless requested, whatever the hint, policy or allowed list.
test("R3 Fable only when asked", () => {
  for (const tier_hint of ALL)
    for (const decided_by of ["rules", "needs_model"] as const)
      for (const model of [null, ...ALL]) {
        const d = route({ classified: cls({ tier_hint, decided_by }), session: mid(model) }, { ...CFG, default_tier: "fable" });
        if (model !== "fable") expect(d.route.model).not.toBe("fable"); // staying on a session already on Fable is the developer's
      }
});

// E30: an unsupported level falls back to the highest accepted at or below it.
test.each([
  [["low", "medium", "high", "max"], "xhigh", "high"],
  [["medium", "high"], "low", "medium"],
  [["low", "medium", "high", "xhigh", "max"], "max", "max"],
] as const)("E30 fitEffort(%p, %p) is %p", (levels, e, want) => {
  expect(fitEffort([...levels], e)).toBe(want);
});

// E31: every tier has its effort levels listed.
test("E31 every tier lists its effort levels", () => {
  for (const t of ALL) expect(EFFORT_LEVELS[t].length).toBeGreaterThan(0);
});

// E32: Claude Code clamps to an organisation cap silently; Phase 1 never picks above high, on any route.
test("E32 Phase 1 never picks an effort above high", () => {
  const seen = new Set<string>();
  for (const task of [HOUSEKEEPING, QUESTION, BUG_FIX, DEBUG, MIGRATION, DEVOPS])
    for (const second_type of [null, "housekeeping", "writing", "code_review"] as const)
      for (const model of [null, ...ALL])
        for (const new_task of [false, true])
          for (const requested of [null, ...ALL]) {
            const session = { model, new_task, context_tokens: 200_000 };
            const d = route({ classified: cls({ ...task, second_type }), session, requested }, CFG);
            for (const e of [d.route.effort, d.session_effort, d.side?.effort]) if (e) seen.add(e);
          }
  expect([...seen].sort()).toEqual(["high", "low", "medium"]);
});

// E33: one task's turns on one session; the model moves at most once, and only up (the risk floor).
test("E33 no flip-flopping within a task", () => {
  const turns: Partial<RouteInput["classified"]>[] = [BUG_FIX, DEBUG, HOUSEKEEPING, QUESTION, { ...BUG_FIX, risk: "high", tier_hint: "opus" }, BUG_FIX, DEBUG, HOUSEKEEPING, BUG_FIX];
  let model: Tier = "sonnet";
  const moves: string[] = [];
  for (const t of turns) {
    const d = route({ classified: cls(t), session: mid(model, 50_000) }, CFG);
    if (d.session_model !== model) moves.push(`${model}->${d.session_model}`);
    model = d.session_model;
  }
  expect(moves).toEqual(["sonnet->opus"]);
});

// E38: a security or migration second job lifts the session to Opus whatever the main type, and the main job is not
// delegated below it.
test("E38 every main type with a security or migration second job runs on Opus", () => {
  const types = Object.keys(RULES.types).filter((t) => !t.startsWith("_")) as TaskType[];
  let n = 0;
  for (const task_type of types)
    for (const second_type of ["security", "migration"] as const) {
      if (task_type === second_type) continue;
      const { tier, output } = RULES.types[task_type];
      for (const risk of ["low", "high"] as const)
        for (const session of [fresh, mid("haiku", 30_000), mid("sonnet", 30_000)]) {
          const d = route({ classified: cls({ task_type, second_type, risk, tier_hint: tier, output_kind: output }), session }, CFG);
          expect([task_type, second_type, session.model, d.session_model, d.route.mode, d.side]).toEqual([
            task_type, second_type, session.model, "opus", session.model ? "switch" : "new_session", null,
          ]);
          n++;
        }
    }
  expect(n).toBe(228); // 19 + 19 pairs x 2 risks x 3 sessions
});

// Finding 12: PINS must match the model each agent file pins.
test("PINS match claude/agents/*.md", async () => {
  for (const [agent, tier] of Object.entries(PINS)) {
    const text = await Bun.file(`${import.meta.dir}/../../claude/agents/${agent}.md`).text();
    expect(text.match(/^model:\s*(\S+)\s*$/m)?.[1]).toBe(tier);
  }
});

// Finding 15 and 17: the pipeline reads the policy at run time; any valid policy passes, whatever it chooses.
test("config/enhancer.toml [routing] parses", async () => {
  const toml = Bun.TOML.parse(await Bun.file(`${import.meta.dir}/../../config/enhancer.toml`).text()) as { routing?: unknown };
  expect(() => parseConfig(toml.routing)).not.toThrow();
});

test.each([
  [{ allowed_models: [], default_tier: "opus", ask_above_tokens: 1 }, "allowed_models"],
  [{ allowed_models: ["gpt"], default_tier: "opus", ask_above_tokens: 1 }, "allowed_models"],
  [{ allowed_models: ["opus"], default_tier: "big", ask_above_tokens: 1 }, "default_tier"],
  [{ allowed_models: ["opus"], default_tier: "opus", ask_above_tokens: -1 }, "ask_above_tokens"],
  [undefined, "allowed_models"],
])("bad [routing] is rejected: %p", (raw, field) => {
  expect(() => parseConfig(raw)).toThrow(field);
});
