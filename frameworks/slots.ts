// frameworks/slots.ts: the shape every framework template shares, and the wording helpers they reuse.
// Slot schema: docs/sprint4/plan/06-classifier-and-frameworks.md (The slot schema), cut to ADR-0010: a slot opens
// from the developer's answer to the one question, or is one of the framework's own steps.
import type { AskSlot, ClassifierResult, Framework, TaskType, Workflow } from "../engine/types.ts";

/** What a template may read. Every value comes from the developer or the local repo; nothing is made up. */
export interface Ctx {
  result: ClassifierResult;
  /** The developer's answers, keyed by the question's slot. An empty answer means asked and skipped. */
  answers: Record<string, string>;
  /** Up to five pointers from the context manager: bare repo paths, optionally with :line; the rewriter drops anything else. */
  pointers: string[];
  /** The project's own test or build commands, e.g. "npm test -- auth". */
  checks: string[];
  /** A file that already does what is asked, to copy. */
  example_file?: string;
  /** The scout subagent's report, for repo-wide prompts. */
  scout_summary?: string;
}

export interface Slot {
  /** The tag the slot prints as, e.g. "done_when". */
  tag: string;
  /** Takes the developer's answer to the question about one of these slots. Only an answer opens it on its own. */
  when?: AskSlot[];
  /** One of the framework's own steps: in every brief, from `fill`, unless an answer took the slot. */
  step?: true;
  /** The wording; null or false when this kind of task has nothing to add here. */
  fill?: (c: Ctx) => string | null | false;
  /** Shown on the review screen next to what was added. */
  why: string;
}

export interface Template {
  framework: Framework;
  slots: Slot[];
}

/** The template question per slot: used when the classifier's own wording fails the question check. */
export const ASK: Record<AskSlot, string> = {
  value: "What exact value should it use (for example a separator, a threshold or a currency)?",
  target: "Which file, function or command is this about?",
  symptom: "What goes wrong, and when? Paste the error if there is one.",
  repro: "How do you make it happen?",
  options: "Which options are you choosing between?",
  audience: "Who will read it, and what should they do after reading it?",
  sample: "Paste a few lines of sample input and the output you expect from them.",
};

/** The project's check commands in code spans, or null when none is known. */
export const runs = (c: Ctx) => (c.checks.length ? c.checks.map((x) => `\`${x}\``).join(" and ") : null);

/** "`npm test` passes", "`a` and `b` pass", or the fallback clause when no check is known. */
export const passes = (c: Ctx, fallback: string) =>
  c.checks.length === 1 ? `${runs(c)} passes` : c.checks.length ? `${runs(c)} pass` : fallback;

// task_type is null unless the type is measured reliable (ADR-0010), so the wording falls back to the type the
// workflow usually means. A change has no single usual type; its templates keep generic wording for null.
const USUAL: Partial<Record<Workflow | "unknown", TaskType>> = { diagnose: "debug", question: "codebase_question", review: "code_review" };

/** The type the wording follows: the measured type, else the workflow's usual one, else null. */
export const task = (c: Ctx): TaskType | null => c.result.task_type ?? USUAL[c.result.workflow] ?? null;

/** The prompt asks for a code change; a question, plan or document gets no build steps. */
export const code = (c: Ctx) => c.result.output_kind === "code_change";
/** It changes something: code, or a command it runs. */
export const changes = (c: Ctx) => code(c) || c.result.output_kind === "command";

/** This task type's wording from a table, or null when the table has none or there is no type. */
export const byTask = (c: Ctx, table: Partial<Record<TaskType, string>>) => {
  const t = task(c);
  return t ? (table[t] ?? null) : null;
};

// Slots most frameworks share. Each template lists them where it wants them.

export const pointers: Slot = {
  tag: "pointers",
  when: ["target"],
  step: true,
  fill: (c) => (c.pointers.length ? c.pointers.join(" ") : null),
  why: "where to look, from the pointer index",
};

export const example: Slot = {
  tag: "example",
  step: true,
  fill: (c) => (c.example_file ? `Follow the pattern in \`${c.example_file}\`.` : null),
  why: "a file in the repo that already does this",
};

export const symptom: Slot = { tag: "symptom", when: ["symptom"], why: "what goes wrong, from your answer" };

/** The check step. Left out when the prompt already names a check (the rules' `has_check`). */
export const doneWhen = (fill: (c: Ctx) => string | null | false): Slot => ({
  tag: "done_when",
  step: true,
  fill: (c) => !c.result.mentions.has_check && fill(c),
  why: "no check in the prompt",
});
