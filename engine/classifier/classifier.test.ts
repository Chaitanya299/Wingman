// engine/classifier/classifier.test.ts: the lead's five examples, two prompts per task type, and each axis rule.
import { expect, test } from "bun:test";
import type { ClassifierResult, TaskType } from "../types.ts";
import { controlMessage } from "../gate.ts";
import { classify, opensWithJob, RULES } from "./index.ts";

// ---- The examples in the gate-classifier prompt ----

const EXAMPLES: [string, Partial<ClassifierResult>][] = [
  [
    "fix the login",
    {
      clarity_score: 1,
      gate: "full_rewrite",
      task_type: "bug_fix",
      framework: "RISEN",
      risk: "high",
      ambiguity: "vague",
      missing: ["symptom", "done_check"],
    },
  ],
  [
    "rename getUser to fetchUser in api/users.ts, only that function, npm test users must pass",
    { clarity_score: 5, gate: "send_as_written", task_type: "quick_edit" },
  ],
  [
    "the checkout page is slow sometimes, no idea why",
    { gate: "full_rewrite", task_type: "performance", framework: "Investigate", tier_hint: "opus" },
  ],
  ["migrate utils.py to TypeScript and write a commit message", { task_type: "migration", second_type: "housekeeping" }],
  [
    "should we use Redis or Postgres for the session store?",
    { task_type: "design_decision", framework: "CRISPE", output_kind: "answer" },
  ],
];

for (const [prompt, want] of EXAMPLES) {
  test(`example: ${prompt}`, () => {
    expect(classify(prompt)).toMatchObject(want);
  });
}

test("example: fix the login gets the plan's modifiers in order", () => {
  expect(classify("fix the login").modifiers).toEqual(["ask_one_question", "guardrails", "plan_before_edit", "reviewer_pass"]);
});

// ---- Two or more prompts per task type, each with at least two trigger signals so the rules decide ----

const BY_TYPE: [TaskType, string][] = [
  ["quick_edit", "fix the typo in the parse_args docstring in cli.py, a one-line change"],
  ["quick_edit", "change the default page size constant in api/config.ts from 20 to 50, one line"],
  ["bug_fix", "fix the TypeError: cannot read properties of undefined at src/cart.ts:42"],
  ["bug_fix", "users get logged out on refresh, there's a bug in session.ts"],
  ["debug", "the worker crashes randomly overnight and I have no idea why"],
  ["debug", "sometimes the websocket connection drops and we can't figure out why, investigate"],
  ["performance", "the /api/search endpoint takes 4 seconds, make it faster"],
  ["performance", "reduce memory usage of the image resize job, it leaks over time"],
  ["security", "check the upload handler for path traversal vulnerabilities"],
  ["security", "audit the auth middleware for privilege escalation"],
  ["feature", "implement password reset by email, users should be able to request a link from the login page"],
  ["feature", "add an option to export invoices as PDF"],
  ["ui_change", "the navbar layout breaks on mobile, make it responsive"],
  ["ui_change", "change the primary button colour to blue in Button.tsx"],
  ["api_integration", "add a Stripe webhook handler for invoice.paid events"],
  ["api_integration", "integrate the Slack SDK so build failures post to a channel"],
  ["refactor", "refactor the order service, split pricing logic into its own module"],
  ["refactor", "extract the date helpers from utils.ts into dates.ts without changing behaviour"],
  ["migration", "upgrade react from 17 to 18 across the app"],
  ["migration", "port the CLI from Python 2 to Python 3"],
  ["tests", "add unit tests for parse_date in dates.ts covering leap years"],
  ["tests", "the checkout e2e test is flaky, stabilise it"],
  ["codebase_question", "where is the rate limiter configured in this repo?"],
  ["codebase_question", "how does the session cache get invalidated in this codebase when a user logs out?"],
  ["concept_question", "explain what a closure is in JavaScript, in simple terms"],
  ["concept_question", "what's the difference between a mutex and a semaphore?"],
  ["design_decision", "what's the best way to structure feature flags, env vars vs a config service?"],
  ["design_decision", "Postgres vs MongoDB for event logs, what are the trade-offs?"],
  ["planning", "plan the steps to move auth from sessions to JWT"],
  ["planning", "break down the billing rewrite into milestones"],
  ["code_review", "review my diff before I merge, only report real problems"],
  ["code_review", "check this PR for bugs: https://github.com/acme/app/pull/42"],
  ["writing", "write a README section explaining how to run the eval harness"],
  ["writing", "draft the PR description for the caching change"],
  ["writing", "draft release notes for version 2.3"],
  ["data_script", "write a SQL query that counts signups per week from the users table"],
  ["data_script", "write a python script to parse the access logs CSV and sum bytes per IP"],
  ["devops_config", "add a GitHub Actions workflow that runs bun test on every push"],
  ["devops_config", "the Dockerfile build fails on the npm ci step, fix it"],
  ["housekeeping", "write a commit message and a changelog entry for the staged changes"],
  ["housekeeping", "summarise yesterday's error logs"],
];

