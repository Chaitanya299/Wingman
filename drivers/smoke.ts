// drivers/smoke.ts: P1-3's live smoke test. It starts TWO real `claude -p` runs on the developer's plan, so run it
// only after the developer's go, and only in a linked worktree of Jarvis, never ~/jarvis itself:
//   git -C ~/jarvis worktree add ~/jarvis-worktrees/p1-3-smoke
//   ~/.bun/bin/bun drivers/smoke.ts ~/jarvis-worktrees/p1-3-smoke
// It installs Wingman's agents and skill into the worktree's .claude/, then runs turn 1 on sonnet (no --resume) and
// turn 2 on haiku (--resume, same session), both effort low, permission mode default, no allow-list (any tool that
// needs approval is denied), $1 cap each. It prints every system event (hooks included), the init event, each turn's
// cost and usage, and what each run left in its process group before the driver stopped it. It checks: same
// session id, Wingman's agents loaded, no Explore or Plan.
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { join, sep } from "node:path";
import type { TurnOutcome, TurnRequest } from "../engine/types.ts";
import { CLAUDE_FILES, claudeArgs, installClaudeFiles, runTurn } from "./headless.ts";

/**
 * Why `wt` is not a linked worktree of the repo at `main` inside `root`, or null when it is. Symlinks are resolved
 * first, and the main checkout itself fails: it shares its --git-common-dir with every worktree, but its --git-dir
 * is that same folder.
 */
export function notAWorktree(wt: string, main = join(homedir(), "jarvis"), root = join(homedir(), "jarvis-worktrees")): string | null {
  const real = (p: string) => { try { return realpathSync(p); } catch { return null; } };
  const at = real(wt), under = real(root), mainGit = real(join(main, ".git"));
  if (!at || !under || !mainGit) return `${wt}, ${root} or ${main}/.git does not exist`;
  if (!at.startsWith(under + sep)) return `${wt} is not under ${root}`;
  const git = Bun.spawnSync(["git", "-C", at, "rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"]);
  const [dir, common] = git.stdout.toString().trim().split("\n").map(real);
  if (git.exitCode !== 0 || !dir || !common) return `${wt} is not a git checkout`;
  if (dir === common) return `${wt} is a main checkout, not a linked worktree`;
  if (common !== mainGit) return `${wt} is a worktree of another repo, not ${main}`;
  return null;
}

async function turn(wt: string, label: string, r: TurnRequest, previous_total_usd: number) {
  console.log(`\n== ${label}: claude ${claudeArgs(r).join(" ")}   (prompt on stdin, cwd ${wt})`);
  let init: Record<string, unknown> = {};
  const kinds: Record<string, number> = {};
  const o: TurnOutcome = await runTurn(r, {
    cwd: wt, previous_total_usd, timeout_ms: 10 * 60_000,
    onEvent: (e) => {
      const kind = [e.type, e.subtype].filter(Boolean).join("/");
      kinds[kind] = (kinds[kind] ?? 0) + 1;
      if (kind === "system/init") init = e;
      else if (e.type === "system") console.log("  system event:", JSON.stringify(e).slice(0, 800)); // hooks print here
    },
    // Before the driver stops the run's process group: does claude -p leave anything running after a turn?
    onLeftovers: (left) => console.log("  left in the run's process group after the turn:", left.length ? left : "nothing"),
  });
  const pick = ({ model, permissionMode, apiKeySource, agents, skills, mcp_servers, plugins }: Record<string, unknown>) =>
    ({ model, permissionMode, apiKeySource, agents, skills, mcp_servers, plugins });
  console.log("  events:", JSON.stringify(kinds));
  console.log("  init:", JSON.stringify(pick(init)));
  if (!o.ok) {
    console.log("  FAILED:", JSON.stringify(o.error).slice(0, 2000));
    process.exit(1);
  }
  const t = o.turn;
  console.log("  session:", t.session_id, `turn $${t.turn_cost_usd.toFixed(4)}`, `total $${t.total_cost_usd.toFixed(4)}`,
    `startup ${t.startup_ms} ms`, `wall ${t.duration_ms} ms`);
  for (const [m, u] of Object.entries(t.model_usage)) {
    console.log(`  ${m}: $${u.costUSD.toFixed(4)} in ${u.inputTokens} out ${u.outputTokens} cache read ${u.cacheReadInputTokens} write ${u.cacheCreationInputTokens}`);
  }
  console.log("  denials:", JSON.stringify(t.permission_denials));
  console.log("  answer:", JSON.stringify(t.text.slice(0, 400)));
  return { t, agents: Array.isArray(init.agents) ? (init.agents as string[]) : null };
}

if (import.meta.main) {
  const wt = process.argv[2] ?? ".";
  const why = notAWorktree(wt);
  if (why) {
    console.error(`refused: ${why}. Use a linked worktree of ~/jarvis under ~/jarvis-worktrees/.`);
    process.exit(2);
  }
  const install = installClaudeFiles(wt);
  console.log("install:", JSON.stringify(install));
  if (!install.ok) process.exit(1);
  const ours = Object.keys(CLAUDE_FILES).filter((k) => k.startsWith("agents/")).map((k) => k.slice("agents/".length, -".md".length));

  const base = { permission_mode: "default", allowed_tools: [], max_budget_usd: 1, effort: "low" } satisfies Partial<TurnRequest>;
  const one = await turn(wt, "turn 1", {
    ...base, session_id: null, model: "sonnet",
    prompt: "List the names of the subagent types you can delegate to with the Agent tool, comma-separated, and nothing else. Do not use any tools.",
  }, 0);
  const two = await turn(wt, "turn 2",
    { ...base, session_id: one.t.session_id, model: "haiku", prompt: "Reply with the single word: done. Do not use any tools." },
    one.t.total_cost_usd);

  const listed = one.agents ?? one.t.text.split(/[\s,]+/); // the init event's list, else turn 1's answer
  const checks = {
    "same session id on both turns": one.t.session_id === two.t.session_id,
    "turn 2 used haiku": Object.keys(two.t.model_usage).some((m) => m.includes("haiku")),
    [`Wingman's agents loaded (${one.agents ? "init event" : "turn 1 answer"})`]: ours.every((a) => listed.includes(a)),
    "Explore and Plan off": !listed.includes("Explore") && !listed.includes("Plan"),
  };
  console.log("\nchecks:", JSON.stringify(checks, null, 2));
  process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
}
