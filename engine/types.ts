// engine/types.ts: Wingman's shared types. Only the lead changes this file.
// Sources: classifier output in docs/sprint4/plan/06-classifier-and-frameworks.md, data contracts in
// docs/sprint4/plan/09-integration.md, Claude Code field names in docs/sprint4/verified-flags.md (2.1.332).
// Engine contracts are snake_case, like the plan's JSON; Claude Code's own objects keep its casing.

// ---- Claude Code ----

/** `--model` aliases Wingman routes between (verified-flags row 1). */
export type Tier = "haiku" | "sonnet" | "opus" | "fable";

/** `--effort` levels. Which ones a model accepts depends on the model, so the router checks. */
// ponytail: `ultracode` (v2.1.203+) left out; add it if the router ever picks it.
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** `--permission-mode` values Wingman may pass. `bypassPermissions` is left out on purpose: never bypass. */
export type PermissionMode = "default" | "acceptEdits" | "plan" | "auto" | "dontAsk";

/** `usage` in the JSON result: raw API counts, snake_case. Undercounts once subagents nest. */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens: number;
  cache_read_input_tokens: number;
  cache_creation?: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number };
}

/** One entry of `modelUsage`, keyed by model name; camelCase. Counts subagents. */
export interface ModelUsage {
  inputTokens: number;
  outputTokens: number;
  thinkingTokens?: number;
  cacheReadInputTokens: number;
  cacheCreationInputTokens: number;
  cacheCreationEphemeral5mInputTokens?: number;
  cacheCreationEphemeral1hInputTokens?: number;
  webSearchRequests: number;
  costUSD: number;
  contextWindow: number;
  maxOutputTokens: number;
}

/** A tool call the run denied. Shape from the Agent SDK type; not yet seen in a real CLI result. */
export interface PermissionDenial {
  tool_name: string;
  tool_use_id: string;
  tool_input: Record<string, unknown>;
}

/**
 * What `claude -p --output-format json` prints (verified-flags row 2), also the last `stream-json` event.
 * The field list comes from the Agent SDK result type; the P1-3 smoke run (2026-12-05, 2.1.332) parsed
 * session_id, total_cost_usd, modelUsage and permission_denials from a real result.
 */
export interface ClaudeJsonResult {
  type: "result";
  subtype:
    | "success"
    | "error_max_turns"
    | "error_during_execution"
    | "error_max_budget_usd"
    | "error_max_structured_output_retries";
  session_id: string;
  uuid?: string;
  is_error: boolean;
  /** The answer; absent on the error subtypes. */
  result?: string;
  num_turns: number;
  duration_ms: number;
  duration_api_ms: number;
  stop_reason?: string | null;
  /** On `--resume` this is the whole session's total, earlier runs included. A client-side estimate. */
  total_cost_usd: number;
  usage: Usage;
  modelUsage: Record<string, ModelUsage>;
  permission_denials: PermissionDenial[];
  terminal_reason?: string;
}

// ---- Driver contract (plan/09, Data contracts) ----

/** `wingman` to driver: one turn. */
export interface TurnRequest {
  prompt: string;
  /** null on a task's first turn (no `--resume`). */
  session_id: string | null;
  model: Tier;
  effort: Effort;
  permission_mode: PermissionMode;
  /** `--allowedTools` entries, e.g. `Bash(npm test *)`. */
  allowed_tools: string[];
  /** `--disallowedTools` entries, e.g. `Bash(rtk git diff * --output*)`; a deny rule wins over an allow rule. Missing means none. */
  disallowed_tools?: string[];
  max_budget_usd: number;
}

/** Driver to `wingman`: a finished turn. */
export interface TurnResult {
  text: string;
  session_id: string;
  /** This turn only: `total_cost_usd` minus the previous turn's total. */
  turn_cost_usd: number;
  /** The session so far, as Claude Code reports it. */
  total_cost_usd: number;
  /**
   * Per model, cache read and write included (`cacheReadInputTokens`, `cacheCreationInputTokens`).
   * Session-wide on `--resume`, like `total_cost_usd` (seen in the P1-3 smoke run): a turn's own figures
   * are this minus the previous turn's, per model.
   */
  model_usage: Record<string, ModelUsage>;
  /** Non-empty means a tool was denied; `wingman` offers to rerun with it allowed. */
  permission_denials: PermissionDenial[];
  /** From starting the process to its first event. */
  startup_ms: number;
  duration_ms: number;
}

/** Why a turn did not finish. The driver returns one of these; it never throws into the loop. */
export type TurnFailure =
  | { kind: "process"; exit_code: number | null; stderr: string }
  | { kind: "timeout"; after_ms: number }
  | { kind: "budget"; result: ClaudeJsonResult }
  | { kind: "run_error"; result: ClaudeJsonResult };

