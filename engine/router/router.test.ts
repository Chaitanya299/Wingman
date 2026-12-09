// engine/router/router.test.ts: one row per rule (R) and per edge case (E) in README.md.
import { expect, test } from "bun:test";
import type { Relation, TaskType, Tier } from "../types.ts";
import { RULES } from "../classifier/index.ts";
import { EFFORT_LEVELS, fitEffort, parseConfig, PINS, route, type RouteInput, type RouterConfig } from "./index.ts";

const ALL: Tier[] = ["haiku", "sonnet", "opus", "fable"];
const CFG: RouterConfig = { allowed_models: ALL, default_tier: "opus", ask_above_tokens: 100_000 };

type Classified = RouteInput["classified"];
const cls = (o: Partial<Classified> = {}): Classified => ({
  workflow: "change",
  task_type: "feature",
  second_job: null,
  risk_high: false,
  domain: "backend",
  output_kind: "code_change",
  tier_hint: "opus",
  ...o,
});
/** A second job; v1's default (after the main job) unless a relation is given. */
const job = (task_type: TaskType, relation: Relation = "after_main") => ({ second_job: { task_type, relation } });
/** A turn inside a running task on `model`. */
const mid = (model: Tier | null, context_tokens = 20_000) => ({ model, new_task: false, context_tokens });
const fresh = { model: null, new_task: true, context_tokens: 0 };
const boundary = (model: Tier, context_tokens = 20_000) => ({ model, new_task: true, context_tokens });

const MIGRATION = { task_type: "migration", risk_high: true, tier_hint: "opus" } as const;
const BUG_FIX = { task_type: "bug_fix", tier_hint: "sonnet" } as const;
const DEBUG = { task_type: "debug", workflow: "diagnose", tier_hint: "opus" } as const;
const HOUSEKEEPING = { task_type: "housekeeping", workflow: "write", output_kind: "document", tier_hint: "haiku" } as const;
const QUESTION = { task_type: "codebase_question", workflow: "question", output_kind: "answer", tier_hint: "sonnet" } as const;
const DEVOPS = { task_type: "devops_config", domain: "infra", tier_hint: "sonnet" } as const;
/** v2 today: no reliable types yet, so task_type is null and the tier is the workflow's. */
const CHANGE = { workflow: "change", task_type: null, tier_hint: "sonnet" } as const;
const ASK = { workflow: "question", task_type: null, output_kind: "answer", tier_hint: "sonnet" } as const;

type Row = [id: string, input: RouteInput, want: object, cfg?: Partial<RouterConfig>];

