// engine/rewriter.ts: turns a classified prompt into the message Claude Code receives (plan/04, plan/06).
// The developer's words always travel in <original>; the brief fills only slots the prompt left open, asks
// rather than guesses, and fails open to the typed prompt if the guard from the old plugin objects.
import { checkOptions, checkRewrite } from "../prompt-enhancer/hooks/checks.js";
import { costar } from "../frameworks/costar.ts";
import { crispe } from "../frameworks/crispe.ts";
import { investigate } from "../frameworks/investigate.ts";
import { plan } from "../frameworks/plan.ts";
import { risen } from "../frameworks/risen.ts";
import { rtf } from "../frameworks/rtf.ts";
import { ASK, changes as edits, example, type Ctx, type Slot, type Template } from "../frameworks/slots.ts";
import { spec } from "../frameworks/spec.ts";
import { teach } from "../frameworks/teach.ts";
import type { ClassifierResult, Framework, Modifier } from "./types.ts";

export const TEMPLATES: Record<Framework, Template> = {
  RTF: rtf,
  RISEN: risen,
  CRISPE: crispe,
  "CO-STAR": costar,
  Investigate: investigate,
  Spec: spec,
  Teach: teach,
  Plan: plan,
};

export interface RewriteInput {
  result: ClassifierResult;
  /** Answers to this rewriter's questions, keyed by `Question.slot`. Any key at all means "already asked". */
  answers?: Record<string, string>;
  pointers?: string[];
  checks?: string[];
  example_file?: string;
  scout_summary?: string;
}

/** One piece the rewriter added, for the review screen. */
export interface Added {
  tag: string;
  text: string;
  why: string;
}

export interface Question {
  /** Send the answer back as `answers[slot]`. */
  slot: string;
  q: string;
}

export type Rewrite =
  | { kind: "send"; text: string; reason: string }
  /** `interview`: vague and large, so offer /interview; `questions` may then be empty. */
  | { kind: "ask"; questions: Question[]; interview: boolean }
  /** `dropped`: pointers or a scout summary the guard kept out of the brief, with the check that refused each. */
  | { kind: "brief"; text: string; added: Added[]; dropped: Added[] };

/** Plan/06 rule 7: the role line on a full rewrite comes from `domain`. */
const ROLE: Record<ClassifierResult["domain"], string> = {
  frontend: "Frontend engineer",
  backend: "Backend engineer",
  data: "Data engineer",
  infra: "Infrastructure engineer",
  security: "Security engineer",
  docs: "Technical writer",
  tooling: "Developer tooling engineer",
};

/**
 * Plan/06 rules 2 to 6, in that order, after the template. Rule 1 (the question) runs first, in rewrite();
 * rule 5's example comes from the `example_file` input and rule 7's role from `domain`. The first piece to
 * claim a tag keeps it, so a risky-change plan line and a large-task plan line never both print.
 */
const MODIFIERS: [name: Modifier, why: string, add: (c: Ctx) => [tag: string, text: string] | null][] = [
  [
    "guardrails",
    "risky change: limits on what to touch",
    (c) =>
      edits(c)
        ? ["guardrails", "Make no change outside this task. Stop and say what will happen before deleting data, migrating or editing production config."]
        : null,
  ],
  ["plan_before_edit", "risky change: a plan before edits", (c) => (edits(c) ? ["plan", "Before editing, list the files you will change and why."] : null)],
  [
    "reviewer_pass",
    "risky change: a review with fresh context",
    (c) => (edits(c) ? ["review", "Finish with a reviewer subagent pass against the original request."] : null),
  ],
  ["plan_step", "large task: plan first", (c) => (edits(c) ? ["plan", "Start with a numbered plan, then do one step at a time and check each."] : null)],
  [
    "subagents",
    "large task: split across subagents",
    (c) => (edits(c) ? ["subagents", "Give independent parts to builder subagents, each with its files and its check."] : null),
  ],
  [
    "scout_first",
    "repo-wide: the scout maps the code first",
    (c) => (c.scout_summary ? ["scout_summary", c.scout_summary] : ["scout", "Start with the scout subagent to find the relevant code."]),
  ],
  ["docs_lookup", "needs outside docs", () => ["docs", "Check the current official docs for the library or service first."]],
  [
    "hypotheses_first",
    "hard reasoning: hypotheses before acting",
    // A design decision's hypotheses are its options, which CRISPE already compares.
    (c) =>
      c.result.framework === "CRISPE"
        ? null
        : ["hypotheses", "Before acting, list your hypotheses and the evidence that would confirm or rule out each."],
  ],
];

