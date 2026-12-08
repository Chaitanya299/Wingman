// engine/ui/screen.ts: what the developer sees on each turn (plan/04 rule 1, prompts/interface.md). Pure: text in,
// text out, so every screen has a test.
import type { Ask, Ready } from "../pipeline.ts";
import type { PermissionDenial, Tier, TurnOutcome } from "../types.ts";

export const Name = (t: Tier) => t[0]!.toUpperCase() + t.slice(1);
const label = (t: string) => t.replace(/_/g, " ");

/** The brief's added pieces by tag, in order, without the routing lines. */
function addedTags(p: Ready): string[] {
  return [...new Set(p.added.filter((a) => a.tag !== "delegate" && a.tag !== "side_job").map((a) => a.tag.replace(/_/g, "-")))];
}

/** A brief's framework label: "facts" adds repo facts only, so it has none. */
const frameworkOf = (p: Ready) => (p.reason === "facts" ? "facts" : p.reason === "brief" ? (p.classified?.framework ?? "none") : "none");

/** Why a prompt went without a brief, in one line (checklists 6.2, 4.8). */
export function passLine(p: Ready): string {
  const on = ` on ${Name(p.model)}`;
  switch (p.reason) {
    case "as typed": return `sent as typed${p.classified ? ` (${label(p.classified.workflow)})` : ""}${on}`;
    case "brief too long": return `sent as typed with your answers: the brief passed 4,000 characters${on}`;
    case "rewrite refused": return `sent as typed: the rewrite failed its own check${on}`;
    case "error": return `sent as typed: the enhancer failed (${p.error ?? "unknown error"})${on}`;
    case "unsure": return `sent as typed: the classifier gave no answer${on}`;
    case "unknown": return `sent as typed: the classifier could not tell what kind of job this is${on}`;
    case "raw": return `sent as typed (raw)${on}`;
    case "bypass": return `sent as typed (bypass)${on}`;
    case "secret": return `sent as typed: it looks like it holds a secret, so it was not classified or logged${on}`;
    default: return `sent as written (${p.reason})${on}`;
  }
}

/** Upward or downward switches are always shown (checklist 8.6). Empty when the model stays. */
export function switchLine(p: Ready, current: Tier | null): string {
  if (!current || current === p.model) return "";
  return `switch: ${Name(current)} → ${Name(p.model)} (${p.decision?.route.reason ?? "routed"})`;
}

/** Split jobs, numbered, each with its model (checklist 6.10). Empty when there is one job. */
export function jobLines(p: Ready): string[] {
  const s = p.decision?.side;
  const c = p.classified;
  if (!s || !c?.second_job) return [];
  return [
    `1. ${label(c.task_type ?? c.workflow)}: ${Name(p.decision!.route.model)}`,
    `2. ${label(c.second_job.task_type)}: ${Name(s.model)}${s.after_main ? " (after 1)" : " (alongside 1)"}`,
  ];
}

/** Review mode (checklist 4.1, 5.7): framework, model, what was added, the text, then the keys. */
export function reviewScreen(p: Ready, current: Tier | null): string {
  const tags = addedTags(p);
  const head = [`Framework: ${frameworkOf(p)}`, `Model: ${Name(p.model)}`];
  if (tags.length) head.push(`Added: ${tags.join(", ")}`);
  const jobs = jobLines(p);
  const lines = [head.join(" · ")];
  const sw = switchLine(p, current);
  if (sw) lines.push(sw);
  if (p.decision?.route.mode === "delegate" && p.decision.route.delegate_to) lines.push(`delegate: ${p.decision.route.delegate_to} subagent (${Name(p.decision.route.model)})`);
  lines.push(...jobs);
  if (p.dropped.length) lines.push(`left out: ${p.dropped.map((d) => `${d.tag} (${d.why})`).join("; ")}`);
  if (p.secret) lines.push("note: the sent text looks like it holds a secret; it will not be logged");
  lines.push("", p.text, "");
  lines.push(`[Enter] send   [e] edit   [o] send original   [a] automatic mode${jobs.length ? "   [m] merge into one job" : ""}`);
  return lines.join("\n");
}

/** Automatic mode's one line (checklist 12.3): framework, model and what was added. */
export function autoLine(p: Ready, current: Tier | null): string {
  const briefed = p.reason === "brief" || p.reason === "facts";
  if (p.pass_through || !p.classified || (!briefed && !p.added.length)) {
    const sw = switchLine(p, current); // a send without a brief can still switch models (checklist 8.6)
    return passLine(p) + (sw ? `\n${sw}` : "");
  }
  const tags = addedTags(p);
  const parts = [...(briefed ? [frameworkOf(p)] : []), Name(p.model)]; // as typed: no framework
  if (tags.length) parts.push(`added ${tags.join(", ")}`);
  if (p.decision?.side) parts.push(`job 2 on ${Name(p.decision.side.model)}`);
  const sw = switchLine(p, current);
  return parts.join(" · ") + (sw ? `\n${sw}` : "");
}

/** The rewriter needs facts only the developer has (checklists 4.4, 6.12). */
export function askScreen(a: Ask): string {
  const lines = a.questions.map((q, i) => `${i + 1}. ${q.q}`);
  if (a.interview) lines.push(`This looks large: type /interview to plan it with Claude first${a.questions.length ? ", or answer below" : ""}.`);
  if (a.questions.length) lines.unshift("Before the turn, a few facts only you have (Enter skips one):");
  return lines.join("\n");
}

/** A denied tool call, in the form an allow rule takes (checklist 9.7). */
export function denialRule(d: PermissionDenial): string {
  const cmd = d.tool_input?.command;
  return d.tool_name === "Bash" && typeof cmd === "string" ? `Bash(${cmd})` : d.tool_name;
}

/** One line after the answer: model, this turn's cost and time, or why the turn failed. */
export function turnLine(o: TurnOutcome, model: Tier): string {
  if (o.ok) return `${Name(model)} · $${o.turn.turn_cost_usd.toFixed(4)} · ${(o.turn.duration_ms / 1000).toFixed(1)} s`;
  const e = o.error;
  switch (e.kind) {
    case "budget": return "stopped: this turn reached its budget (--max-budget-usd)";
    case "run_error": return `Claude Code reported an error (${e.result.subtype})`;
    case "timeout": return `stopped: no result after ${Math.round(e.after_ms / 1000)} s`;
    case "process": return `Claude Code exited (${e.exit_code ?? "signal"})${e.stderr.trim() ? `: ${e.stderr.trim().split("\n").pop()}` : ""}`;
  }
}

export const HELP = `Type a prompt and press Enter. Start it with * to send it exactly as typed.
/set auto     send at once and print one line per turn
/set review   show each rewrite and wait for a key (the default)
/set model <haiku|sonnet|opus|fable>   ask for that model for this task (the risk floor still applies); /set model auto undoes it
/raw          send every prompt as typed, on the default model, until /raw again
/new          start a fresh Claude Code session
/quit         leave (Ctrl-D works too)`;
