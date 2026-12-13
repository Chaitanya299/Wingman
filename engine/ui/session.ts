// engine/ui/session.ts: the wingman loop (prompts/interface.md). Read a prompt, prepare it, show it, send it through
// the driver, print the answer, log the turn. Input and output come in through `IO`, so tests drive it with scripts.
import { hasSecret } from "../../prompt-enhancer/hooks/rewrite.js";
import { keepModel, mergeJobs, newSession, prepare, send, writeLog, type Config, type HaikuOptions, type Ready, type SessionState } from "../pipeline.ts";
import { constants } from "node:os";
import type { DecisionLogEvent, PermissionMode, Tier } from "../types.ts";
import type { RunOptions } from "../../drivers/headless.ts";
import { askScreen, autoLine, denialRule, HELP, passLine, reviewScreen, turnLine } from "./screen.ts";

export interface IO {
  /** One line of input; null at end of input (Ctrl-D) or Ctrl-C at the prompt. */
  line(prompt: string): Promise<string | null>;
  /** One key: "\r" for Enter, "\u0003" for Ctrl-C. */
  key(prompt: string): Promise<string>;
  out(text: string): void;
  /** The text after the developer edits it; the same text if they leave it unchanged. */
  edit(text: string): Promise<string>;
}

export type Mode = "review" | "auto";

export interface SessionOptions {
  cwd: string;
  config: Config;
  mode?: Mode;
  /** --raw: every prompt as typed on the default model, until /raw again. */
  raw?: boolean;
  no_text?: boolean;
  /** false: no model call, so classified prompts go as typed (tests). */
  haiku?: HaikuOptions | false;
  permission_mode?: PermissionMode;
  allowed_tools?: string[];
  /** Deny rules for every turn; r never lifts them (a deny rule wins over an allow rule). */
  disallowed_tools?: string[];
  max_budget_usd?: number;
  run?: Omit<RunOptions, "cwd" | "previous_total_usd">;
  /** Where each turn's event goes. Default: the decision log under ~/.wingman/log. */
  log?: (e: DecisionLogEvent) => void;
}

const CTRL_C = "\u0003";
/** ADR-0010: a second job is offered on the review screen (the m key merges it). It runs on its own with nobody looking
 *  (automatic mode, `wingman run`) only after the P1-7 replay shows that splitting helps; until then it stays in the brief. */
export const AUTO_SPLIT = false;

/** True when the deny rule covers the denied call: r cannot lift it, since a deny rule wins over an allow rule.
 *  ponytail: matches the whole call's text, with `*` as any text. Claude Code matches parsed words, strips wrappers
 *  (`timeout`, …) and leading `VAR=value`, and checks each part of a compound command, so an escaped spelling, a
 *  wrapped or prefixed call, or one inside `cd x && …` that it refused may still be offered: r then reruns and is
 *  refused again (one wasted turn). Strip those before matching if that ever shows up in use. */
const covers = (deny: string, rule: string) =>
  new RegExp(`^${deny.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[\\s\\S]*")}$`).test(rule);

