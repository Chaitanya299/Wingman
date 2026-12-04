// engine/types.test.ts: the plan's own examples must fit the shared types (checked by tsc and bun test).
import { expect, test } from "bun:test";
import type { ClassifierResult, ClaudeJsonResult, PermissionMode } from "./types.ts";

// Wingman never bypasses permission checks: tsc fails here if the value ever becomes allowed.
// @ts-expect-error bypassPermissions is left out of PermissionMode on purpose
const never: PermissionMode = "bypassPermissions";
void never;

test("plan/06's classifier example fits ClassifierResult", () => {
  const example = {
    prompt: "fix the login",
    clarity_score: 1,
    gate: "full_rewrite",
    task_type: "bug_fix",
    second_type: null,
    framework: "RISEN",
    size: "medium",
    risk: "high",
    ambiguity: "vague",
    context_need: "named_files",
    output_kind: "code_change",
    domain: "backend",
    confidence: 0.82,
    decided_by: "rules",
    missing: ["symptom", "done_check"],
    mentions: { files: [], symbols: ["login"], has_check: false },
    modifiers: ["ask_one_question", "guardrails", "plan_before_edit", "reviewer_pass"],
    tier_hint: "opus",
    topic_shift: false,
  } satisfies ClassifierResult;
  expect(example.gate).toBe("full_rewrite");
});

test("a result with verified-flags row 2's field names fits ClaudeJsonResult", () => {
  const r = {
    type: "result",
    subtype: "success",
    session_id: "s1",
    is_error: false,
    result: "done",
    num_turns: 1,
    duration_ms: 1200,
    duration_api_ms: 900,
    total_cost_usd: 0.05,
    usage: { input_tokens: 10, output_tokens: 5, cache_creation_input_tokens: 100, cache_read_input_tokens: 2000 },
    modelUsage: {
      "claude-sonnet-5-5": {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadInputTokens: 2000,
        cacheCreationInputTokens: 100,
        webSearchRequests: 0,
        costUSD: 0.05,
        contextWindow: 200000,
        maxOutputTokens: 64000,
      },
    },
    permission_denials: [],
  } satisfies ClaudeJsonResult;
  expect(r.modelUsage["claude-sonnet-5-5"]?.cacheReadInputTokens).toBe(2000);
});
