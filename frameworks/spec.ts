// frameworks/spec.ts: Spec (ours): goal, pattern to copy, steps, check; no out of scope, since scope stays as typed
// (ADR-0010). New features, UI changes, API and integration work. Acceptance criteria only come from the developer.
import { byTask, code, doneWhen, example, passes, pointers, runs, task, type Template } from "./slots.ts";

export const spec: Template = {
  framework: "Spec",
  slots: [
    pointers,
    example,
    {
      tag: "workflow",
      step: true,
      fill: (c) =>
        code(c) &&
        (byTask(c, {
          ui_change: "Check the change in the browser before finishing.",
          api_integration: "Check the service's current docs before writing the client code, and add tests for the new behaviour.",
        }) ??
          "Add tests for the new behaviour along with the code."),
      why: "the steps this kind of task needs",
    },
    doneWhen((c) =>
      !code(c)
        ? null
        : task(c) === "ui_change"
          ? `${c.checks.length ? `${passes(c, "")}. ` : ""}Show the changed screen: a screenshot or a short description.`
          : `The new tests and ${runs(c) ?? "the existing tests"} pass. Show the output.`,
    ),
  ],
};
