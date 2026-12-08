// frameworks/frameworks.test.ts: one input and its expected brief per framework ("brief" policy, no modifiers), the
// same with no task type, and the templates' shape. ClassifierResults are hand-written; every prompt is made up.
import { expect, test } from "bun:test";
import { rewrite, TEMPLATES, type RewriteInput } from "../engine/rewriter.ts";
import { ASK } from "./slots.ts";
import type { AskSlot, ClassifierResult, Framework, OutputKind, Workflow } from "../engine/types.ts";

const cr = (o: Partial<ClassifierResult>): ClassifierResult => ({
  prompt: "",
  workflow: "change",
  task_type: "bug_fix",
  second_job: null,
  ask: null,
  policy: "brief",
  framework: "RISEN",
  size: "small",
  risk_high: false,
  context_need: "named_files",
  output_kind: "code_change",
  domain: "backend",
  mentions: { files: [], symbols: [], has_check: false },
  modifiers: [],
  tier_hint: "sonnet",
  topic_shift: false,
  long: false,
  reading: { workflow: "change", task_type: null, ask: null, second_job: null, size: "small", risk_high: false, continues_previous: false },
  ...o,
});

/** The brief's text, and a check that it stays under 100 words without the original. */
function brief(input: RewriteInput): string {
  const out = rewrite(input);
  if (out.kind !== "brief") throw new Error(`expected a brief, got ${JSON.stringify(out)}`);
  expect(out.added.map((a) => a.text).join(" ").split(/\s+/).length).toBeLessThan(100);
  return out.text;
}

test("RISEN: the plan's login example, after one question", () => {
  const result = cr({ prompt: "fix the login bug", ask: { slot: "symptom", question: "What happens when the login fails?" } });
  expect(rewrite({ result })).toEqual({
    kind: "ask",
    questions: [{ slot: "symptom", q: "What happens when the login fails?" }],
    interview: false,
  });
  expect(
    brief({
      result,
      answers: { symptom: "users can't log in again after a session timeout" },
      pointers: ["src/auth/", "src/auth/session.ts:42"],
      checks: ["npm test -- auth"],
    }),
  ).toBe(`<request>
  <original>fix the login bug</original>
  <brief framework="RISEN">
    <role>Backend engineer working in this repo.</role>
    <symptom>users can't log in again after a session timeout</symptom>
    <pointers>src/auth/ src/auth/session.ts:42</pointers>
    <workflow>Reproduce with a failing test first, then fix the root cause.</workflow>
    <done_when>The new test and \`npm test -- auth\` pass. Show the output.</done_when>
  </brief>
</request>`);
});

test("RTF: a codebase question gets pointers and an answer format, with or without a type", () => {
  const result = cr({
    prompt: "where do we decide which model a turn runs on?",
    workflow: "question",
    task_type: "codebase_question",
    framework: "RTF",
    output_kind: "answer",
  });
  const expected = `<request>
  <original>where do we decide which model a turn runs on?</original>
  <brief framework="RTF">
    <role>Backend engineer working in this repo.</role>
    <pointers>engine/router/</pointers>
    <output>Answer with file and line references. Do not change any code.</output>
  </brief>
</request>`;
  expect(brief({ result, pointers: ["engine/router/"] })).toBe(expected);
  expect(brief({ result: { ...result, task_type: null }, pointers: ["engine/router/"] })).toBe(expected);
});

test("RTF: a review with no type gets the review format", () => {
  const result = cr({ prompt: "look over my diff before I merge", workflow: "review", task_type: null, framework: "RTF", output_kind: "answer" });
  expect(brief({ result })).toContain(
    "<output>Report only real problems: bugs, security holes and broken requirements, each with file, line and why. Skip style. Do not change any code.</output>",
  );
});

test("CRISPE: a design decision compares options; the developer's options replace the generic line", () => {
  const result = cr({
    prompt: "should the ledger be sqlite or a jsonl file",
    workflow: "decide_plan",
    task_type: null,
    framework: "CRISPE",
    output_kind: "plan",
  });
  expect(brief({ result })).toBe(`<request>
  <original>should the ledger be sqlite or a jsonl file</original>
  <brief framework="CRISPE">
    <role>Backend engineer working in this repo.</role>
    <options>Compare two or three approaches that fit this codebase, with their trade-offs, then recommend one and say why. Do not change any code yet.</options>
  </brief>
</request>`);
  expect(brief({ result, answers: { options: "sqlite with WAL, or one jsonl file per day" } })).toContain(
    "<options>sqlite with WAL, or one jsonl file per day</options>",
  );
});