for (const [type, prompt] of BY_TYPE) {
  test(`${type}: ${prompt}`, () => {
    const r = classify(prompt);
    expect({ task_type: r.task_type, decided_by: r.decided_by }).toEqual({ task_type: type, decided_by: "rules" });
  });
}

test("every task type has at least two prompts above", () => {
  const counts = new Map<string, number>();
  for (const [type] of BY_TYPE) counts.set(type, (counts.get(type) ?? 0) + 1);
  for (const type of Object.keys(RULES.types)) expect(counts.get(type) ?? 0).toBeGreaterThanOrEqual(2);
});

// ---- The clarity test and the gate ----

test("clarity 3 or 4 is a light rewrite", () => {
  const r = classify("rename getUser to fetchUser in api/users.ts, npm test users must pass"); // no scope
  expect(r).toMatchObject({ clarity_score: 4, gate: "light_rewrite", ambiguity: "partly_clear" });
});

test("vague words and an unclear 'it' cost a point", () => {
  expect(classify("rename getUser to fetchUser in api/users.ts, only that function, npm test users must pass, and make it better").clarity_score).toBeLessThan(5);
  expect(classify("make it faster")).toMatchObject({ clarity_score: 1, gate: "full_rewrite", ambiguity: "vague" }); // only the action passes
});

test("two jobs fail the one-action check", () => {
  expect(classify("rename getUser in api/users.ts and add a test for it, only that function, npm test must pass").clarity_score).toBe(4);
});

// ---- Risk ----

for (const prompt of [
  "add Stripe refunds to the billing page",
  "delete all inactive user accounts from the database",
  "update the production nginx config to allow larger uploads",
  "add a migration that renames the email column",
  "fix the OAuth callback in auth.ts",
]) {
  test(`risk high: ${prompt}`, () => {
    expect(classify(prompt).risk).toBe("high");
  });
}

test("high risk adds guardrails and moves a code change to Opus", () => {
  const r = classify("fix the OAuth callback in auth.ts");
  expect(r.modifiers).toEqual(expect.arrayContaining(["guardrails", "plan_before_edit", "reviewer_pass"]));
  expect(r.tier_hint).toBe("opus");
});

test("risk is high for every output kind; an answer keeps its tier (lead decision 3, finding 9)", () => {
  const r = classify("explain how our auth tokens are refreshed");
  expect(r).toMatchObject({ output_kind: "answer", risk: "high", tier_hint: "sonnet" });
  expect(r.modifiers).toContain("guardrails");
});

for (const prompt of [
  "drop the email column from users",
  "truncate the sessions table in the db",
  "delete the uploads S3 bucket",
]) {
  test(`risk high, words between verb and object (finding 8): ${prompt}`, () => {
    expect(classify(prompt).risk).toBe("high");
  });
}

