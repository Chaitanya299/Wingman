// frameworks/spec.ts: Spec (ours): goal, acceptance criteria, pattern to copy, out of scope, check.
// New features, UI changes, API and integration work. Acceptance criteria only ever come from the developer.
import { byTask, code, example, goal, passes, pointers, runs, type Template } from "./slots.ts";

export const spec: Template = {
  framework: "Spec",
  slots: [
    goal("What should the feature do, in one sentence?"),
    {
      tag: "acceptance",
      when: ["done_check"],
      required: true,
      ask: "What must be true when this is done? List the cases that must work.",
      why: "only the developer knows what done means",
    },
    pointers,
    example,
    {
      tag: "workflow",
      full: true,
      fill: (c) =>
        code(c) &&
        byTask(c, {
          feature: "Add tests for the new behaviour along with the code.",
          ui_change: "Check the change in the browser before finishing.",
          api_integration: "Check the service's current docs before writing the client code, and add tests for the new behaviour.",
        }),
      why: "the steps this kind of task needs",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: (c) =>
        !code(c)
          ? null
          : c.result.task_type === "ui_change"
            ? `${c.checks.length ? `${passes(c, "")}. ` : ""}Show the changed screen: a screenshot or a short description.`
            : `The new tests and ${runs(c) ?? "the existing tests"} pass. Show the output.`,
      why: "no check in the prompt",
    },
    {
      tag: "out_of_scope",
      when: ["scope"],
      fill: (c) => code(c) && (c.result.task_type === "ui_change" ? "Other pages and components." : "Unrelated refactors."),
      why: "scope not stated",
    },
  ],
};
