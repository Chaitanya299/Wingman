// frameworks/slots.ts: the shape every framework template shares, and the wording helpers they reuse.
// Slot schema: docs/sprint4/plan/06-classifier-and-frameworks.md (The slot schema).
import type { ClassifierResult, Framework, MissingFact, TaskType } from "../engine/types.ts";

/** What a template may read. Every value comes from the developer or the local repo; nothing is made up. */
export interface Ctx {
  result: ClassifierResult;
  /** A full rewrite, so the framework's own steps (`Slot.full`) are in the brief too. */
  full: boolean;
  /** The developer's answers to questions, keyed by the slot's tag. An empty answer means asked and skipped. */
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
  /** Opens the slot when the classifier lists one of these facts in `missing`, in any rewrite. Only these
   *  facts are ever asked about. A slot without `when` fills from an answer or as a full rewrite's own step. */
  when?: MissingFact[];
  /** Opens the slot on every full rewrite: the framework's own steps, which the prompt never has. */
  full?: true;
  /** No value and no answer yet: ask `ask` instead of guessing. `true` for every task type, or a list. */
  required?: true | TaskType[];
  /** The question for this slot, in the developer's terms; `ASK` for its fact when unset. */
  ask?: string;
  /** The wording; null or false when this task type has nothing to add here. */
  fill?: (c: Ctx) => string | null | false;
  /** Shown on the review screen next to what was added. */
  why: string;
}

export interface Template {
  framework: Framework;
  slots: Slot[];
}

/** The question for each fact a prompt can lack, unless the slot words its own. */
export const ASK: Record<MissingFact, string> = {
  action: "What exactly do you want done?",
  target: "Which file, function or command is this about?",
  scope: "What should this change leave alone?",
  done_check: "How will you know it works: a test, a command, or the output you expect?",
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

export const task = (c: Ctx) => c.result.task_type;

/** The prompt asks for a code change; a question, plan or document gets no build steps. */
export const code = (c: Ctx) => c.result.output_kind === "code_change";
/** It changes something: code, or a command it runs. */
export const changes = (c: Ctx) => code(c) || c.result.output_kind === "command";

/** This task type's wording from a table, or null when the table has none. */
export const byTask = (c: Ctx, table: Partial<Record<TaskType, string>>) => table[task(c)] ?? null;

// Slots most frameworks share. Each template lists them where it wants them.

/** The action, asked for when the prompt had none or two (`action` missing). */
export const goal = (ask: string): Slot => ({ tag: "goal", when: ["action"], required: true, ask, why: "no single clear action" });

export const pointers: Slot = {
  tag: "pointers",
  when: ["target"],
  full: true,
  fill: (c) => (c.pointers.length ? c.pointers.join(" ") : null),
  why: "where to look, from the pointer index",
};

export const example: Slot = {
  tag: "example",
  full: true,
  fill: (c) => (c.example_file ? `Follow the pattern in \`${c.example_file}\`.` : null),
  why: "a file in the repo that already does this",
};

export const symptom: Slot = {
  tag: "symptom",
  when: ["symptom"],
  required: true,
  why: "no symptom in the prompt",
};
