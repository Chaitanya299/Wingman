// frameworks/plan.ts: Plan (ours): goal, constraints, steps, order and dependencies, risks. Breaking big work
// into steps before any code. A migration plans first, then does one step at a time (RISEN per step).
import { goal, passes, pointers, task, type Template } from "./slots.ts";

export const plan: Template = {
  framework: "Plan",
  slots: [
    goal("What is the end result the plan should reach?"),
    { tag: "constraints", why: "limits only the developer knows, from an answer" },
    pointers,
    {
      // Tagged "plan" so a risky-change or large-task plan line never repeats it.
      tag: "plan",
      full: true,
      fill: (c) =>
        task(c) === "migration"
          ? "Start with a numbered plan (order, dependencies, a check per step, risks), then do one step at a time, keeping the code working."
          : "Reply with a numbered plan (order, dependencies, a check per step, risks). Do not change any code yet.",
      why: "steps, order and risks before any code",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: (c) => (task(c) === "migration" ? `${passes(c, "The tests pass")} after each step. Show the output.` : null),
      why: "no check in the prompt",
    },
    {
      tag: "out_of_scope",
      when: ["scope"],
      fill: (c) => (task(c) === "migration" ? "Feature changes during the migration." : null),
      why: "scope not stated",
    },
  ],
};
