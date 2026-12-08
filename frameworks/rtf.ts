// frameworks/rtf.ts: Minimal (RTF): role, task, format. Small, clear jobs: quick edits, codebase questions, code
// review, data scripts, housekeeping. The task is the original itself.
import { byTask, doneWhen, passes, pointers, task, type Template } from "./slots.ts";

export const rtf: Template = {
  framework: "RTF",
  slots: [
    { tag: "sample", when: ["sample"], why: "a sample input and output, from your answer" },
    pointers,
    {
      tag: "output",
      step: true,
      fill: (c) =>
        byTask(c, {
          codebase_question: "Answer with file and line references. Do not change any code.",
          code_review:
            "Report only real problems: bugs, security holes and broken requirements, each with file, line and why. Skip style. Do not change any code.",
        }),
      why: "the answer's format for this kind of task",
    },
    doneWhen((c) =>
      task(c) === "quick_edit"
        ? `${passes(c, "The tests that cover the changed file pass")}. Show the output.`
        : task(c) === "data_script"
          ? "Run it on a small sample and show the input and the output."
          : null,
    ),
  ],
};
