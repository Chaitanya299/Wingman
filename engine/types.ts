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

// ---- Classifier (plan/06, Classifier output) ----

export type Gate = "send_as_written" | "light_rewrite" | "full_rewrite";

/** The 20 task types in plan/06's table, in its order. */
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
  | "housekeeping";

export type Framework = "RTF" | "RISEN" | "CRISPE" | "CO-STAR" | "Investigate" | "Spec" | "Teach" | "Plan";

/**
 * Brief changes from plan/06's axis rules, the only names the classifier emits and the rewriter reads.
 * Rule 1 vague: ask_one_question, or interview for large work. Rule 2 risk high: guardrails, plan_before_edit,
 * reviewer_pass. Rule 3 size large: plan_step, subagents. Rule 4 context: scout_first (whole repo),
 * docs_lookup (outside docs). Rule 6 hard reasoning: hypotheses_first. Rule 5 (example file) comes from the
 * pipeline's input and rule 7 (role line) from `domain`, so neither is a modifier. Per-type wording lives in
 * the framework templates, not here.
 */
export type Modifier =
  | "ask_one_question"
  | "interview"
  | "guardrails"
  | "plan_before_edit"
  | "reviewer_pass"
  | "plan_step"
  | "subagents"
  | "scout_first"
  | "docs_lookup"
  | "hypotheses_first";

/** Facts a prompt can lack; the classifier lists them and the rewriter opens a slot or asks for each. */
export type MissingFact =
  | "action"
  | "target"
  | "scope"
  | "done_check"
  | "symptom"
  | "repro"
  | "options"
  | "audience"
  | "sample";

export interface ClassifierResult {
  prompt: string;
  /** 0 to 5: 5 sends as written, 3 or 4 a light rewrite, 0 to 2 a full rewrite. */
  clarity_score: number;
  gate: Gate;
  task_type: TaskType;
  second_type: TaskType | null;
  framework: Framework;
  size: "tiny" | "small" | "medium" | "large";
  risk: "low" | "medium" | "high";
  ambiguity: "clear" | "partly_clear" | "vague";
  context_need: "none" | "named_files" | "whole_repo" | "outside_docs";
  output_kind: "code_change" | "answer" | "plan" | "document" | "command";
  domain: "frontend" | "backend" | "data" | "infra" | "security" | "docs" | "tooling";
  /** 0 to 1. Below 0.7, or a close second type, means `decided_by: "needs_model"`. */
  confidence: number;
  decided_by: "rules" | "needs_model" | "haiku";
  /** Facts the rewriter must ask for or fill. */
  missing: MissingFact[];
  mentions: { files: string[]; symbols: string[]; has_check: boolean };
  /** Brief changes from the axes, in plan/06 rule order. */
  modifiers: Modifier[];
  tier_hint: Tier;
  topic_shift: boolean;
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
  /** null when the prompt went as typed without a usable classification: control messages, secrets, `--raw`, and an
   *  "unsure" turn (ADR-0010; `reason` tells them apart). */
  classifier: Omit<ClassifierResult, "prompt"> | null;
  /** null when routing is off (`--raw`). */
  route: Route | null;
  chars_added: number;
  enhancer_latency_ms: number;
  /** True when the prompt was sent as written. */
  pass_through: boolean;
  /** Why it went as it did: a gate pass reason, "raw", "error", "unsure", "already clear", "brief", "brief too long" or
   *  "rewrite refused" (pipeline.ts `Ready.reason`). A short name, never prompt text. */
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