test("CO-STAR: writing asks who reads it, then uses the answer", () => {
  const result = cr({
    prompt: "write release notes for this sprint",
    workflow: "write",
    task_type: null,
    framework: "CO-STAR",
    output_kind: "document",
    domain: "docs",
    ask: { slot: "audience", question: "Who are the release notes for?" },
  });
  expect(rewrite({ result })).toMatchObject({ kind: "ask", questions: [{ slot: "audience", q: "Who are the release notes for?" }] });
  const answers = { audience: "people who use the wingman command; they should know what changed and how to try it" };
  expect(brief({ result, answers })).toBe(`<request>
  <original>write release notes for this sprint</original>
  <brief framework="CO-STAR">
    <role>Technical writer working in this repo.</role>
    <audience>people who use the wingman command; they should know what changed and how to try it</audience>
    <output>Plain words and short sentences. State only facts you can check in the repo or this conversation.</output>
    <done_when>Every command, path and link in it exists.</done_when>
  </brief>
</request>`);
});

test("Investigate: cause unknown, so hypotheses before a fix; with no type, the debug wording", () => {
  const result = cr({ prompt: "the export sometimes hangs and I have no idea why", workflow: "diagnose", framework: "Investigate" });
  const expected = `<request>
  <original>the export sometimes hangs and I have no idea why</original>
  <brief framework="Investigate">
    <role>Backend engineer working in this repo.</role>
    <reproduce>export a report with more than 10,000 rows</reproduce>
    <hypotheses>List the likely causes and the evidence that would confirm or rule out each, then check them before changing code.</hypotheses>
    <workflow>The fix targets the confirmed cause and comes with a test that fails without it.</workflow>
    <done_when>The new test and the existing tests pass. Show the output.</done_when>
  </brief>
</request>`;
  const answers = { repro: "export a report with more than 10,000 rows" };
  expect(brief({ result: { ...result, task_type: "debug" }, answers })).toBe(expected);
  expect(brief({ result: { ...result, task_type: null }, answers })).toBe(expected);
});

test("Investigate: a why-question gets the cause, not a fix", () => {
  const result = cr({
    prompt: "why is the startup so slow?",
    workflow: "diagnose",
    task_type: "performance",
    framework: "Investigate",
    output_kind: "answer",
  });
  expect(brief({ result })).toBe(`<request>
  <original>why is the startup so slow?</original>
  <brief framework="Investigate">
    <role>Backend engineer working in this repo.</role>
    <hypotheses>List where the time or memory could go, then measure before changing anything.</hypotheses>
    <workflow>Report what you find with file and line references and the evidence for each point. Do not change any code yet.</workflow>
  </brief>
</request>`);
});

test("Spec: a feature gets the pattern to copy, tests and a check; acceptance only ever from the prompt", () => {
  const result = cr({ prompt: "add CSV export to the report page", task_type: "feature", framework: "Spec", domain: "frontend" });
  expect(brief({ result, example_file: "src/report/exportJson.ts", checks: ["npm test -- report"] })).toBe(`<request>
  <original>add CSV export to the report page</original>
  <brief framework="Spec">
    <role>Frontend engineer working in this repo.</role>
    <example>Follow the pattern in \`src/report/exportJson.ts\`.</example>
    <workflow>Add tests for the new behaviour along with the code.</workflow>
    <done_when>The new tests and \`npm test -- report\` pass. Show the output.</done_when>
  </brief>
</request>`);
  // A value only the developer knows prints under its own name.
  expect(brief({ result, answers: { value: "comma-separated, UTF-8 with a BOM" } })).toContain("<value>comma-separated, UTF-8 with a BOM</value>");
});

test("Teach: explanation first, then an example from this repo", () => {
  const result = cr({
    prompt: "what is a cache breakpoint and why does switching models lose it?",
    workflow: "question",
    task_type: "concept_question",
    framework: "Teach",
    output_kind: "answer",
  });
  expect(brief({ result })).toBe(`<request>
  <original>what is a cache breakpoint and why does switching models lose it?</original>
  <brief framework="Teach">
    <role>Backend engineer working in this repo.</role>
    <output>Explain it in plain words first, with an analogy if one fits, then one small example from this codebase with file references. Do not change any code.</output>
  </brief>
</request>`);
});

