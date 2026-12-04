// frameworks/costar.ts: CO-STAR: context, objective, style, tone, audience, response. Writing meant for people:
// READMEs, PR descriptions, docs, release notes. Context is the pointers; the objective is the original.
import { goal, pointers, type Template } from "./slots.ts";

export const costar: Template = {
  framework: "CO-STAR",
  slots: [
    goal("What should this piece of writing do?"),
    {
      tag: "audience",
      when: ["audience"],
      required: true,
      why: "writing depends on its reader",
    },
    { tag: "tone", why: "tone, from the developer's answer" },
    pointers,
    {
      tag: "output",
      full: true,
      fill: () => "Plain words and short sentences. State only facts you can check in the repo or this conversation.",
      why: "no made-up facts in writing for people",
    },
    {
      tag: "done_when",
      when: ["done_check"],
      fill: () => "Every command, path and link in it exists.",
      why: "no check in the prompt",
    },
  ],
};
