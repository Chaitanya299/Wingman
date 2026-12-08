// frameworks/risen.ts: RISEN: role, instructions, steps, end goal; no narrowing, since scope stays as typed (ADR-0010).
// Building and changing code with a known shape: bug fixes with a known cause, refactors, tests, DevOps and config, one
// step of a migration.
import { byTask, changes, code, doneWhen, example, passes, pointers, runs, symptom, task, type Template } from "./slots.ts";

export const risen: Template = {
  framework: "RISEN",
  slots: [
    symptom,
    pointers,
    example,
    {
      tag: "workflow",
      step: true,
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
    doneWhen((c) =>
      !code(c)
        ? changes(c) && "Show the output that proves it worked."
        : (byTask(c, {
            bug_fix: `The new test and ${runs(c) ?? "the existing tests"} pass. Show the output.`,
            refactor: `${passes(c, "The existing tests pass")}. Show the output.`,
            tests: `${passes(c, "The new tests pass")}. Show the output.`,
            devops_config: `${passes(c, "The validator or dry run passes")}. Show the output.`,
            migration: `${passes(c, "The tests pass")} after each step. Show the output.`,
          }) ?? (task(c) ? null : `${passes(c, "The tests that cover the change pass")}. Show the output.`)),
    ),
  ],
};