export type TurnOutcome = { ok: true; turn: TurnResult } | { ok: false; error: TurnFailure };

// ---- Classifier (ADR-0010: facts from rules, meaning from one model call, a pure function decides) ----

/** The six workflows (ADR-0010). Each one sets the rewrite policy, the routing defaults and which questions may be asked. */
export type Workflow = "change" | "diagnose" | "question" | "decide_plan" | "review" | "write";

/** The 20 task types in plan/06's table, in its order, then `progress` (ADR-0011). A type refines routing and the template
 *  only where it is measured reliable (ADR-0010). */
export type TaskType =
  | "quick_edit"
  | "bug_fix"
  | "debug"
  | "performance"
  | "security"
  | "feature"
  | "ui_change"
  | "api_integration"
  | "refactor"
  | "migration"
  | "tests"
  | "codebase_question"
  | "concept_question"
  | "design_decision"
  | "planning"
  | "code_review"
  | "writing"
  | "data_script"
  | "devops_config"
  | "housekeeping"
  | "progress";

export type Framework = "RTF" | "RISEN" | "CRISPE" | "CO-STAR" | "Investigate" | "Spec" | "Teach" | "Plan";

/**
 * Brief changes from plan/06's axis rules, the only names the classifier emits and the rewriter reads.
 * Rule 1 vague: interview for large work (the one question itself is `ClassifierResult.ask`). Rule 2 risk high: guardrails, plan_before_edit,
 * reviewer_pass. Rule 3 size large: plan_step, subagents. Rule 4 context: scout_first (whole repo),
 * docs_lookup (outside docs). Rule 6 hard reasoning: hypotheses_first. Rule 5 (example file) comes from the
 * pipeline's input and rule 7 (role line) from `domain`, so neither is a modifier. Per-type wording lives in
 * the framework templates, not here.
 */
export type Modifier =
  | "interview"
  | "guardrails"
  | "plan_before_edit"
  | "reviewer_pass"
  | "plan_step"
  | "subagents"
  | "scout_first"
  | "docs_lookup"
  | "hypotheses_first";

/** What the one question may be about. `value`: something only the developer knows, such as a separator, a threshold or
 *  a currency (sprint 3, ADR-0008). A done check and the scope are never asked. */
export type AskSlot = "value" | "target" | "symptom" | "repro" | "options" | "audience" | "sample";

/** What a prompt with no question gets, per workflow (config [workflows]): "pass" sends it as typed; "facts" adds repo
 *  facts only (pointers, the check commands) with no rewording; "brief" is the framework brief. Every workflow is "pass"
 *  until the P1-7 replay sets it. */
export type Policy = "pass" | "facts" | "brief";

export type Size = "tiny" | "small" | "medium" | "large";
export type Domain = "frontend" | "backend" | "data" | "infra" | "security" | "docs" | "tooling";
export type ContextNeed = "none" | "named_files" | "whole_repo" | "outside_docs";
export type OutputKind = "code_change" | "answer" | "plan" | "document" | "command";
/** What a second job needs from the main one: its result, nothing (it runs alongside), or its context (one brief). */
export type Relation = "after_main" | "independent" | "same_brief";

/** Layer 1: what the rules find in the prompt, with no model call. It is all a turn has when the model call fails. */
export interface PromptFacts {
  mentions: { files: string[]; symbols: string[]; has_check: boolean };
  /** The keyword risk floor: auth, payments, data deletion, migrations, production config. No model can lower it. */
  risk_keywords: boolean;
  context_need: ContextNeed;
  /** From file types and domain words; null when nothing points to one. */
  domain: Domain | null;
  /** The prompt asks for a command to be run. */
  command: boolean;
  /** Two action clauses: a hint for the model, never a decision. */
  two_actions: boolean;
  /** Over the length limit. The developer (8 December 2026, "Check, never rewrite"): classified for the model and the risk
   *  floor only, never asked about or rewritten. */
  long: boolean;
}

/** Layer 2: the model's answer after strict validation (exact keys, enum values, a one-line question of at most 160
 *  characters). Anything else is a failed call, and the prompt goes as typed. */
export interface ModelReading {
  workflow: Workflow | "unknown";
  task_type: TaskType | null;
  ask: { slot: AskSlot; question: string } | null;
  second_job: { task_type: TaskType; relation: Relation } | null;
  size: Size;
  risk_high: boolean;
  continues_previous: boolean;
}

/** Layer 3: the combiner's decision from the facts, the reading and config; the rewriter and the router act on it. A
 *  failed model call has none, and the prompt goes as typed (checklist 4.8). */