test("removing code is not data deletion", () => {
  expect(classify("remove the unused import in cli.py").risk).toBe("low");
});

test("a plain edit is low risk", () => {
  expect(classify("fix the typo in the docstring of parse_args in cli.py").risk).toBe("low");
});

// ---- Confidence and the model fallback ----

test("no signals: needs_model", () => {
  expect(classify("hmm, what now").decided_by).toBe("needs_model");
});

test("one weak signal: confidence below 0.7, needs_model", () => {
  const r = classify("the page");
  expect(r.confidence).toBeLessThan(0.7);
  expect(r.decided_by).toBe("needs_model");
});

test("two close types: needs_model", () => {
  expect(classify("review the security of the auth flow").decided_by).toBe("needs_model");
});

// ---- Split jobs ----

test("one job has no second type", () => {
  expect(classify("fix the login").second_type).toBeNull();
});

test("the main job is the one on the higher tier", () => {
  expect(classify("write a commit message and migrate utils.py to TypeScript")).toMatchObject({
    task_type: "migration",
    second_type: "housekeeping",
  });
});

test("fix plus a test keeps the fix as the main job", () => {
  expect(classify("fix the TypeError in src/cart.ts:42 and add a regression test for it")).toMatchObject({
    task_type: "bug_fix",
    second_type: "tests",
  });
});

// ---- Other axes ----

test("mentions: files, symbols and the done-check", () => {
  const r = classify("rename getUser to fetchUser in api/users.ts, only that function, npm test users must pass");
  expect(r.mentions).toEqual({ files: ["api/users.ts"], symbols: ["getUser", "fetchUser"], has_check: true });
});

test("product names are not symbols, URLs are not files", () => {
  const r = classify("port the TypeScript client to JavaScript, see https://example.com/docs/client.ts");
  expect(r.mentions.symbols).toEqual([]);
  expect(r.mentions.files).toEqual([]);
});

test("context need", () => {
  expect(classify("where is the rate limiter configured?").context_need).toBe("whole_repo");
  expect(classify("explain what a closure is in JavaScript").context_need).toBe("none");
  expect(classify("fix the TypeError at src/cart.ts:42").context_need).toBe("named_files");
  expect(classify("add a Stripe webhook handler for invoice.paid events").context_need).toBe("outside_docs");
});

test("output kind and domain", () => {
  expect(classify("plan the steps to move auth from sessions to JWT").output_kind).toBe("plan");
  expect(classify("draft release notes for version 2.3")).toMatchObject({ output_kind: "document", domain: "docs" });
  expect(classify("change the primary button colour to blue in Button.tsx").domain).toBe("frontend");
  expect(classify("the Dockerfile build fails on the npm ci step, fix it").domain).toBe("infra");
  expect(classify("write a SQL query that counts signups per week from the users table").domain).toBe("data");
});

test("size: large work adds a plan step and moves to Opus", () => {
  const r = classify("refactor the whole codebase to use dependency injection");
  expect(r.size).toBe("large");
  expect(r.modifiers).toEqual(expect.arrayContaining(["plan_step", "subagents"]));
  expect(r.tier_hint).toBe("opus");
});

test("tier: housekeeping stays on Haiku, a small feature on Sonnet", () => {
  expect(classify("write a commit message for the staged changes").tier_hint).toBe("haiku");
  expect(classify("add a small --verbose flag to cli.ts").tier_hint).toBe("sonnet");
});

test("topic shift: new files with no overlap", () => {
  const prompt = "fix the TypeError at src/cart.ts:42";
  expect(classify(prompt).topic_shift).toBe(false);
  expect(classify(prompt, { previous: { files: ["docs/README.md"], symbols: [] } }).topic_shift).toBe(true);
  expect(classify(prompt, { previous: { files: ["src/cart.ts"], symbols: [] } }).topic_shift).toBe(false);
});

// ---- Review round 2 ----

