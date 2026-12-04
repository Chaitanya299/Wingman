// frameworks/investigate.ts: Investigate (ours): symptom, how to reproduce, hypotheses, evidence, fix, proof.
// Bugs whose cause is unknown, performance, security. A prompt that only asks why gets the cause, not a fix.
import { byTask, code as fixing, goal, pointers, runs, symptom, task, type Template } from "./slots.ts";

export const investigate: Template = {
  framework: "Investigate",
  slots: [
    goal("What do you want: the cause explained, or the cause found and fixed?"),
    symptom,
    { tag: "reproduce", when: ["repro"], why: "no way to reproduce it given" },
    pointers,
    {
      tag: "hypotheses",
      full: true,
      fill: (c) =>
        byTask(c, {
          debug: "List the likely causes and the evidence that would confirm or rule out each, then check them before changing code.",
          performance: "List where the time or memory could go, then measure before changing anything.",
          security: "List how this could be exploited, and confirm each with a test or a concrete input.",
        }),
      why: "cause unknown: hypotheses before acting",
    },
    {
      tag: "workflow",
      full: true,
      fill: (c) =>
        fixing(c)
          ? byTask(c, {
              debug: "The fix targets the confirmed cause and comes with a test that fails without it.",
              performance: "Work on the biggest measured cost first.",
              security: "The fix closes the hole where untrusted input enters and comes with a test for the exploit.",
            })
          : "Report what you find with file and line references and the evidence for each point. Do not change any code yet.",
      why: "evidence before a fix",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: (c) =>
        !fixing(c)
          ? null
          : task(c) === "performance"
            ? `The same measurement before and after, and ${runs(c) ?? "the existing tests"} pass. Show both.`
            : `The new test and ${runs(c) ?? "the existing tests"} pass. Show the output.`,
      why: "no check in the prompt",
    },
    {
      tag: "out_of_scope",
      when: ["scope"],
      fill: (c) => (fixing(c) ? (task(c) === "performance" ? "Behaviour changes." : "Refactors and dependency changes.") : null),
      why: "scope not stated",
    },
  ],
};
