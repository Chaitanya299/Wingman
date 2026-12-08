// engine/gate.test.ts: control messages are sent as written and never reach the classifier (plan/06, The gate);
// everything else gets layer 1's facts (ADR-0010). Every prompt here is made up.
import { expect, test } from "bun:test";
import { controlMessage, decide, type PassReason } from "./gate.ts";

const FAKE_KEY = "sk-ant-api03-FAKEFAKEFAKEFAKEFAKEFAKE"; // matches hasSecret's shape; not a real key
const PASTE = "fix this:\n```\nTypeError: x is undefined\n    at main (src/app.ts:3)\n```";

// [prompt, Claude's last reply or undefined, expected reason or null (= classify it)]
const CASES: [string, string | undefined, PassReason | null][] = [
  ["/review the auth diff", undefined, "command"],
  ["/compact", undefined, "command"],
  ["/", undefined, "command"], // a bare slash is a control message (finding 14)
  ["/Users/me/app is broken", undefined, null], // a path, not a command (plugin rule)
  ["*send this exactly as typed", undefined, "bypass"],
  ["**Bug:** login fails on safari", undefined, null], // bold, not the bypass
  ["!git status", undefined, "bash"],
  ["yes", undefined, "ack"],
  ["continue", undefined, "ack"],
  ["ok go ahead", undefined, "ack"],
  ["option 2", undefined, "ack"],
  ["b", undefined, "ack"],
  ["use option 2", undefined, "reply"],
  ["go with b", undefined, "reply"],
  ["the second one", undefined, "reply"],
  ["yes but only the docs", "Should I update the tests too?", "reply"],
  ["keep it for now", "Do you want me to delete the old file?", "reply"],
  ["add the separators to that output", "Anything else?", null], // a fresh task, not an answer
  ["[Image #1] fix this", undefined, "image"],
  ["<system-reminder>todo list changed</system-reminder>", undefined, "tag"],
  ["/new", undefined, "wingman"],
  ["/set tier opus", undefined, "wingman"],
  [`use ${FAKE_KEY} for the test client`, undefined, "secret"],
  [`/deploy --token ${FAKE_KEY}`, undefined, "secret"], // a secret wins over every other reason
  [`*${FAKE_KEY}`, undefined, "secret"],
  [PASTE, undefined, "paste"],
  ["add retries to the uploader ".repeat(80), undefined, "too-long"],
  ["fix the login", undefined, null],
  ["rename getUser to fetchUser in api/users.ts", undefined, null],
];

for (const [prompt, lastReply, want] of CASES) {
  test(`controlMessage ${JSON.stringify(prompt.slice(0, 40))} -> ${want}`, () => {
    expect(controlMessage(prompt, { last_reply: lastReply })?.reason ?? null).toBe(want);
  });
}

test("the bypass prefix is stripped from the text that is sent", () => {
  expect(controlMessage("*send this exactly as typed")).toEqual({ reason: "bypass", text: "send this exactly as typed" });
});

test("a bypass with a secret still loses its '*' (finding 14)", () => {
  expect(controlMessage(`*use ${FAKE_KEY} here`)).toEqual({ reason: "secret", text: `use ${FAKE_KEY} here` });
});

test("a reply word followed by a new task is classified, not passed through (finding 14)", () => {
  expect(controlMessage("no, fix the login instead")).toBeNull();
  expect(controlMessage("ok, add a retry to the uploader")).toBeNull();
  expect(controlMessage("yes, use option 2")?.reason).toBe("reply");
  expect(controlMessage("no thanks")?.reason).toBe("ack");
});

// N3: right after Claude's question, a short yes/no reply stays a reply even when it carries a task
// (plugin rewrite.test.ts:109; the sprint 3 failure at checks.js:318-319).
const N3: [string, string][] = [
  ["Yes, build Phase 6", "Should I build Phase 6 now, or commit what is done first?"],
  ["yes, add the tests too", "Should I add tests for this as well?"],
  ["no, fix the login instead", "Should I fix the signup form?"],
];
for (const [prompt, lastReply] of N3) {
  test(`N3: ${JSON.stringify(prompt)} after Claude's question stays a reply`, () => {
    expect(controlMessage(prompt, { last_reply: lastReply })?.reason).toBe("reply");
  });
}

test("N3: the same reply with no question before it is a new task", () => {
  expect(controlMessage("yes, add the tests too", { last_reply: "Done: the parser now handles empty input." })).toBeNull();
});

test("other control messages are sent unchanged", () => {
  expect(controlMessage("/review the auth diff")?.text).toBe("/review the auth diff");
});

test("the interface can pass its own command list", () => {
  expect(controlMessage("/budget 2", { commands: ["/budget"] })?.reason).toBe("wingman");
  expect(controlMessage("/budget 2")?.reason).toBe("command");
});

// ---- decide(): layer 1 of classifier v2 (ADR-0010) ----

const LONG = "add retries to the uploader and log each attempt in src/upload.ts, ".repeat(30); // over 1,800 characters

test("decide: every control message passes exactly as controlMessage says; a long prompt gets facts", () => {
  for (const [prompt, lastReply, want] of CASES) {
    const d = decide(prompt, { last_reply: lastReply });
    if (want === null || want === "too-long") expect("facts" in d && d.facts.long).toBe(want === "too-long");
    else expect(d).toEqual({ pass_through: controlMessage(prompt, { last_reply: lastReply })! });
  }
});

test("decide: an ordinary prompt gets layer 1's facts", () => {
  const d = decide("fix the login in src/auth.ts");
  expect(d).toEqual({
    facts: {
      mentions: { files: ["src/auth.ts"], symbols: [], has_check: false },
      risk_keywords: true,
      context_need: "named_files",
      domain: "backend",
      command: false,
      two_actions: false,
      long: false,
    },
  });
});

test("decide: a long prompt is classified for the model choice and the risk floor (Check, never rewrite)", () => {
  expect(controlMessage(LONG)?.reason).toBe("too-long"); // the eval's view is unchanged
  const d = decide(LONG);
  expect("facts" in d && d.facts).toMatchObject({ long: true, mentions: { files: ["src/upload.ts"] } });
  const risky = decide(`${LONG} then drop the old sessions table`);
  expect("facts" in risky && risky.facts.risk_keywords).toBe(true);
});

test("decide: a secret still wins over a long prompt, and is never classified", () => {
  const d = decide(`use ${FAKE_KEY} for the test client. ${LONG}`);
  expect(d).toEqual({ pass_through: { reason: "secret", text: `use ${FAKE_KEY} for the test client. ${LONG}` } });
  expect(decide(`use ${FAKE_KEY} for the test client`)).toEqual({
    pass_through: { reason: "secret", text: `use ${FAKE_KEY} for the test client` },
  });
});

test("decide: a long paste still passes as typed", () => {
  for (const paste of [`${LONG}\n\`\`\`\nTypeError: x is undefined\n\`\`\``, `${LONG}\n${"at main (src/app.ts:3)\n".repeat(41)}`]) {
    expect(controlMessage(paste)?.reason).toBe("too-long");
    expect(decide(paste)).toEqual({ pass_through: { reason: "paste", text: paste } });
  }
});

test("decide: a 50,000-character prompt takes under 50 ms", () => {
  const big = "fix the TypeError in src/cart.ts:42, then add a test for getUser; ".repeat(800).slice(0, 50_000);
  decide("warm up");
  const t0 = performance.now();
  const d = decide(big);
  expect(performance.now() - t0).toBeLessThan(50);
  expect("facts" in d && d.facts.long).toBe(true);
});