const MODIFIERS = [
  "ask_one_question", "interview", "guardrails", "plan_before_edit", "reviewer_pass", "plan_step", "subagents",
  "scout_first", "docs_lookup", "hypotheses_first",
];
const FACTS = ["action", "target", "scope", "done_check", "symptom", "repro", "options", "audience", "sample"];

test("only the shared Modifier and MissingFact names are emitted (finding 4)", () => {
  for (const p of [...BY_TYPE.map(([, p]) => p), ...EXAMPLES.map(([p]) => p)]) {
    const r = classify(p);
    for (const m of r.modifiers) expect(MODIFIERS).toContain(m);
    for (const f of r.missing) expect(FACTS).toContain(f);
  }
});

test("rule 6: debug, design and security get hypotheses_first; others do not", () => {
  expect(classify("the worker crashes randomly overnight and I have no idea why").modifiers).toContain("hypotheses_first");
  expect(classify("should we use Redis or Postgres for the session store?").modifiers).toContain("hypotheses_first");
  expect(classify("audit the auth middleware for privilege escalation").modifiers).toContain("hypotheses_first");
  expect(classify("the /api/search endpoint takes 4 seconds, make it faster").modifiers).not.toContain("hypotheses_first");
});

test("rule 4: scout_first for whole_repo, docs_lookup for outside_docs", () => {
  expect(classify("where is the rate limiter configured?").modifiers).toContain("scout_first");
  expect(classify("add a Stripe webhook handler for invoice.paid events").modifiers).toContain("docs_lookup");
});

test("no clear action adds 'action' to missing; one action does not", () => {
  expect(classify("the checkout page is slow sometimes, no idea why").missing).toContain("action"); // no verb, not a question
  expect(classify("fix the login").missing).not.toContain("action");
});

// The developer's decision (5 December 2026, "Ask only if unclear"): two clear actions go straight to a brief as a
// main job plus a second job, so "action" is not missing; none, or three or more, still are.
test("two action clauses: no 'action' in missing, with a second type found", () => {
  const r = classify("migrate utils.py to TypeScript and write a commit message");
  expect(r.second_type).toBe("housekeeping");
  expect(r.missing).not.toContain("action");
});

test("two action clauses: no 'action' in missing, with no second type found", () => {
  const r = classify("make the sidebar collapse on mobile and fix the header padding in Header.tsx"); // both ui_change
  expect(r.second_type).toBeNull();
  expect(r.missing).not.toContain("action");
});

// A file or path named like a verb is not an action clause; a verb ending a sentence still is.
test("a file named like a verb is not an action clause", () => {
  expect(classify("deploy.sh fails on the npm ci step, fix it").second_type).toBeNull(); // one clause: "fix it"
  // every other check passes, so 5 means one action clause (two would score 4)
  expect(classify("deploy.sh fails on the npm ci step, fix it, only that file, npm test must pass").clarity_score).toBe(5);
  // next to a real verb, test.ts / run.py / build/x are not a second clause: two jobs would fail the one-action point
  for (const p of [
    "fix the TypeError in src/cart.ts:42, test.ts covers it, only that function, npm test must pass",
    "rename getUser in api/users.ts, run.py calls it, only that function, npm test must pass",
    "rename getUser in api/users.ts, build/x.ts imports it, only that function, npm test must pass",
  ]) {
    expect(classify(p).clarity_score).toBe(5);
  }
  expect(opensWithJob("deploy.sh is broken")).toBe(false);
  expect(opensWithJob("test/fixtures are stale")).toBe(false);
});

// Review round 2 of the two-actions follow-up. 1a: a slash stops a verb only when the next segment is not an action
// verb. 1b: a hyphenated file named like a verb is not an action clause either.
test("1a: verbs joined by a slash still count as one action clause", () => {
  expect(classify("deploy/rollback the payments service")).toMatchObject({ clarity_score: 2 });
  expect(classify("deploy/rollback the payments service").missing).not.toContain("action");
  for (const p of ["fix/refactor the parser in src/parse.ts", "add/remove the dark-mode toggle in Settings.tsx"]) {
    expect(classify(p)).toMatchObject({ clarity_score: 3, gate: "light_rewrite" });
    expect(classify(p).missing).not.toContain("action");
  }
  expect(opensWithJob("deploy/rollback it")).toBe(true);
  expect(opensWithJob("add/remove the toggle")).toBe(true);
  expect(controlMessage("no, add/remove the toggle")).toBeNull(); // a new task, classified
});