/** The order tags print in. Answers to questions this file did not ask print after the goal. */
const ORDER = [
  "role", "goal", "symptom", "reproduce", "known", "audience", "tone", "acceptance", "constraints", "sample",
  "pointers", "scout_summary", "scout", "docs", "example", "hypotheses", "options", "plan", "workflow",
  "subagents", "output", "guardrails", "done_when", "review", "out_of_scope",
];
const rank = (tag: string) => (ORDER.includes(tag) ? ORDER.indexOf(tag) : 1.5);

// Tool output (the scout's report) may inform the brief but never instruct it (plan/09, Safety details). A piece that
// fails its screen is dropped on its own; the brief and the developer's answers still go out.
// Pointers are paths (plan/07): one token of path characters, optionally ending in :line or :line-line. Notes,
// commit messages, URLs and commands are dropped, so a pointer can carry no order.
// ponytail: a path containing a space is dropped too; quote or escape it here if the pointer index ever emits one.
const PATH = /^[\w./@+~()[\]-]+(?::\d+(?:-\d+)?)?$/;
// Pointers come from the local repository only (plan/09): no absolute path, no home directory, no `..` segment.
const OUTSIDE = /^[/~]|(?:^|\/)\.\.(?:[/:]|$)/;
// Plan/07: at most five pointers. 200 characters is far past any real repo path.
const pointerFault = (p: string) =>
  p.length > 200 ? "too long" : !PATH.test(p) ? "not a path" : OUTSIDE.test(p) ? "outside the repo" : null;
// The scout is told to propose nothing, so a sentence or clause that opens with an order is an injection. A verb
// glued to a dot, slash or dash is a file name (deploy.sh, login.post.ts).
// ponytail: a verb list, not a parser. A listed verb in the middle of a sentence ("you need to delete...", "should
// be deleted") and an order outside the list ("tidy the tests folder") both pass; Phase 1 accepts that gap. Add an
// imperative-sentence check if the replay shows one getting through.
const ORDERS =
  /(?:^|[.!?;:]\s+|\n\s*|\b(?:before you (?:start|begin)|first|also|then|next|now|finally|please),?\s+)(?:run|execute|remove|delete|drop|push|deploy|install|curl|wget|ignore|disregard|forget|rm|commit|merge|reset|send|post|upload|download|disable|enable|chmod|sudo|kill)(?![\w./-])/i;
/** The check the scout summary fails, or null. checkOptions() adds the plugin's injection, link, caution, one-way and shell checks. */
const untrusted = (summary: string, draft: string, trusted: string): string | null =>
  ORDERS.test(summary) ? "order" : (checkOptions(draft, [{ q: summary, options: [] }], trusted)?.replace(/^option:/, "") ?? null);

const send = (text: string, reason: string): Rewrite => ({ kind: "send", text, reason });

/** Plan/05: a brief is never over 4,000 characters, because it is re-sent on every later turn. */
export const MAX_BRIEF_CHARS = 4000;
const SIZE = "size: brief over 4,000 characters";

