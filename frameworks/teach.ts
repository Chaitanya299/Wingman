// frameworks/teach.ts: Teach (ours): what to explain, what the developer already knows, an analogy, a small
// example. Learning a concept or a part of the codebase.
import { goal, pointers, type Template } from "./slots.ts";

export const teach: Template = {
  framework: "Teach",
  slots: [
    goal("Which concept or part of the code do you want explained?"),
    { tag: "known", why: "what the developer already knows, from an answer" },
    pointers,
    {
      tag: "output",
      full: true,
      fill: () =>
        "Explain it in plain words first, with an analogy if one fits, then one small example from this codebase with file references. Do not change any code.",
      why: "explanation first, then an example from this repo",
    },
  ],
};
