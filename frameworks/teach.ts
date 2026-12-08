// frameworks/teach.ts: Teach (ours): what to explain, an analogy, a small example. Learning a concept or a part of
// the codebase.
import { pointers, type Template } from "./slots.ts";

export const teach: Template = {
  framework: "Teach",
  slots: [
    pointers,
    {
      tag: "output",
      step: true,
      fill: () =>
        "Explain it in plain words first, with an analogy if one fits, then one small example from this codebase with file references. Do not change any code.",
      why: "explanation first, then an example from this repo",
    },
  ],
};