export interface ClassifierResult {
  prompt: string;
  /** "unknown": the model could not tell. The prompt goes as typed on the session's model. */
  workflow: Workflow | "unknown";
  /** The model's type, only when it fits the workflow and is measured reliable (config [classifier] reliable_types);
   *  otherwise null. The model's own pick is in `reading`. */
  task_type: TaskType | null;
  /** A second job, under task_type's rule. */
  second_job: { task_type: TaskType; relation: Relation } | null;
  /** The one question: a slot the workflow allows and the prompt doesn't already name. Never on a long prompt. */
  ask: { slot: AskSlot; question: string } | null;
  /** The workflow's policy; always "pass" on a long prompt and on "unknown". */
  policy: Policy;
  /** The type's framework when task_type is set, else the workflow's. The "brief" policy uses it. */
  framework: Framework;
  size: Size;
  /** The model's risk_high OR the keyword floor. */
  risk_high: boolean;
  context_need: ContextNeed;
  output_kind: OutputKind;
  domain: Domain;
  mentions: PromptFacts["mentions"];
  /** Brief changes, in plan/06 rule order. Only the "brief" policy uses them. */
  modifiers: Modifier[];
  tier_hint: Tier;
  /** Not a continuation of the previous turn: the reading's continues_previous, negated. */
  topic_shift: boolean;
  long: boolean;
  /** The model's validated answer, for the log and the eval. */
  reading: ModelReading;
}

/** The classifier's model call, for the decision log (ADR-0010, Logging). A new model_id or version reruns the
 *  classifier eval. */
export interface ClassifierCall {
  outcome: "ok" | "timeout" | "error" | "invalid";
  ms: number;
  /** The call's total_cost_usd; 0 when Claude Code reported none. */
  cost_usd: number;
  /** The model `haiku` resolved to (the modelUsage key); null when the call reported none. */
  model_id: string | null;
  /** A hash of the system prompt plus the schema (engine/classifier's CLASSIFIER_VERSION). */
  version: string;
}

// ---- Router, context manager, decision log (plan/09, Data contracts) ----

export interface Route {
  model: Tier;
  effort: Effort;
  mode: "stay" | "switch" | "delegate" | "new_session";
  /** The subagent that gets the work when `mode` is "delegate"; otherwise null. */
  delegate_to: "scout" | "builder" | "helper" | "reviewer" | null;
  /** Estimated USD to re-read the conversation uncached on the new model; 0 when staying. */
  switch_cost_estimate: number;
  /** One line, shown to the developer. */
  reason: string;
}

export interface LedgerEntry {
  goal: string;
  /** Each decision with its reason. */
  decisions: string[];
  files_changed: string[];
  /** Commands that verify the work. */
  checks: string[];
  open_questions: string[];
  /** ISO 8601. */
  created_at: string;
  updated_at: string;
}

/** One line per turn, written to a git-ignored path on this machine (plan/09, plan/12). */
export interface DecisionLogEvent {
  session_id: string;
  turn_id: string;
  /** null when the prompt went as typed without a classification: control messages, secrets, `--raw`, and a failed model
   *  call (ADR-0010; `reason` tells them apart). */
  classifier: Omit<ClassifierResult, "prompt"> | null;
  /** The classifier's model call, failed ones included; null when none was made (control messages, secrets, `--raw`). */
  classifier_call: ClassifierCall | null;
  /** null when routing is off (`--raw`). */
  route: Route | null;
  chars_added: number;
  enhancer_latency_ms: number;
  /** The gate and rules alone, before any model call (evals/CONTRACT.md, Part A); null when they did not run. */
  rules_ms: number | null;
  /** The sent text's length, kept even with --no-text (evals/CONTRACT.md, Part A). */
  sent_chars: number;
  /** True when the prompt was sent as written. */
  pass_through: boolean;
  /** Why it went as it did: a gate pass reason, "raw", "error", "unsure", "unknown", "as typed", "facts", "brief",
   *  "brief too long" or "rewrite refused" (pipeline.ts `Ready.reason`). A short name, never prompt text. */
  reason: string;
  /** True when Wingman asked the developer a question before the turn. */
  asked_question: boolean;
  /** The turn's cost (`TurnResult.turn_cost_usd`). */
  actual_cost_usd: number;
  /** Cache-read and cache-write tokens per model (`TurnResult.model_usage`). */
  model_usage: Record<string, ModelUsage>;
  startup_ms: number;
  /** The typed prompt and the rewrite; null with `--no-text`, and always when the gate found a secret. Never in a path git tracks. */
  prompt_text: string | null;
  rewritten_text: string | null;
}