test("1a: a slash path named like a verb is still not an action clause", () => {
  expect(opensWithJob("test/fixtures are stale")).toBe(false);
  expect(opensWithJob("build/x.ts is stale")).toBe(false);
  expect(opensWithJob("deploy/ scripts are stale")).toBe(false);
  expect(opensWithJob("test/run.py is stale")).toBe(false); // the next segment is a file, not the verb "run"
});

// Round 3: a chain of three or more slash-joined verbs counts like a pair; paths that merely start with verbs do not.
test("1a: a chain of slash-joined verbs counts as one action clause", () => {
  const add = classify("add/remove/rename the columns in table.ts");
  expect(add).toMatchObject({ clarity_score: 3, gate: "light_rewrite" });
  expect(add.missing).not.toContain("action");
  for (const p of ["deploy/rollback/restore the payments service", "build/test/deploy the app"]) {
    expect(classify(p).clarity_score).toBe(2);
    expect(classify(p).missing).not.toContain("action");
  }
  expect(opensWithJob("add/remove/rename it")).toBe(true);
  expect(opensWithJob("deploy/rollback it")).toBe(true);
  expect(opensWithJob("fix it")).toBe(true);
  expect(controlMessage("no, add/remove/rename it")).toBeNull();
});

test("1a: paths and files that start with verbs stay out, chains included", () => {
  for (const p of [
    "build/test/x.ts", "fix/test-utils.ts", "build/x.ts", "test/fixtures", "deploy/ scripts", "test-utils.ts",
    "deploy/rollback.sh", "test/build/run.py",
  ]) {
    expect(opensWithJob(`${p} is stale`)).toBe(false);
  }
});

test("1a: a long slash chain is still fast", () => {
  const chain = "add" + "/remove".repeat(100_000);
  const t0 = performance.now();
  expect(opensWithJob(`${chain} it`)).toBe(true);
  expect(opensWithJob(`${chain}.ts is stale`)).toBe(false);
  // ponytail: 500 links, since classify() itself grows with the square of the length (older than the job regex);
  // the two opensWithJob lines above are what would catch a regex blow-up.
  expect(classify(`${"add" + "/remove".repeat(500)} the columns in table.ts`).missing).not.toContain("action");
  expect(performance.now() - t0).toBeLessThan(1000);
});

test("1b: a hyphenated file named like a verb is not an action clause", () => {
  expect(opensWithJob("test-utils.ts is stale")).toBe(false);
  expect(opensWithJob("set-up the CI")).toBe(true); // a hyphen with no file extension is still a verb
  for (const p of ["test-utils.ts is broken, fix it", "deploy-prod.sh fails on npm ci, fix it"]) {
    expect(classify(p).second_type).toBeNull();
    // every other check passes, so 5 means one action clause (two would score 4)
    expect(classify(`${p}, only that file, npm test must pass`).clarity_score).toBe(5);
  }
});

test("a verb ending a sentence still counts as an action clause", () => {
  const one = "fix the TypeError in src/cart.ts:42, only that function, npm test must pass";
  expect(classify(one).clarity_score).toBe(5);
  expect(classify(`${one}. Then deploy.`).clarity_score).toBe(4); // two clauses: fix, deploy
  expect(opensWithJob("deploy.")).toBe(true);
  expect(opensWithJob("fix it.")).toBe(true);
});

test("three action clauses still miss 'action'", () => {
  expect(classify("rename getUser in api/users.ts, add a test for it and update the README").missing).toContain("action");
});