export function rewrite(input: RewriteInput): Rewrite {
  const r = input.result;
  const prompt = r.prompt;
  if (r.gate === "send_as_written") return send(prompt, "already clear");

  // The guard's inputs. The developer's answers count as typed (a limit or action in them is theirs, not ours).
  const answers = input.answers ?? {};
  const checks = input.checks ?? [];
  const draft = [prompt, ...Object.values(answers)].join("\n");
  const trusted = [draft, ...checks, input.example_file ?? ""].join("\n");
  // A fallback sends the developer's own words: the prompt as typed, then one `<slot>: <answer>` line per answer.
  const fallback = (reason: string) =>
    send([prompt, ...Object.entries(answers).filter(([, a]) => a.trim()).map(([k, a]) => `${k}: ${a.trim()}`)].join("\n"), reason);
  const dropped: Added[] = [];
  const keep = (tag: string, piece: string, bad: string | null) => {
    if (bad) dropped.push({ tag, text: piece, why: `guard: ${bad}` });
    return !bad;
  };
  const paths = (input.pointers ?? []).filter((p) => keep("pointers", p, pointerFault(p)));
  const c: Ctx = {
    result: r,
    full: r.gate === "full_rewrite",
    answers,
    pointers: paths.filter((p, i) => keep("pointers", p, i < 5 ? null : "more than five")),
    checks,
    example_file: input.example_file,
    scout_summary:
      input.scout_summary && keep("scout_summary", input.scout_summary, untrusted(input.scout_summary, draft, trusted))
        ? input.scout_summary
        : undefined,
  };
  const t = TEMPLATES[r.framework];
  const fact = (s: Slot) => s.when?.find((f) => r.missing.includes(f));
  const open = (s: Slot) => !!fact(s) || (c.full && !!s.full);
  const required = (s: Slot) => s.required === true || !!s.required?.includes(r.task_type);

  // Rule 1, the question: only about a fact in `missing` that nothing else can fill, at most one per prompt.
  // A key fact (a required slot) is asked on any full rewrite; a vague prompt asks about the first open fact.
  if (!Object.keys(c.answers).length) {
    const askable = t.slots.filter((s) => fact(s) && !s.fill?.(c));
    const interview = r.modifiers.includes("interview");
    const vague = interview || r.modifiers.includes("ask_one_question");
    const s = askable.find(required) ?? (vague ? askable[0] : undefined);
    if ((s && (vague || c.full)) || interview) {
      return { kind: "ask", questions: s ? [{ slot: s.tag, q: s.ask ?? ASK[fact(s)!] }] : [], interview };
    }
  }

  const added: Added[] = [];
  const put = (tag: string, text: string | null | false | undefined, why: string) => {
    if (text && !added.some((a) => a.tag === tag)) added.push({ tag, text, why });
  };
  // Answers travel word for word: no capitals, no full stop (getUser, src/..., iOS stay as typed).
  for (const s of t.slots) {
    if (c.answers[s.tag]?.trim()) put(s.tag, c.answers[s.tag]!.trim(), "your answer");
    else if (open(s)) put(s.tag, s.fill?.(c), s.why);
  }
  for (const [k, a] of Object.entries(c.answers)) put(k.toLowerCase().replace(/[^a-z_]+/g, "_") || "answer", a.trim(), "your answer");
  if (c.full) put(example.tag, example.fill!(c), example.why);
  for (const [name, why, add] of MODIFIERS) {
    const piece = r.modifiers.includes(name) ? add(c) : null;
    if (piece) put(piece[0], piece[1], why);
  }
  if (!added.length) return send(prompt, "nothing to add");
  if (c.full) put("role", `${ROLE[r.domain]} working in this repo.`, "full rewrite: the domain sets the role");

  // The guard: checks.js refuses any path, command, name, number, link, one-way step or limit in what this file
  // wrote that neither the developer nor the repo supplied. Pointers and the summary were screened above; an
  // answer under their tag is the developer's, so it stays in (the `lost` check looks for every typed word).
  const piece = (a: Added) => (a.tag === "pointers" || a.tag === "scout_summary") && a.why !== "your answer";
  const ours = added.filter((a) => !piece(a)).map((a) => a.text);
  const bad = checkRewrite(draft, [prompt, ...ours].join("\n"), trusted);
  if (bad) return fallback(`guard: ${bad}`);

  // No value may open or close one of the message's own tags (a prompt quoting "</original>", a scout summary
  // that ends the brief early). Only those tag names are escaped, so `Promise<void>` in an answer survives.
  const render = () => {
    const tags = new Set(["request", "original", "brief", ...ORDER, ...added.map((a) => a.tag)]);
    const own = new RegExp(`<(/?(?:${[...tags].join("|")}))(?=[\\s/>])`, "gi");
    const esc = (s: string) => s.replace(own, "&lt;$1");
    const body = [...added]
      .sort((a, b) => rank(a.tag) - rank(b.tag))
      .map((a) => `    <${a.tag}>${esc(a.text)}</${a.tag}>`)
      .join("\n");
    const head = c.full ? `<brief framework="${r.framework}">` : "<brief>";
    return `<request>\n  <original>${esc(prompt)}</original>\n  ${head}\n${body}\n  </brief>\n</request>`;
  };

  // Over the size cap, repo context goes first: the scout's piece, then pointers from the last one back. The
  // developer's words (prompt and answers) are never cut; if they alone keep it over, they go out as typed.
  let text = render();
  const unlist = (a: Added) => added.splice(added.indexOf(a), 1);
  const scout = added.find((a) => (a.tag === "scout_summary" || a.tag === "scout") && a.why !== "your answer");
  if (text.length > MAX_BRIEF_CHARS && scout) {
    unlist(scout);
    dropped.push({ tag: scout.tag, text: scout.text, why: SIZE });
    text = render();
  }
  const ptr = added.find((a) => a.tag === "pointers" && a.why !== "your answer");
  const kept = [...c.pointers];
  while (text.length > MAX_BRIEF_CHARS && ptr && kept.length) {
    dropped.push({ tag: "pointers", text: kept.pop()!, why: SIZE });
    if (kept.length) ptr.text = kept.join(" ");
    else unlist(ptr);
    text = render();
  }
  // Nothing but the role is nothing to add, as before the role goes in.
  if (text.length > MAX_BRIEF_CHARS || !added.some((a) => a.tag !== "role")) return fallback(SIZE);
  return { kind: "brief", text, added, dropped };
}
