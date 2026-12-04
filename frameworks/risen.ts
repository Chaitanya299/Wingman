// frameworks/risen.ts: RISEN: role, instructions, steps, end goal, narrowing. Building and changing code with
// a known shape: bug fixes with a known cause, refactors, tests, DevOps and config, one step of a migration.
import { byTask, changes, code, example, goal, passes, pointers, runs, symptom, type Template } from "./slots.ts";

export const risen: Template = {
  framework: "RISEN",
  slots: [
    goal("What should be different when this is done?"),
    symptom,
    pointers,
    example,
    {
      tag: "workflow",
      full: true,
      fill: (c) =>
        code(c) &&
        byTask(c, {
          bug_fix: "Reproduce with a failing test first, then fix the root cause.",
          refactor: "Behaviour must not change: run the tests before you start and after each step.",
          tests: `${c.example_file ? "" : "Copy the style of the nearest existing test. "}Check each new test fails when the code it covers breaks.`,
          devops_config: "Check the change with the tool's own validator or a dry run where one exists.",
          migration: "One step at a time, with the code working after each.",
        }),
      why: "the steps this kind of task needs",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: (c) =>
        !code(c)
          ? changes(c) && "Show the output that proves it worked."
          : byTask(c, {
              // A light rewrite has no workflow, so no "new test" to point back to.
              bug_fix: c.full
                ? `The new test and ${runs(c) ?? "the existing tests"} pass. Show the output.`
                : c.checks.length
                  ? `${passes(c, "")}. Show the output.`
                  : "Show it working: run the changed code or the tests that cover it.",
              refactor: `${passes(c, "The existing tests pass")}. Show the output.`,
              tests: `${passes(c, "The new tests pass")}. Show the output.`,
              devops_config: `${passes(c, "The validator or dry run passes")}. Show the output.`,
              migration: `${passes(c, "The tests pass")} after each step. Show the output.`,
            }),
      why: "no check in the prompt",
    },
    {
      tag: "out_of_scope",
      when: ["scope"],
      fill: (c) =>
        changes(c) &&
        byTask(c, {
          bug_fix: "Refactors and dependency changes.",
          refactor: "Behaviour changes and dependency changes.",
          tests: "Changes to the code under test.",
          devops_config: "Application code.",
          migration: "Feature changes during the migration.",
        }),
      why: "scope not stated",
    },
  ],
};