const ROWS: Row[] = [
  // ---- Rules ----
  ["R1 tier from tier_hint", { classified: cls({ task_type: "quick_edit", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet", effort: "medium", mode: "new_session", delegate_to: null }, ask: false, side: null }],
  ["R1 housekeeping on Haiku at low effort (R12)", { classified: cls(HOUSEKEEPING), session: fresh },
    { route: { model: "haiku", effort: "low", mode: "new_session" } }],
  ["R1 no type: the workflow's tier, and the reason names the workflow", { classified: cls(CHANGE), session: fresh },
    { route: { model: "sonnet", mode: "new_session", reason: expect.stringContaining("change task") } }],
  ["R2 tier_hint is taken as given", { classified: cls(BUG_FIX), session: fresh },
    { route: { model: "sonnet" } }],
  ["R2 the router does not read default_tier", { classified: cls(HOUSEKEEPING), session: fresh },
    { route: { model: "haiku" } }, { default_tier: "sonnet" }],
  ["R4 a request is used when allowed and safe", { classified: cls(DEBUG), session: fresh, requested: "sonnet" },
    { route: { model: "sonnet", mode: "new_session" } }],
  ["R5 high-risk change floors at Opus", { classified: cls({ ...BUG_FIX, risk_high: true }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 floor from risk_high alone (no type)", { classified: cls({ ...CHANGE, risk_high: true }), session: fresh },
    { route: { model: "opus", reason: expect.stringContaining("risky change") } }],
  ["R5 floor from a risky type alone (a migration, risk_high false)", { classified: cls({ ...MIGRATION, risk_high: false, tier_hint: "sonnet" }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 floor from the security domain alone (no type)", { classified: cls({ ...CHANGE, domain: "security" }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 security-domain command floors at Opus", { classified: cls({ ...BUG_FIX, domain: "security", output_kind: "command" }), session: fresh },
    { route: { model: "opus" } }],
  ["R5 none of the three: no floor", { classified: cls(CHANGE), session: fresh },
    { route: { model: "sonnet" } }],
  ["R6 not-allowed tier moves down when nothing above is allowed", { classified: cls(DEBUG), session: fresh },
    { route: { model: "sonnet" }, ask: false }, { allowed_models: ["haiku", "sonnet"] }],
  ["R6 Fable is not a fallback unless asked for", { classified: cls(BUG_FIX), session: fresh },
    { route: { model: "haiku" }, ask: false }, { allowed_models: ["haiku", "fable"] }],
  ["R10 one-off piece is delegated, never a switch", { classified: cls(HOUSEKEEPING), session: mid("sonnet") },
    { route: { model: "haiku", mode: "delegate", delegate_to: "helper" }, session_model: "sonnet", session_effort: "medium" }],
  ["R10 no type: no delegation; the turn stays and names its workflow", { classified: cls(ASK), session: mid("opus") },
    { route: { model: "opus", effort: "low", mode: "stay", delegate_to: null, reason: expect.stringContaining("question task") }, session_model: "opus" }],
  ["R10 no type, Haiku hint on a Sonnet session: stays, no helper", { classified: cls({ ...CHANGE, workflow: "write", output_kind: "document", tier_hint: "haiku" }), session: mid("sonnet") },
    { route: { model: "sonnet", mode: "stay", delegate_to: null, reason: expect.stringContaining("write task") } }],
  ["R11 second job on Sonnet that changes files goes to builder", { classified: cls(job("writing")), session: fresh },
    { route: { model: "opus" }, side: { model: "sonnet", mode: "delegate", delegate_to: "builder", after_main: true } }],
  ["R11 second job that is an answer goes to scout", { classified: cls({ ...DEBUG, ...job("concept_question") }), session: fresh },
    { side: { model: "sonnet", delegate_to: "scout" } }],
  ["R11 a review under a requested Fable goes to reviewer", { classified: cls(job("code_review")), session: fresh, requested: "fable" },
    { route: { model: "fable" }, side: { model: "opus", delegate_to: "reviewer", after_main: true } }],
  ["R11 relation after_main: the side job needs the result, so it runs after", { classified: cls(job("housekeeping", "after_main")), session: fresh },
    { side: { model: "haiku", delegate_to: "helper", after_main: true, reason: expect.stringContaining("after the main job") } }],
  ["R11 relation independent: the side job needs nothing, so it runs alongside", { classified: cls(job("housekeeping", "independent")), session: fresh },
    { side: { model: "haiku", delegate_to: "helper", after_main: false, reason: expect.stringContaining("alongside") } }],
  ["R11 relation same_brief: the side job needs the context, so one brief", { classified: cls(job("housekeeping", "same_brief")), session: fresh },
    { route: { model: "opus" }, side: null }],
  ["R11 no second_job: no side job", { classified: cls(), session: fresh },
    { side: null }],
  ["R11 a side job splits when the main job has no type", { classified: cls({ ...CHANGE, tier_hint: "opus", ...job("housekeeping") }), session: fresh },
    { route: { model: "opus", delegate_to: null }, side: { model: "haiku", delegate_to: "helper", after_main: true } }],
  // words_only (round 2, finding 3): the words go alone, so no delegation and no side route; every floor stays.
  ["R5 words_only keeps a security type's floor; a requested Sonnet is refused", { classified: cls({ task_type: "security", workflow: "diagnose", tier_hint: "sonnet" }), session: fresh, requested: "sonnet", words_only: true },
    { route: { model: "opus", reason: expect.stringContaining("not Sonnet") }, side: null }],
  ["R5 words_only keeps the floor mid-task, as keepModel asks (a requested Sonnet session switches up)", { classified: cls({ task_type: "security", workflow: "diagnose", tier_hint: "sonnet" }), session: mid("sonnet"), requested: "sonnet", words_only: true },
    { route: { model: "opus", mode: "switch" }, session_model: "opus" }],
  ["R5 words_only keeps a migration type's floor", { classified: cls({ ...MIGRATION, risk_high: false, tier_hint: "sonnet" }), session: fresh, requested: "sonnet", words_only: true },
    { route: { model: "opus", reason: expect.stringContaining("not Sonnet") } }],
  ["R5 words_only keeps a question's security second job floor (E39)", { classified: cls({ ...QUESTION, ...job("security") }), session: fresh, requested: "sonnet", words_only: true },
    { route: { model: "opus", reason: expect.stringContaining("security part") }, side: null }],
  ["R5 words_only keeps a question's migration second job floor mid-task (E38)", { classified: cls({ ...ASK, ...job("migration", "independent") }), session: mid("sonnet"), requested: "sonnet", words_only: true },
    { route: { model: "opus", mode: "switch", reason: expect.stringContaining("migration part") }, side: null }],
  ["R10 words_only: a one-off housekeeping turn stays under R8", { classified: cls(HOUSEKEEPING), session: mid("opus"), words_only: true },
    { route: { model: "opus", effort: "low", mode: "stay", delegate_to: null, reason: expect.stringContaining("housekeeping task wants Haiku") }, session_model: "opus" }],
  ["R10 words_only: a codebase question is not sent to scout", { classified: cls(QUESTION), session: mid("opus"), words_only: true },
    { route: { model: "opus", effort: "low", mode: "stay", delegate_to: null } }],
  ["R11 words_only: an after_main second job gets no side route", { classified: cls({ ...MIGRATION, ...job("housekeeping") }), session: fresh, words_only: true },
    { route: { model: "opus" }, side: null }],
  ["R11 words_only: an independent second job gets no side route", { classified: cls(job("housekeeping", "independent")), session: mid("opus"), words_only: true },
    { route: { model: "opus", mode: "stay" }, side: null }],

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
  ["E8 mid-task risky change on Sonnet switches up", { classified: cls({ ...BUG_FIX, risk_high: true, tier_hint: "opus" }), session: mid("sonnet") },
    { route: { model: "opus", mode: "switch" }, ask: false }],
  ["E9 upward switch late in a long conversation asks", { classified: cls({ ...BUG_FIX, risk_high: true, tier_hint: "opus" }), session: mid("sonnet", 150_000) },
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
  ["E15 unsure mid-task: the session's model as tier_hint, so it stays", { classified: cls({ ...CHANGE, tier_hint: "opus" }), session: mid("opus", 200_000) },
    { route: { model: "opus", effort: "medium", mode: "stay", reason: expect.stringContaining("change task") }, ask: false }],
  ["E15 unsure mid-task on a risky change below the floor still switches up", { classified: cls({ ...CHANGE, risk_high: true }), session: mid("sonnet") },
    { route: { model: "opus", mode: "switch" } }],
  ["E16 unsure first turn: default_tier as tier_hint, followed as given", { classified: cls({ ...CHANGE, tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet", mode: "new_session" } }, { default_tier: "sonnet" }],
  ["E17 an unrequested Fable hint becomes Opus", { classified: cls({ tier_hint: "fable" }), session: fresh },
    { route: { model: "opus", reason: expect.stringContaining("Fable only on request") } }],
  ["E18 a tier that is not allowed moves up first", { classified: cls(BUG_FIX), session: fresh },
    { route: { model: "opus" }, ask: false }, { allowed_models: ["haiku", "opus"] }],
  ["E19 risky work with only Fable at the floor asks", { classified: cls(MIGRATION), session: fresh },
    { route: { model: "fable" }, ask: true }, { allowed_models: ["sonnet", "fable"] }],
  ["E20 risky work with nothing at the floor asks", { classified: cls(MIGRATION), session: fresh },
    { route: { model: "sonnet", reason: expect.stringContaining("no allowed model at Opus") }, ask: true }, { allowed_models: ["haiku", "sonnet"] }],
  ["E20 a forced mid-task switch that cannot reach the floor names the gap", { classified: cls({ ...HOUSEKEEPING, ...job("migration") }), session: mid("haiku", 30_000) },
    { route: { model: "sonnet", mode: "switch", reason: expect.stringContaining("no allowed model at Opus") }, session_model: "sonnet", ask: true, side: null }, { allowed_models: ["haiku", "sonnet"] }],
  ["E21 session model no longer allowed switches, down without asking", { classified: cls(DEBUG), session: mid("fable", 400_000) },
    { route: { model: "opus", mode: "switch" }, ask: false }, { allowed_models: ["haiku", "sonnet", "opus"] }],
  ["E21 a disallowed session model with risky work names both facts", { classified: cls(MIGRATION), session: mid("opus", 30_000) },
    { route: { model: "sonnet", mode: "switch", reason: expect.stringMatching(/Opus is no longer allowed; no allowed model at Opus or above/) }, ask: true }, { allowed_models: ["haiku", "sonnet"] }],
  ["E22 an answer about a risky topic has no floor", { classified: cls({ task_type: "concept_question", workflow: "question", risk_high: true, domain: "security", output_kind: "answer", tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["E22 the same with no type", { classified: cls({ ...ASK, risk_high: true, domain: "security" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["E23 side job that needs the result runs after, on helper", { classified: cls({ ...MIGRATION, ...job("housekeeping") }), session: fresh },
    { route: { model: "opus", mode: "new_session" }, side: { model: "haiku", effort: "low", mode: "delegate", delegate_to: "helper", after_main: true } }],
  ["E24 independent side job runs alongside", { classified: cls(job("housekeeping", "independent")), session: fresh },
    { side: { model: "haiku", delegate_to: "helper", after_main: false } }],
  ["E25 side job that needs the main context stays in one brief", { classified: cls({ ...DEBUG, ...job("tests", "same_brief") }), session: fresh },
    { route: { model: "opus" }, side: null }],
  ["E25 a tests job the classifier marks after_main goes to builder", { classified: cls({ ...DEBUG, ...job("tests") }), session: fresh },
    { side: { model: "sonnet", delegate_to: "builder", after_main: true } }],
  ["E26 both jobs on the same tier stay in one brief", { classified: cls({ task_type: "quick_edit", ...job("ui_change"), tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet" }, side: null }],
  ["E27 a risky side job is lifted to the main tier: one brief", { classified: cls({ ...MIGRATION, ...job("devops_config") }), session: fresh },
    { side: null }],
  ["E28 side tier not allowed: helper is pinned to Haiku, so one brief (finding 12)", { classified: cls({ ...MIGRATION, ...job("housekeeping") }), session: fresh },
    { route: { model: "opus" }, side: null }, { allowed_models: ["sonnet", "opus"] }],
  ["E28 moved up to the main tier: one brief", { classified: cls({ ...BUG_FIX, ...job("housekeeping") }), session: fresh },
    { route: { model: "sonnet" }, side: null }, { allowed_models: ["sonnet", "opus"] }],
  ["E29 side job on a lower tier never switches the main session", { classified: cls({ ...DEBUG, ...job("housekeeping") }), session: mid("opus", 300_000) },
    { route: { model: "opus", mode: "stay" }, ask: false, side: { model: "haiku", mode: "delegate", delegate_to: "helper" } }],
  ["E29 side job of a delegated main job goes lower still", { classified: cls({ ...QUESTION, ...job("housekeeping") }), session: mid("opus") },
    { route: { model: "sonnet", delegate_to: "scout" }, session_model: "opus", side: { model: "haiku", delegate_to: "helper" } }],
  ["E34 context size 0 counts as unknown and asks (finding 16)", { classified: cls(DEBUG), session: mid("sonnet", 0), requested: "fable" },
    { route: { model: "fable", mode: "switch", reason: expect.stringContaining("unknown") }, ask: true }],
  ["E34 context size NaN counts as unknown and asks", { classified: cls(DEBUG), session: mid("sonnet", NaN), requested: "fable" },
    { route: { model: "fable", mode: "switch", reason: expect.not.stringContaining("NaN") }, ask: true }],
  ["E34 a missing context size counts as unknown and asks", { classified: cls(DEBUG), session: { model: "sonnet", new_task: false } as RouteInput["session"], requested: "fable" },
    { route: { model: "fable", mode: "switch" }, ask: true }],
  ["E34 an unknown size on a downward switch does not ask", { classified: cls(DEBUG), session: mid("fable", NaN), requested: "opus" },
    { route: { model: "opus", mode: "switch" }, ask: false }],
  ["E35 high-risk housekeeping on Fable stays: the helper is pinned to Haiku (finding 12)", { classified: cls({ ...HOUSEKEEPING, output_kind: "command", risk_high: true }), session: mid("fable", 50_000) },
    { route: { model: "fable", effort: "medium", mode: "stay", delegate_to: null }, session_model: "fable" }],
  ["E36 a delegated codebase question keeps its writing side job (finding 13)", { classified: cls({ ...QUESTION, ...job("writing") }), session: mid("opus", 50_000) },
    { route: { model: "sonnet", mode: "delegate", delegate_to: "scout" }, session_model: "opus", session_effort: "medium",
      side: { model: "sonnet", mode: "delegate", delegate_to: "builder", after_main: true } }],
  ["E37 a DevOps change below high risk is not floored (decision A)", { classified: cls(DEVOPS), session: fresh },
    { route: { model: "sonnet" } }],
  ["E37 an infra-domain fix below high risk is not floored", { classified: cls({ ...BUG_FIX, domain: "infra" }), session: fresh },
    { route: { model: "sonnet" } }],
  ["E37 a DevOps change at high risk floors at Opus", { classified: cls({ ...DEVOPS, risk_high: true }), session: fresh },
    { route: { model: "opus" } }],
  ["E38 housekeeping + a security part, first turn: Opus, one brief", { classified: cls({ ...HOUSEKEEPING, ...job("security") }), session: fresh },
    { route: { model: "opus", mode: "new_session", reason: expect.stringContaining("security part") }, session_model: "opus", side: null }],
  ["E38 housekeeping + a security part on a Haiku session switches up", { classified: cls({ ...HOUSEKEEPING, ...job("security") }), session: mid("haiku", 30_000) },
    { route: { model: "opus", mode: "switch" }, session_model: "opus", ask: false, side: null }],
  ["E38 codebase question + a migration part on a long Sonnet session asks", { classified: cls({ ...QUESTION, ...job("migration") }), session: mid("sonnet", 150_000) },
    { route: { model: "opus", mode: "switch", reason: expect.stringContaining("migration part") }, session_model: "opus", ask: true, side: null }],
  ["E38 on an Opus session the main job is not handed to the helper", { classified: cls({ ...HOUSEKEEPING, ...job("security") }), session: mid("opus", 30_000) },
    { route: { model: "opus", mode: "stay", delegate_to: null }, session_model: "opus", side: null }],
  ["E38 with no allowed model at Opus: the highest allowed, with ask", { classified: cls({ ...QUESTION, ...job("security") }), session: fresh },
    { route: { model: "sonnet" }, ask: true, side: null }, { allowed_models: ["haiku", "sonnet"] }],
  ["E39 a concept question whose second type is security goes to Opus for the second job", { classified: cls({ task_type: "concept_question", workflow: "question", output_kind: "answer", tier_hint: "sonnet", ...job("security") }), session: fresh },
    { route: { model: "opus", mode: "new_session", reason: expect.stringContaining("security part") }, session_model: "opus", side: null }],
  ["E39 the same with no main type", { classified: cls({ ...ASK, ...job("security", "independent") }), session: fresh },
    { route: { model: "opus", reason: expect.stringContaining("security part") }, side: null }],
  ["E40 no type mid-task, wants a higher tier: effort up, the reason names the workflow", { classified: cls({ ...CHANGE, workflow: "diagnose", tier_hint: "opus" }), session: mid("sonnet") },
    { route: { model: "sonnet", effort: "high", mode: "stay", reason: expect.stringContaining("diagnose task") } }],
  ["E40 a two-word workflow reads as words", { classified: cls({ ...CHANGE, workflow: "decide_plan", output_kind: "plan", tier_hint: "opus" }), session: fresh },
    { route: { model: "opus", reason: expect.stringContaining("decide plan task") } }],
  ["E41 an unknown workflow counts as no type: no delegation", { classified: cls({ ...HOUSEKEEPING, workflow: "unknown" }), session: mid("opus") },
    { route: { model: "opus", mode: "stay", delegate_to: null, reason: expect.stringContaining("unknown task") } }],
  ["E41 an unknown workflow counts as no type: no floor from the type", { classified: cls({ ...MIGRATION, workflow: "unknown", risk_high: false, tier_hint: "sonnet" }), session: fresh },
    { route: { model: "sonnet" } }],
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
    // C2-4d: with no main type, the main job is never delegated.
    if (input.classified.task_type === null || input.classified.workflow === "unknown" || input.words_only)
      expect(d.route.delegate_to).toBeNull();
    if (input.words_only) expect(d.side).toBeNull();
    expect(d).toMatchObject(want);
  });
}

// Round 2, finding 3: words_only false (or missing) is today's router, byte for byte, on every row.
test("words_only false gives identical decisions on every row", () => {
  for (const [, input, , cfg] of ROWS) {
    const c = { ...CFG, ...cfg };
    expect(route({ ...input, words_only: false }, c)).toEqual(route({ ...input, words_only: undefined }, c));
  }
});

// words_only true changes only R10 and R11: no delegate, no side route; the model, the floor and ask are unchanged.
test("words_only true changes nothing but delegation and the side route", () => {
  let delegated = 0;
  for (const [, input, , cfg] of ROWS) {
    const c = { ...CFG, ...cfg };
    const a = route({ ...input, words_only: undefined }, c);
    const b = route({ ...input, words_only: true }, c);
    expect([b.route.delegate_to, b.side, b.session_model, b.ask]).toEqual([null, null, a.session_model, a.ask]);
    if (a.route.mode !== "delegate") expect(b.route).toEqual(a.route);
    else {
      delegated++;
      expect([b.route.mode, b.route.model]).toEqual(["stay", a.session_model]); // R8, as for a typeless job
    }
  }
  expect(delegated).toBeGreaterThan(0);
});

// R3: Fable is never chosen unless requested, whatever the hint, type, policy or allowed list.
test("R3 Fable only when asked", () => {
  for (const tier_hint of ALL)
    for (const task_type of [null, "feature"] as const)
      for (const model of [null, ...ALL]) {
        const d = route({ classified: cls({ tier_hint, task_type }), session: mid(model) }, { ...CFG, default_tier: "fable" });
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
  const seconds = [{ second_job: null }, job("housekeeping"), job("writing"), job("code_review"), job("housekeeping", "independent"), job("tests", "same_brief")];
  for (const task of [HOUSEKEEPING, QUESTION, BUG_FIX, DEBUG, MIGRATION, DEVOPS, CHANGE, ASK])
    for (const second of seconds)
      for (const model of [null, ...ALL])
        for (const new_task of [false, true])
          for (const requested of [null, ...ALL]) {
            const session = { model, new_task, context_tokens: 200_000 };
            const d = route({ classified: cls({ ...task, ...second }), session, requested }, CFG);
            for (const e of [d.route.effort, d.session_effort, d.side?.effort]) if (e) seen.add(e);
          }
  expect([...seen].sort()).toEqual(["high", "low", "medium"]);
});

// E33: one task's turns on one session; the model moves at most once, and only up (the risk floor).
test("E33 no flip-flopping within a task", () => {
  const turns: Partial<Classified>[] = [BUG_FIX, DEBUG, HOUSEKEEPING, QUESTION, CHANGE, { ...BUG_FIX, risk_high: true, tier_hint: "opus" }, BUG_FIX, DEBUG, HOUSEKEEPING, ASK, BUG_FIX];
  let model: Tier = "sonnet";
  const moves: string[] = [];
  for (const t of turns) {
    const d = route({ classified: cls(t), session: mid(model, 50_000) }, CFG);
    if (d.session_model !== model) moves.push(`${model}->${d.session_model}`);
    model = d.session_model;
  }
  expect(moves).toEqual(["sonnet->opus"]);
});

// E38: a security or migration second job lifts the session to Opus whatever the main type (or none) and whatever its
// relation, and the main job is not delegated below it.
test("E38 every main type with a security or migration second job runs on Opus", () => {
  const types = Object.keys(RULES.types).filter((t) => !t.startsWith("_")) as TaskType[];
  const mains: Partial<Classified>[] = [
    ...types.map((t) => ({ task_type: t, tier_hint: RULES.types[t].tier, output_kind: RULES.types[t].output })),
    ASK,
  ];
  let n = 0;
  for (const main of mains)
    for (const second of ["security", "migration"] as const) {
      if (main.task_type === second) continue;
      for (const risk_high of [false, true])
        for (const relation of ["after_main", "independent", "same_brief"] as const)
          for (const session of [fresh, mid("haiku", 30_000), mid("sonnet", 30_000)]) {
            const d = route({ classified: cls({ ...main, risk_high, ...job(second, relation) }), session }, CFG);
            expect([main.task_type, second, relation, session.model, d.session_model, d.route.mode, d.side]).toEqual([
              main.task_type, second, relation, session.model, "opus", session.model ? "switch" : "new_session", null,
            ]);
            n++;
          }
    }
  expect(n).toBe(756); // (20 + 20 type pairs + 2 for no type) x 2 risks x 3 relations x 3 sessions
});

// ADR-0012: progress reads the same rules.json values as codebase_question but is never delegated (R10, R11), so it
// routes like codebase_question with delegation off (words_only, which changes nothing else), as main or second job.
test("progress routes like codebase_question", () => {
  let [mainDelegated, sideDelegated] = [0, 0];
  const as = (t: TaskType, main: boolean): Partial<Classified> => {
    const { tier, output } = RULES.types[t];
    return main ? { workflow: "question", task_type: t, tier_hint: tier, output_kind: output } : { ...BUG_FIX, ...job(t) };
  };
  for (const main of [true, false])
    for (const session of [fresh, ...ALL.map((m) => mid(m)), boundary("sonnet")])
      for (const requested of [null, ...ALL])
        for (const words_only of [false, true]) {
          const r = (t: TaskType, w: boolean) => route({ classified: cls(as(t, main)), session, requested, words_only: w }, CFG);
          const p = r("progress", words_only);
          const q = r("codebase_question", words_only);
          expect([p.route.delegate_to, p.side]).toEqual([null, null]); // never delegated, as either job
          if (q.route.delegate_to) mainDelegated++;
          if (q.side) sideDelegated++;
          expect(JSON.stringify(p).replaceAll("progress", "codebase question")).toBe(JSON.stringify(r("codebase_question", true)));
        }
  expect(Math.min(mainDelegated, sideDelegated)).toBeGreaterThan(0); // codebase_question does delegate as both jobs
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
