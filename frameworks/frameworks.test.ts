// frameworks/frameworks.test.ts: one input and its expected brief per framework (full rewrite, no modifiers).
// ClassifierResults are hand-written: the classifier is built in parallel (P1-1).
import { expect, test } from "bun:test";
import { rewrite, TEMPLATES, type RewriteInput } from "../engine/rewriter.ts";
import { ASK } from "./slots.ts";
import type { ClassifierResult } from "../engine/types.ts";

const cr = (o: Partial<ClassifierResult>): ClassifierResult => ({
  prompt: "",
  clarity_score: 1,
  gate: "full_rewrite",
  task_type: "bug_fix",
  second_type: null,
  framework: "RISEN",
  size: "small",
  risk: "low",
  ambiguity: "clear",
  context_need: "named_files",
  output_kind: "code_change",
  domain: "backend",
  confidence: 0.9,
  decided_by: "rules",
  missing: [],
  mentions: { files: [], symbols: [], has_check: false },
  modifiers: [],
  tier_hint: "sonnet",
  topic_shift: false,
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
  const result = cr({ prompt: "fix the login bug", missing: ["symptom", "done_check", "scope"] });
  expect(rewrite({ result })).toEqual({
    kind: "ask",
    questions: [{ slot: "symptom", q: "What goes wrong, and when? Paste the error if there is one." }],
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
    <out_of_scope>Refactors and dependency changes.</out_of_scope>
  </brief>
</request>`);
});

test("RTF: a codebase question gets pointers and an answer format", () => {
  const result = cr({
    prompt: "where do we decide which model a turn runs on?",
    task_type: "codebase_question",
    framework: "RTF",
    output_kind: "answer",
    missing: ["target"],
  });
  expect(brief({ result, pointers: ["engine/router/"] })).toBe(`<request>
  <original>where do we decide which model a turn runs on?</original>
  <brief framework="RTF">
    <role>Backend engineer working in this repo.</role>
    <pointers>engine/router/</pointers>
    <output>Answer with file and line references. Do not change any code.</output>
  </brief>
</request>`);
});

test("CRISPE: a design decision compares options before choosing", () => {
  const result = cr({
    prompt: "should the ledger be sqlite or a jsonl file",
    task_type: "design_decision",
    framework: "CRISPE",
    output_kind: "answer",
    missing: ["scope"],
  });
  expect(brief({ result })).toBe(`<request>
  <original>should the ledger be sqlite or a jsonl file</original>
  <brief framework="CRISPE">
    <role>Backend engineer working in this repo.</role>
    <options>Compare two or three approaches that fit this codebase, with their trade-offs, then recommend one and say why. Do not change any code yet.</options>
  </brief>
</request>`);
});

test("CO-STAR: writing asks who reads it, then uses the answer", () => {
  const result = cr({
    prompt: "write release notes for this sprint",
    task_type: "writing",
    framework: "CO-STAR",
    output_kind: "document",
    domain: "docs",
    missing: ["audience", "done_check"],
  });
  expect(rewrite({ result })).toMatchObject({ kind: "ask", questions: [{ slot: "audience" }] });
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

test("Investigate: cause unknown, so hypotheses before a fix", () => {
  const result = cr({
    prompt: "the export sometimes hangs and I have no idea why",
    task_type: "debug",
    framework: "Investigate",
    missing: ["done_check", "scope"],
  });
  expect(brief({ result })).toBe(`<request>
  <original>the export sometimes hangs and I have no idea why</original>
  <brief framework="Investigate">
    <role>Backend engineer working in this repo.</role>
    <hypotheses>List the likely causes and the evidence that would confirm or rule out each, then check them before changing code.</hypotheses>
    <workflow>The fix targets the confirmed cause and comes with a test that fails without it.</workflow>
    <done_when>The new test and the existing tests pass. Show the output.</done_when>
    <out_of_scope>Refactors and dependency changes.</out_of_scope>
  </brief>
</request>`);
});

test("Investigate: a why-question gets the cause, not a fix", () => {
  const result = cr({
    prompt: "why is the startup so slow?",
    task_type: "performance",
    framework: "Investigate",
    output_kind: "answer",
    missing: ["target"],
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

test("Spec: acceptance criteria come from the developer, never invented", () => {
  const result = cr({
    prompt: "add CSV export to the report page",
    task_type: "feature",
    framework: "Spec",
    domain: "frontend",
    missing: ["done_check", "scope"],
  });
  expect(rewrite({ result })).toEqual({
    kind: "ask",
    questions: [{ slot: "acceptance", q: "What must be true when this is done? List the cases that must work." }],
    interview: false,
  });
  const answers = { acceptance: "the Export button downloads the rows on screen as report.csv, with a header row" };
  expect(brief({ result, answers, example_file: "src/report/exportJson.ts", checks: ["npm test -- report"] })).toBe(`<request>
  <original>add CSV export to the report page</original>
  <brief framework="Spec">
    <role>Frontend engineer working in this repo.</role>
    <acceptance>the Export button downloads the rows on screen as report.csv, with a header row</acceptance>
    <example>Follow the pattern in \`src/report/exportJson.ts\`.</example>
    <workflow>Add tests for the new behaviour along with the code.</workflow>
    <done_when>The new tests and \`npm test -- report\` pass. Show the output.</done_when>
    <out_of_scope>Unrelated refactors.</out_of_scope>
  </brief>
</request>`);
});

test("Spec: a skipped question leaves acceptance out and does not ask again", () => {
  const result = cr({ prompt: "add CSV export to the report page", task_type: "feature", framework: "Spec", missing: ["done_check"] });
  const out = rewrite({ result, answers: { acceptance: "" } });
  expect(out.kind).toBe("brief");
  expect(out.kind === "brief" && out.added.map((a) => a.tag)).toEqual(["workflow", "done_when", "role"]);
});

test("Teach: explanation first, then an example from this repo", () => {
  const result = cr({
    prompt: "what is a cache breakpoint and why does switching models lose it?",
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
    task_type: "planning",
    framework: "Plan",
    output_kind: "plan",
    missing: ["scope"],
  });
  const pointers = ["docs/sprint4/plan/07-context-manager.md"];
  expect(brief({ result, pointers })).toBe(`<request>
  <original>break the context manager into steps we can build this week</original>
  <brief framework="Plan">
    <role>Backend engineer working in this repo.</role>
    <pointers>docs/sprint4/plan/07-context-manager.md</pointers>
    <plan>Reply with a numbered plan (order, dependencies, a check per step, risks). Do not change any code yet.</plan>
  </brief>
</request>`);
});

test("Plan: a migration plans, then goes one step at a time", () => {
  const result = cr({
    prompt: "migrate the config loader from yaml to toml",
    task_type: "migration",
    framework: "Plan",
    missing: ["done_check", "scope"],
  });
  expect(brief({ result, checks: ["bun test config"] })).toBe(`<request>
  <original>migrate the config loader from yaml to toml</original>
  <brief framework="Plan">
    <role>Backend engineer working in this repo.</role>
    <plan>Start with a numbered plan (order, dependencies, a check per step, risks), then do one step at a time, keeping the code working.</plan>
    <done_when>\`bun test config\` passes after each step. Show the output.</done_when>
    <out_of_scope>Feature changes during the migration.</out_of_scope>
  </brief>
</request>`);
});

test("every template opens a goal on a missing action, and every slot that opens on a fact can ask about it", () => {
  for (const t of Object.values(TEMPLATES)) {
    const tags = t.slots.map((s) => s.tag);
    expect(t.slots.find((s) => s.tag === "goal")?.when).toEqual(["action"]);
    expect(new Set(tags).size).toBe(tags.length);
    for (const s of t.slots) for (const f of s.when ?? []) expect(s.ask ?? ASK[f]).toBeString();
  }
});

test("every fact the classifier can list opens a slot in some template (ASK is typed over all of MissingFact)", () => {
  const read = new Set(Object.values(TEMPLATES).flatMap((t) => t.slots.flatMap((s) => s.when ?? [])));
  for (const fact of Object.keys(ASK)) expect(read.has(fact as keyof typeof ASK)).toBe(true);
});
