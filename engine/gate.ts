// engine/gate.ts: control messages are sent as written and never classified; every other prompt gets layer 1's facts
// for the classifier (ADR-0010). The control checks are the prompt-enhancer plugin's, imported unchanged (plan/09,
// What Stage B reuses).
import { gate as pluginGate, stripBypass, typedText } from "../prompt-enhancer/hooks/lib.js";
import { endsWithQuestion, hasSecret, MAX_DRAFT_LINES, rewriteSkip } from "../prompt-enhancer/hooks/rewrite.js";
import { opensWithJob, promptFacts, RULES, type SessionContext } from "./classifier/index.ts";
import type { PromptFacts } from "./types.ts";

export type { SessionContext };

/** Why a prompt is sent as written without classifying it. The plugin's gate() and rewriteSkip() names, plus
 *  "wingman" for Wingman's own commands. "secret" means: send with a warning and log no text. */
export type PassReason =
  | "secret"
  | "wingman"
  | "empty"
  | "command"
  | "bash"
  | "tag"
  | "meta"
  | "bypass"
  | "image"
  | "ack"
  | "reply"
  | "paste"
  | "too-long";

/** `text` is what to send: the prompt as typed, with the `*` bypass removed. */
export interface PassThrough {
  reason: PassReason;
  text: string;
}

export type Decision = { pass_through: PassThrough } | { facts: PromptFacts };

const REPLY_RE = new RegExp(RULES.gate.reply.join("|"), "i");
// rewriteSkip() reasons Wingman honours. Not "mention": an @file prompt names its target and still gets classified.
const SKIPS = new Set(["paste", "too-long", "tag", "reply"]);
// rewriteSkip() reads "no, fix the login instead" as a reply ("no" is not in its task prefixes). When Claude did not
// just ask a question, what follows the yes/no word decides: a fresh task is classified. Right after a question it
// stays a reply ("Yes, build Phase 6"): rewriting one added an unrequested step in sprint 3 (checks.js:318-319).
const ACK_HEAD = /^(?:(?:no|nope|nah|yes|yeah|yep|ok|okay|sure|actually|wait|right|fine)\b[,.!]?\s*)+/i;

/** Why the prompt is a control message, or null to classify it. A secret is checked first, so it wins every tie. */
export function controlMessage(prompt: string, ctx: SessionContext = {}): PassThrough | null {
  const event = { text: prompt, origin: { kind: "composer" } };
  const why = pluginGate(event) as PassReason | null;
  const pass = (reason: PassReason, text = why === "bypass" ? stripBypass(prompt) : prompt): PassThrough => ({ reason, text });
  if (hasSecret(prompt)) return pass("secret");
  const typed = typedText(prompt).trim();
  const commands = ctx.commands ?? RULES.gate.commands;
  if (commands.some((c) => typed === c || typed.startsWith(c + " "))) return pass("wingman");
  if (why) return pass(why);
  if (typed === "/") return pass("command"); // the plugin's command rule needs a name after the slash
  if (REPLY_RE.test(typed)) return pass("reply"); // "use option 2", "go with b"
  const history = ctx.last_reply ? [{ role: "assistant", text: ctx.last_reply }] : [];
  const skip = rewriteSkip(event, history);
  if (skip === "reply" && !endsWithQuestion(ctx.last_reply ?? "")) {
    const rest = typed.replace(ACK_HEAD, "");
    if (rest !== typed && opensWithJob(rest) && !REPLY_RE.test(rest)) return null;
  }
  return skip && SKIPS.has(skip) ? pass(skip as PassReason) : null;
}

/** The gate: a control message passes through; anything else gets layer 1's facts. Secrets never reach the classifier. */
export function decide(prompt: string, ctx: SessionContext = {}): Decision {
  const pass_through = controlMessage(prompt, ctx);
  if (pass_through?.reason !== "too-long") return pass_through ? { pass_through } : { facts: promptFacts(prompt) };
  // The developer (8 December 2026, "Check, never rewrite"): a long prompt is classified for the model choice and the
  // risk floor only. rewriteSkip checks the length before pastes, so a long paste is caught here and still passes.
  const typed = typedText(prompt).trim();
  const paste = typed.includes("```") || typed.split("\n").length > MAX_DRAFT_LINES;
  if (paste) return { pass_through: { reason: "paste", text: prompt } };
  return { facts: promptFacts(prompt, true) };
}