test("two action clauses still lose the one-action clarity point", () => {
  const r = classify("rename getUser in api/users.ts and add a test for it, only that function, npm test must pass");
  expect(r).toMatchObject({ clarity_score: 4, ambiguity: "partly_clear" });
  expect(r.missing).not.toContain("action");
});

test("vague but nothing missing: no question (finding 5)", () => {
  for (const p of ["should we use Redis or Postgres for the session store?", "explain what a closure is in JavaScript"]) {
    const r = classify(p);
    expect(r.missing).toEqual([]);
    expect(r.modifiers).not.toContain("ask_one_question");
    expect(r.modifiers).not.toContain("interview");
  }
});

test("a question passes the done-check and scope checks it cannot have (finding 5)", () => {
  expect(classify("should we use Redis or Postgres for the session store?").clarity_score).toBe(4);
  expect(classify("where is the rate limiter configured?").clarity_score).toBe(4);
});

test("vague and large asks for an interview, not one question (finding 3)", () => {
  for (const p of ["rewrite the entire auth system, make it better", "redesign the whole checkout flow somehow"]) {
    const r = classify(p);
    expect(r.size).toBe("large");
    expect(r.modifiers).toContain("interview");
    expect(r.modifiers).not.toContain("ask_one_question");
  }
});

test("a question about a fix-type task is an answer (finding 6)", () => {
  expect(classify("is the upload handler vulnerable to path traversal?")).toMatchObject({ task_type: "security", output_kind: "answer" });
  expect(classify("why is the build so slow on CI?").output_kind).toBe("answer");
});

test("debug, security and data_script briefs need a done-check (finding 7)", () => {
  expect(classify("the worker crashes randomly overnight and I have no idea why").missing).toContain("done_check");
  expect(classify("audit the auth middleware for privilege escalation").missing).toContain("done_check");
  expect(classify("write a python script to parse the access logs CSV and sum bytes per IP").missing).toContain("done_check");
});

test("a done-check clause is not a second job (finding 13)", () => {
  expect(classify("fix the null check in parser.ts:12, test suite must pass, only that function").clarity_score).toBe(5);
  expect(classify("fix the bug in parser.ts:12 and make sure npm test passes").second_type).toBeNull();
});

test("a done-check clause does not score task types", () => {
  // "test suite" would otherwise make tests a close rival of bug_fix
  expect(classify("fix the null check in parser.ts:12, test suite must pass, only that function")).toMatchObject({
    task_type: "bug_fix",
    decided_by: "rules",
  });
});

// N4: only the done-check words are left out of type scoring, never the clause's action.
const N4: [string, TaskType][] = [
  ["in api/users.ts, rename getUser to fetchUser so npm test passes, only that function", "quick_edit"],
  ["for the cart page, fix the TypeError at src/cart.ts:42 until npm test passes", "bug_fix"],
  ["in session.ts, refactor the token refresh so the existing tests pass", "refactor"],
];
for (const [prompt, type] of N4) {
  test(`N4: a done-check in the action's clause keeps the action: ${prompt}`, () => {
    expect(classify(prompt).task_type).toBe(type);
  });
}

test("a schema change is not writing; the bare word 'email' is not a writing signal (finding 8)", () => {
  expect(classify("drop the email column from users").task_type).toBe("migration");
  expect(classify("write an email to the team about the outage").task_type).toBe("writing");
});

test("non-ASCII file names are targets (finding 14)", () => {
  expect(classify("fix the crash in src/café.ts").mentions.files).toEqual(["src/café.ts"]);
  expect(classify("rename the heading in docs/日本語.md").mentions.files).toEqual(["docs/日本語.md"]);
});

test("one trigger signal: confidence below 0.7, needs_model (lead decision 5)", () => {
  const r = classify("fix the login"); // only "fix" fires
  expect(r.task_type).toBe("bug_fix");
  expect(r.confidence).toBeLessThan(0.7);
  expect(r.decided_by).toBe("needs_model");
});

