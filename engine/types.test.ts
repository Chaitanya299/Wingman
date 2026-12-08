// engine/types.test.ts: the plan's own examples must fit the shared types (checked by tsc and bun test).
import { expect, test } from "bun:test";
import type { ClassifierResult, ClaudeJsonResult, ModelReading, PermissionMode } from "./types.ts";

// Wingman never bypasses permission checks: tsc fails here if the value ever becomes allowed.
// @ts-expect-error bypassPermissions is left out of PermissionMode on purpose
const never: PermissionMode = "bypassPermissions";
void never;

test("plan/06's example, classified as ADR-0010 describes, fits ClassifierResult", () => {
  // No type is measured reliable yet, so task_type is null and the workflow's defaults apply; "login" hits the risk floor.
  const reading = {
    workflow: "diagnose",
    task_type: "bug_fix",
    ask: { slot: "symptom", question: "What goes wrong when you log in?" },
    second_job: null,
    size: "medium",
    risk_high: false,
    continues_previous: false,
  } satisfies ModelReading;
  const example = {
    prompt: "fix the login",
    workflow: "diagnose",
    task_type: null,
    second_job: null,
    ask: reading.ask,
    policy: "pass",
    framework: "Investigate",
    size: "medium",
    risk_high: true,
    context_need: "none",
    output_kind: "code_change",
    domain: "backend",
    mentions: { files: [], symbols: ["login"], has_check: false },
    modifiers: ["guardrails", "plan_before_edit", "reviewer_pass", "hypotheses_first"],
    tier_hint: "opus",
    topic_shift: true,
    long: false,
    reading,
  } satisfies ClassifierResult;
  expect(example.ask?.slot).toBe("symptom");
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
