// frameworks/plan.ts: Plan (ours): goal, steps, order and dependencies, risks. Breaking big work into steps before
// any code. A migration plans first, then does one step at a time (RISEN per step).
import { doneWhen, passes, pointers, task, type Template } from "./slots.ts";

export const plan: Template = {
  framework: "Plan",
  slots: [
    pointers,
    {
      // Tagged "plan" so a risky-change or large-task plan line never repeats it.
      tag: "plan",
      step: true,
      fill: (c) =>
        task(c) === "migration"
          ? "Start with a numbered plan (order, dependencies, a check per step, risks), then do one step at a time, keeping the code working."
          : "Reply with a numbered plan (order, dependencies, a check per step, risks). Do not change any code yet.",
      why: "steps, order and risks before any code",
    },
    doneWhen((c) => (task(c) === "migration" ? `${passes(c, "The tests pass")} after each step. Show the output.` : null)),
  ],
};
