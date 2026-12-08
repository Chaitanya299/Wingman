// frameworks/costar.ts: CO-STAR: context, objective, style, tone, audience, response. Writing meant for people:
// READMEs, PR descriptions, docs, release notes. Context is the pointers; the objective is the original.
import { doneWhen, pointers, type Template } from "./slots.ts";

export const costar: Template = {
  framework: "CO-STAR",
  slots: [
    { tag: "audience", when: ["audience"], why: "who reads it, from your answer" },
    pointers,
    {
      tag: "output",
      step: true,
      fill: () => "Plain words and short sentences. State only facts you can check in the repo or this conversation.",
      why: "no made-up facts in writing for people",
    },
    doneWhen(() => "Every command, path and link in it exists."),
  ],
};