test("Plan: a numbered plan, no code yet", () => {
  const result = cr({
    prompt: "break the context manager into steps we can build this week",
    workflow: "decide_plan",
    task_type: "planning",
    framework: "Plan",
    output_kind: "plan",
  });
  expect(brief({ result, pointers: ["docs/sprint4/plan/07-context-manager.md"] })).toBe(`<request>
  <original>break the context manager into steps we can build this week</original>
  <brief framework="Plan">
    <role>Backend engineer working in this repo.</role>
    <pointers>docs/sprint4/plan/07-context-manager.md</pointers>
    <plan>Reply with a numbered plan (order, dependencies, a check per step, risks). Do not change any code yet.</plan>
  </brief>
</request>`);
});

test("Plan: a migration plans, then goes one step at a time", () => {
  const result = cr({ prompt: "migrate the config loader from yaml to toml", task_type: "migration", framework: "Plan" });
  expect(brief({ result, checks: ["bun test config"] })).toBe(`<request>
  <original>migrate the config loader from yaml to toml</original>
  <brief framework="Plan">
    <role>Backend engineer working in this repo.</role>
    <plan>Start with a numbered plan (order, dependencies, a check per step, risks), then do one step at a time, keeping the code working.</plan>
    <done_when>\`bun test config\` passes after each step. Show the output.</done_when>
  </brief>
</request>`);
});

test("RISEN: a change with no type keeps a generic check and no type-specific steps", () => {
  const result = cr({ prompt: "make the sidebar collapsible", task_type: null, domain: "frontend" });
  expect(brief({ result, checks: ["npm test"] })).toBe(`<request>
  <original>make the sidebar collapsible</original>
  <brief framework="RISEN">
    <role>Frontend engineer working in this repo.</role>
    <done_when>\`npm test\` passes. Show the output.</done_when>
  </brief>
</request>`);
});

// What each workflow's prompt asks for when task_type is null (the classifier's workflow outputs).
const OUTPUT: Record<Workflow, OutputKind> = {
  change: "code_change",
  diagnose: "code_change",
  question: "answer",
  decide_plan: "plan",
  review: "answer",
  write: "document",
};

test("a null task_type works through every template, under every workflow, and passes the guard", () => {
  for (const framework of Object.keys(TEMPLATES) as Framework[]) {
    for (const [workflow, output_kind] of Object.entries(OUTPUT) as [Workflow, OutputKind][]) {
      const result = cr({ prompt: "tidy up the report module", workflow, task_type: null, framework, output_kind });
      const out = rewrite({ result, pointers: ["src/report/"], checks: ["npm test"] });
      expect(out.kind).toBe("brief");
      expect(out.kind === "brief" && out.text).toContain(`<brief framework="${framework}">`);
      expect(out.kind === "brief" && out.text).toContain("<pointers>src/report/</pointers>");
    }
  }
});

test("no brief adds a limit the developer didn't type: scope stays as typed (ADR-0010)", () => {
  const types = Object.keys(TEMPLATES).flatMap((f) =>
    ["quick_edit", "bug_fix", "debug", "performance", "feature", "ui_change", "refactor", "migration", "tests", "devops_config", null].map(
      (task_type) => [f as Framework, task_type as ClassifierResult["task_type"]] as const,
    ),
  );
  for (const [framework, task_type] of types) {
    const out = rewrite({ result: cr({ prompt: "tidy up the report module", framework, task_type }), checks: ["npm test"] });
    expect(out.kind === "brief" ? out.text : out.kind).not.toContain("out_of_scope");
  }
});

test("templates: unique tags; every answer slot has a template question; each slot but value has a home", () => {
  const taken = new Set<AskSlot>();
  for (const t of Object.values(TEMPLATES)) {
    const tags = t.slots.map((s) => s.tag);
    expect(new Set(tags).size).toBe(tags.length);
    for (const s of t.slots) for (const k of s.when ?? []) taken.add(k);
  }
  // `value` has no template slot on purpose: it prints under its own name in any brief.
  expect([...taken].sort()).toEqual((Object.keys(ASK) as AskSlot[]).filter((k) => k !== "value").sort());
});
