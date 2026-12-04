// engine/gate.ts: control messages are sent as written and never classified; every other prompt goes to the
// classifier, whose clarity test picks send as written, light rewrite or full rewrite (plan/06, The gate).
// The control checks are the prompt-enhancer plugin's, imported unchanged (plan/09, What Stage B reuses).
import { gate as pluginGate, stripBypass, typedText } from "../prompt-enhancer/hooks/lib.js";
import { endsWithQuestion, hasSecret, rewriteSkip } from "../prompt-enhancer/hooks/rewrite.js";
import { classify, opensWithJob, RULES, type SessionContext } from "./classifier/index.ts";
import type { ClassifierResult } from "./types.ts";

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

export type Decision = { pass_through: PassThrough } | { classified: ClassifierResult };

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

/** The gate: a control message passes through; anything else is classified. Secrets never reach the classifier. */
export function decide(prompt: string, ctx: SessionContext = {}): Decision {
  const pass_through = controlMessage(prompt, ctx);
  return pass_through ? { pass_through } : { classified: classify(prompt, ctx) };
}