/** Runs until /quit, end of input or Ctrl-C at the prompt. Returns the exit code. */
export async function runSession(io: IO, o: SessionOptions): Promise<number> {
  let mode: Mode = o.mode ?? "review";
  let raw = o.raw ?? false;
  let state: SessionState = newSession();
  let allowed = [...(o.allowed_tools ?? [])];
  /** A model the developer named (/set model, or a yes to Fable). It holds for its task (router R4): a new task drops
   *  it, unless it was named since the last turn; /set model auto and /new drop it too. */
  let requested: Tier | null = null;
  let sentSince = 0; // turns sent since `requested` was set
  // A log that cannot be written must not cost the developer the turn's answer (the turn already ran).
  const log = (e: DecisionLogEvent) => {
    try { (o.log ?? writeLog)(e); } catch (err) { io.out(`decision log not written: ${err instanceof Error ? err.message : String(err)}`); }
  };

  // Ctrl-C during a turn: the driver stops the run (it listens too, and leaves the exit to us); a second one leaves.
  // Outside a turn (a Haiku call), leave at once: the exit handlers stop that call's process group.
  let turning = false;
  let cancelled = false;
  const onSigint = () => {
    if (turning && !cancelled) {
      cancelled = true;
      io.out("\ncancelling the turn (Ctrl-C again to leave)");
      return;
    }
    process.exit(130);
  };
  process.on("SIGINT", onSigint);
  // SIGTERM and SIGHUP leave at once, through process.exit, so the exit hooks stop a run or a Haiku call.
  const onTerm = (sig: "SIGTERM" | "SIGHUP") => () => process.exit(128 + constants.signals[sig]);
  const term = onTerm("SIGTERM"), hup = onTerm("SIGHUP");
  process.on("SIGTERM", term);
  process.on("SIGHUP", hup);

  /** 0 to go on; otherwise the session's exit code. */
  const sendTurn = async (p: Ready): Promise<number> => {
    turning = true;
    cancelled = false;
    const r = await send(p, state, {
      cwd: o.cwd, permission_mode: o.permission_mode, allowed_tools: allowed, disallowed_tools: o.disallowed_tools,
      max_budget_usd: o.max_budget_usd,
      no_text: o.no_text, run: o.run,
    }).finally(() => { turning = false; });
    if (r.kind === "install_conflict") {
      io.out(`Wingman's agent files would overwrite different files in .claude/: ${r.conflicts.join(", ")}. Move them aside; nothing was run.`);
      return 1;
    }
    if (r.kind === "install_error") {
      io.out(`Wingman could not install its agent files: ${r.error}. Nothing was run.`);
      return 1;
    }
    state = r.state;
    sentSince++;
    if (r.outcome.ok) io.out(r.outcome.turn.text);
    io.out(cancelled ? "turn cancelled" : turnLine(r.outcome, p.model));
    if (r.event) log(r.event);
    // A denied tool call is shown, with an offer to carry on with it allowed (checklist 9.7).
    if (r.outcome.ok && r.outcome.turn.permission_denials.length) {
      const all = [...new Set(r.outcome.turn.permission_denials.map(denialRule))];
      const blocked = all.filter((x) => (o.disallowed_tools ?? []).some((d) => covers(d, x)));
      const rules = all.filter((x) => !blocked.includes(x));
      if (blocked.length) io.out(`blocked by Wingman's deny rules: ${blocked.join(", ")}`);
      if (!rules.length) return 0;
      io.out(`denied: ${rules.join(", ")}`);
      const k = await io.key("[r] allow and carry on   [Enter] continue");
      if (k === CTRL_C) return 130;
      if (k === "r") {
        allowed.push(...rules.filter((x) => !allowed.includes(x)));
        const again = await prepare("Carry on: the denied tool calls are now allowed.", state, { config: o.config, raw: true });
        if (again.kind === "ready") return sendTurn(again);
      }
    }
    return 0;
  };

  try {
    for (;;) {
      const typed = await io.line("> ");
      if (typed === null) return 0;
      const cmd = typed.trim();
      if (!cmd) continue;
      if (cmd === "/quit" || cmd === "/exit") return 0;
      if (cmd === "/help") { io.out(HELP); continue; }
      if (cmd === "/new") {
        state = { ...newSession(), installed: state.installed };
        allowed = [...(o.allowed_tools ?? [])]; // tools allowed with r belonged to the old session
        requested = null;
        io.out("new session");
        continue;
      }
      const m = /^\/set model (\w+)$/.exec(cmd);
      if (m) {
        const t = m[1] as Tier | "auto";
        if (t === "auto") { requested = null; io.out("model: picked per turn"); }
        else if (o.config.allowed_models.includes(t)) {
          [requested, sentSince] = [t, 0];
          io.out(`model: ${t} for this task (the risk floor still applies)`);
        }
        else io.out(`model must be auto or one of ${o.config.allowed_models.join(", ")}`);
        continue;
      }
      if (cmd === "/raw") { raw = !raw; io.out(raw ? "raw: prompts go as typed" : "raw off: prompts are rewritten and routed"); continue; }
      if (cmd === "/set auto" || cmd === "/set review") { mode = cmd === "/set auto" ? "auto" : "review"; io.out(`mode: ${mode}`); continue; }

      let p = await prepare(typed, state, { config: o.config, raw, haiku: o.haiku, requested });
      // A new task ends a model named for an earlier one; route this prompt again without it (same classification).
      if (requested && sentSince > 0 && p.classified?.topic_shift) {
        requested = null;
        io.out("model: picked per turn again (new task)");
        p = await prepare(typed, state, { config: o.config, raw, haiku: o.haiku, classified: p.classified, call: p.call, rules_ms: p.rules_ms });
      }
      // The classifier needs facts: ask, wait for the answers, then rewrite (checklists 4.4, 6.12).
      if (p.kind === "ask") {
        io.out(askScreen(p));
        if (!p.questions.length) continue; // interview suggested, nothing to answer
        const answers: Record<string, string> = {};
        for (const q of p.questions) {
          const a = await io.line(`${q.slot}: `);
          if (a === null) return 0;
          // Enter skips it: the key stays, so the question is not asked again and the rewriter drops the empty line.
          // The turn is still routed, with its risk floor and its logged call (round-2 review, finding 1).
          answers[q.slot] = a.trim();
        }
        p = await prepare(typed, state, { config: o.config, answers, classified: p.classified, call: p.call, rules_ms: p.rules_ms, haiku: o.haiku, requested });
        if (p.kind === "ask") { io.out("still missing facts; not sent"); continue; } // ponytail: unreachable, every slot is answered
      }

      // An upward switch the router flags is confirmed first (checklist 8.6).
      if (p.decision?.ask) {
        io.out(`${p.decision.route.reason}`);
        const kept = keepModel(p, state, o.config); // null on a first turn or when the risk floor rules staying out
        const k = await io.key(`[y] go ahead   [n] ${kept ? `stay on ${state.model}` : "do not send"}`);
        if (k === CTRL_C) return 130;
        if (k === "y" && p.model === "fable") [requested, sentSince] = ["fable", 0]; // R6: a yes to Fable holds for the task
        if (k !== "y") {
          if (!kept) { io.out("not sent"); continue; }
          p = kept;
        }
      }
      if (mode === "auto" && !AUTO_SPLIT) p = mergeJobs(p);

      // A brief, or a prompt with routing lines added, is shown; a prompt that goes exactly as typed is not (6.2).
      if (mode === "review" && !p.pass_through && (p.reason === "brief" || p.reason === "facts" || p.added.length > 0)) {
        let send_it = false;
        while (!send_it) {
          io.out(reviewScreen(p, state.model));
          const k = await io.key("");
          if (k === CTRL_C) return 130;
          if (k === "\r" || k === "\n") send_it = true;
          else if (k === "e") { const text = await io.edit(p.text); p = { ...p, text, secret: p.secret || hasSecret(text) }; }
          else if (k === "o") { p = { ...p, text: p.prompt, pass_through: true, reason: "raw" }; send_it = true; }
          else if (k === "a") { mode = "auto"; io.out("mode: auto"); send_it = true; }
          else if (k === "m") p = mergeJobs(p);
        }
        if (p.pass_through) io.out(passLine(p));
      } else {
        io.out(autoLine(p, state.model));
      }
      const code = await sendTurn(p);
      if (code) return code;
    }
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", term);
    process.off("SIGHUP", hup);
  }
}