// ---- The pipeline's Haiku call picks the type (P1-1 follow-up) ----

test("haiku: a needs_model prompt rebuilt for the chosen type, rules scored 0", () => {
  const rules = classify("hmm, what now");
  expect(rules.decided_by).toBe("needs_model");
  const r = classify("hmm, what now", { task_type: "concept_question" });
  const want = RULES.types.concept_question;
  expect(r).toMatchObject({
    decided_by: "haiku",
    task_type: "concept_question",
    framework: want.framework,
    tier_hint: want.tier,
    output_kind: want.output,
    confidence: rules.confidence, // stays the rules' own figure
  });
});

test("haiku: a needs_model prompt with rules points rebuilt for the chosen type", () => {
  expect(classify("fix the login").decided_by).toBe("needs_model");
  const r = classify("fix the login", { task_type: "security" });
  const want = RULES.types.security;
  expect(r).toMatchObject({ decided_by: "haiku", task_type: "security", framework: want.framework, tier_hint: want.tier, output_kind: want.output });
  expect(r.modifiers).toContain("hypotheses_first"); // type-derived fields follow the chosen type
  expect(r.missing).toEqual(["target", "scope", "done_check"]);
});

test("haiku: second_type is kept when valid and different, else null", () => {
  const p = "migrate utils.py to TypeScript and write a commit message";
  expect(classify(p, { task_type: "migration", second_type: "housekeeping" }).second_type).toBe("housekeeping");
  expect(classify(p, { task_type: "migration", second_type: "migration" }).second_type).toBeNull();
  expect(classify(p, { task_type: "migration" }).second_type).toBeNull();
  expect(classify(p, { task_type: "migration", second_type: "bogus" as TaskType }).second_type).toBeNull();
});

test("haiku: an unknown task_type string gives the rules' own result", () => {
  for (const p of ["fix the login", "hmm, what now", "migrate utils.py to TypeScript and write a commit message"]) {
    expect(classify(p, { task_type: "bogus" as TaskType, second_type: "housekeeping" })).toEqual(classify(p));
  }
});

// ---- Config ----

const TASK_TYPES: TaskType[] = [
  "quick_edit", "bug_fix", "debug", "performance", "security", "feature", "ui_change", "api_integration", "refactor",
  "migration", "tests", "codebase_question", "concept_question", "design_decision", "planning", "code_review",
  "writing", "data_script", "devops_config", "housekeeping",
];

test("rules.json has every task type, and only valid values", () => {
  expect(Object.keys(RULES.types).sort()).toEqual([...TASK_TYPES].sort());
  for (const t of Object.values(RULES.types)) {
    expect(["RTF", "RISEN", "CRISPE", "CO-STAR", "Investigate", "Spec", "Teach", "Plan"]).toContain(t.framework);
    expect(["haiku", "sonnet", "opus", "fable"]).toContain(t.tier);
    expect(["code_change", "answer", "plan", "document", "command"]).toContain(t.output);
    expect(Object.keys(t.signals).length).toBeGreaterThan(0);
  }
});

test("rules.json patterns have no edge spaces (the whole-word match would never fire)", () => {
  const bad: string[] = [];
  const walk = (o: unknown, path: string): void => {
    if (typeof o === "string" && o !== o.trim()) bad.push(path);
    else if (o && typeof o === "object")
      for (const [k, v] of Object.entries(o)) {
        if (k !== k.trim()) bad.push(`${path}.${k}`);
        walk(v, `${path}.${k}`);
      }
  };
  walk(RULES, "rules");
  expect(bad).toEqual([]);
});

test("a design question that names its options is missing nothing", () => {
  expect(classify("should we use Redis or Postgres for the session store?").missing).toEqual([]);
});

test("classify is fast: under 1 ms per prompt", () => {
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) for (const [, p] of BY_TYPE) classify(p);
  expect((performance.now() - t0) / (200 * BY_TYPE.length)).toBeLessThan(1);
});
