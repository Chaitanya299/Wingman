// frameworks/crispe.ts: CRISPE: capacity, request, insight, statement, personality, experiments. Open
// questions with several possible answers (design decisions). The experiments slot is the options to compare.
import { pointers, type Template } from "./slots.ts";

export const crispe: Template = {
  framework: "CRISPE",
  slots: [
    pointers,
    {
      tag: "options",
      when: ["options"],
      step: true,
      fill: () =>
        "Compare two or three approaches that fit this codebase, with their trade-offs, then recommend one and say why. Do not change any code yet.",
      why: "several possible answers: compare before choosing",
    },
  ],
};
