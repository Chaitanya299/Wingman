// frameworks/rtf.ts: Minimal (RTF): role, task, format. Small, clear jobs that need one or two missing facts:
// quick edits, codebase questions, code review, data scripts, housekeeping. The task is the original itself.
import { byTask, goal, passes, pointers, task, type Template } from "./slots.ts";

export const rtf: Template = {
  framework: "RTF",
  slots: [
    goal("What exactly do you want done, and in which file or command?"),
    {
      tag: "sample",
      when: ["sample"],
      required: ["data_script"],
      why: "a data script needs a sample input and output",
    },
    {
      ...pointers,
      required: ["quick_edit"],
      ask: "Which file or function should change?",
    },
    {
      tag: "output",
      full: true,
      fill: (c) =>
        byTask(c, {
          codebase_question: "Answer with file and line references. Do not change any code.",
          code_review:
            "Report only real problems: bugs, security holes and broken requirements, each with file, line and why. Skip style. Do not change any code.",
        }),
      why: "the answer's format for this kind of task",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: (c) =>
        task(c) === "quick_edit"
          ? `${passes(c, "The tests that cover the changed file pass")}. Show the output.`
          : task(c) === "data_script"
            ? "Run it on a small sample and show the input and the output."
            : null,
      why: "no check in the prompt",
    },
    {
      tag: "out_of_scope",
      when: ["scope"],
      fill: (c) => (task(c) === "quick_edit" ? "Other changes in the same files." : null),
      why: "scope not stated",
    },
  ],
};