/** `wingman run "<prompt>"`: one scripted turn, JSON out (checklist 9.13). Nobody is there to answer, so a question
 *  is skipped (the prompt goes without it, still routed and logged), and a switch the router wants confirmed is not
 *  made. Exit 0 on a finished turn. */
export async function runOnce(prompt: string, o: SessionOptions): Promise<{ code: number; out: Record<string, unknown> }> {
  const state = newSession();
  let p = await prepare(prompt, state, { config: o.config, raw: o.raw, haiku: o.haiku });
  let unanswered: string[] | undefined;
  if (p.kind === "ask") {
    unanswered = p.questions.map((q) => q.q);
    const skipped = Object.fromEntries(p.questions.map((q) => [q.slot, ""]));
    p = await prepare(prompt, state, { config: o.config, answers: skipped, classified: p.classified, call: p.call, rules_ms: p.rules_ms });
  }
  if (p.kind === "ask") return { code: 1, out: { ok: false, error: "the prompt could not be prepared" } };
  if (p.decision?.ask) return { code: 2, out: { ok: false, error: `needs confirmation: ${p.decision.route.reason}` } };
  if (!AUTO_SPLIT) p = mergeJobs(p);
  const r = await send(p, state, {
    cwd: o.cwd, permission_mode: o.permission_mode, allowed_tools: o.allowed_tools, disallowed_tools: o.disallowed_tools,
    max_budget_usd: o.max_budget_usd,
    no_text: o.no_text, run: o.run,
  });
  if (r.kind === "install_conflict") return { code: 1, out: { ok: false, error: "install_conflict", conflicts: r.conflicts } };
  if (r.kind === "install_error") return { code: 1, out: { ok: false, error: "install_error", detail: r.error } };
  let log_error: string | undefined;
  try { if (r.event) (o.log ?? writeLog)(r.event); } catch (e) { log_error = e instanceof Error ? e.message : String(e); }
  const t = r.outcome.ok ? r.outcome.turn : null;
  return {
    code: t ? 0 : 1,
    out: {
      ok: Boolean(t), answer: t?.text ?? null, error: r.outcome.ok ? null : r.outcome.error.kind,
      session_id: r.state.session_id, model: p.model, effort: p.effort,
      framework: p.reason === "brief" ? (p.classified?.framework ?? null) : null, // none when sent as written
      reason: p.reason, added: p.added.map((a) => a.tag), cost_usd: r.event?.actual_cost_usd ?? null,
      permission_denials: t?.permission_denials.length ?? 0, ...(unanswered ? { unanswered } : {}), ...(log_error ? { log_error } : {}),
    },
  };
}
