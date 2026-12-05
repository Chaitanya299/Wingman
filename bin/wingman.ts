#!/usr/bin/env bun
// wingman entry point: parses the command line and starts the loop (plan/09 "Commands", checklist 9.13).
import { dirname, join, resolve } from "node:path";
import { CONFIG_PATH, DEFAULT_BUDGET_USD, loadConfig } from "../engine/pipeline.ts";
import { runOnce, runSession, type SessionOptions } from "../engine/ui/session.ts";
import { terminalIO } from "../engine/ui/terminal.ts";
import type { PermissionMode } from "../engine/types.ts";

export const VERSION = "0.1.0";

const USAGE = `wingman ${VERSION}: Claude Code with a prompt brief and a model picked per turn
  wingman [--review | --auto] [--raw] [--no-text]     interactive loop (review is the default)
  wingman new                                         the same, in a fresh session
  wingman run "<prompt>" [--max-budget-usd N]         one scripted turn, JSON out
  wingman doctor                                      lint the always-loaded context (not built yet)
  wingman eval <replay options>                       replay the evaluation set (evals/replay.ts)
Options: --cwd <dir> (default: here)  --max-budget-usd <n> per turn (default ${DEFAULT_BUDGET_USD})
         --permission-mode <default|acceptEdits|plan|auto|dontAsk> (default acceptEdits)  --version  --help
Start a prompt with * to send it exactly as typed.`;

const MODES: PermissionMode[] = ["default", "acceptEdits", "plan", "auto", "dontAsk"];

/** Pre-approved on every turn (plan/09: "a short allow-list up front"). Claude Code already runs ls, cat, grep, diff
 *  and read-only git without asking, but not rtk's forms of them, which the developer's CLAUDE.md has Claude use.
 *  Read-only only (the developer, 5 December 2026): a test run still goes through the denial offer. */
export const READ_ONLY_TOOLS = ["ls", "read", "grep", "diff", "git status", "git diff", "git log", "git show"]
  .flatMap((c) => [`Bash(rtk ${c})`, `Bash(rtk ${c} *)`]);

/** Denied on every turn: `git diff|log|show --output=<file>` writes a file anywhere, with text Claude can choose
 *  (P1-6 allow-list review). Claude Code's own read-only check stops it for plain git; these stop rtk's forms, which
 *  READ_ONLY_TOOLS would otherwise approve. A deny rule wins over an allow rule, so r cannot lift them.
 *  Monitor, named alone, is removed from Claude's tools: a watch keeps the run going after the turn's result, and the
 *  driver never reads past it (P1-3 background review; the driver turns off background tasks, cron and workflows). */
export const DENIED_TOOLS = [
  ...["git diff", "git log", "git show"].flatMap((c) => [`Bash(rtk ${c} --output*)`, `Bash(rtk ${c} *--output*)`]),
  "Monitor",
];
const VALUE_OPTS = new Set(["--cwd", "--max-budget-usd", "--permission-mode"]);
const FLAGS = new Set(["--review", "--auto", "--raw", "--no-text", "--version", "--help", "-h"]);
const COMMANDS = ["new", "run", "doctor", "eval"] as const;

export interface Args {
  cmd: "" | (typeof COMMANDS)[number];
  /** `run`'s prompt. */
  prompt?: string;
  /** Everything after `eval`, passed to the replay harness as is. */
  rest: string[];
  flags: Set<string>;
  cwd?: string;
  budget?: number;
  permission_mode?: PermissionMode;
}

/** Options may come before or after the command; `--` ends them. An error is one line for stderr. */
export function parseArgs(argv: string[]): Args | { error: string } {
  const flags = new Set<string>();
  const values: Record<string, string> = {};
  const pos: string[] = [];
  let opts = true;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (pos[0] === "eval" || !opts) pos.push(a);
    else if (a === "--") opts = false;
    else if (VALUE_OPTS.has(a)) {
      const v = argv[++i];
      if (v === undefined) return { error: `${a} needs a value` };
      values[a] = v;
    } else if (FLAGS.has(a)) flags.add(a);
    else if (a.startsWith("-")) return { error: `unknown option: ${a}` };
    else pos.push(a);
  }
  const cmd = (pos[0] ?? "") as Args["cmd"];
  if (cmd && !COMMANDS.includes(cmd as (typeof COMMANDS)[number])) return { error: `unknown command: ${cmd}` };
  if (cmd === "eval") return { cmd, rest: pos.slice(1), flags };
  if (cmd === "run" && pos.length !== 2) return { error: 'wingman run takes one prompt: wingman run "<prompt>"' };
  if (cmd !== "run" && pos.length > 1) return { error: `unexpected argument: ${pos[1]}` };
  const budget = values["--max-budget-usd"] === undefined ? undefined : Number(values["--max-budget-usd"]);
  if (budget !== undefined && !(Number.isFinite(budget) && budget > 0)) return { error: "--max-budget-usd needs a positive number" };
  const pm = values["--permission-mode"] as PermissionMode | undefined;
  if (pm !== undefined && !MODES.includes(pm)) return { error: `--permission-mode must be one of ${MODES.join(", ")}` };
  if (flags.has("--review") && flags.has("--auto")) return { error: "pick one of --review and --auto" };
  return { cmd, prompt: cmd === "run" ? pos[1] : undefined, rest: [], flags, cwd: values["--cwd"], budget, permission_mode: pm };
}

export function sessionOptions(a: Args, config: SessionOptions["config"]): SessionOptions {
  return {
    cwd: resolve(a.cwd ?? process.cwd()), config, mode: a.flags.has("--auto") ? "auto" : "review",
    raw: a.flags.has("--raw"), no_text: a.flags.has("--no-text"), permission_mode: a.permission_mode, max_budget_usd: a.budget,
    allowed_tools: READ_ONLY_TOOLS, disallowed_tools: DENIED_TOOLS,
  };
}

/** Exit code. */
export async function main(argv: string[]): Promise<number> {
  const a = parseArgs(argv);
  if ("error" in a) { console.error(`${a.error}\n${USAGE}`); return 2; }
  if (a.flags.has("--version")) { console.log(`wingman ${VERSION}`); return 0; }
  if (a.flags.has("--help") || a.flags.has("-h")) { console.log(USAGE); return 0; }
  if (a.cmd === "doctor") { console.error("wingman doctor: not built yet (task P2-1)"); return 2; }
  if (a.cmd === "eval") {
    // ponytail: the replay harness lives in the source tree; run it with bun from PATH.
    const replay = join(dirname(dirname(CONFIG_PATH)), "evals", "replay.ts");
    try {
      return Bun.spawnSync(["bun", "run", replay, ...a.rest], { stdio: ["inherit", "inherit", "inherit"] }).exitCode ?? 1;
    } catch (e) {
      console.error(`wingman eval needs bun on PATH (${e instanceof Error ? e.message : String(e)})`);
      return 2;
    }
  }

  let config;
  try {
    config = await loadConfig();
  } catch (e) {
    console.error(`wingman: config/enhancer.toml: ${e instanceof Error ? e.message : String(e)}`);
    return 2;
  }
  const o = sessionOptions(a, config);
  if (a.cmd === "run") {
    const r = await runOnce(a.prompt!, o);
    console.log(JSON.stringify(r.out));
    return r.code;
  }
  // ponytail: `new` and the plain loop both start fresh; `new` opens with the ledger summary once P2-1 builds it.
  return runSession(terminalIO(), o);
}

if (import.meta.main) process.exit(await main(Bun.argv.slice(2)));
