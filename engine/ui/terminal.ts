// engine/ui/terminal.ts: the real IO for runSession(). A terminal gets single-key reads in raw mode; piped input is
// read line by line (a key is the line's first character, an empty line is Enter).
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { createInterface as createPromises } from "node:readline/promises";
import type { IO } from "./session.ts";

export function terminalIO(): IO {
  const tty = Boolean(process.stdin.isTTY);
  const out = (t: string) => process.stdout.write(t + "\n");

  // Piped input: one reader for the whole session, so no buffered line is lost between reads.
  let next: (() => Promise<string | null>) | null = null;
  if (!tty) {
    const it = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
    next = async () => { const r = await it.next(); return r.done ? null : r.value; };
  }

  return {
    out,
    async line(prompt) {
      if (next) { process.stdout.write(prompt); return next(); }
      // ponytail: one readline per prompt, so raw-mode key reads in between do not fight it for stdin.
      const rl = createPromises({ input: process.stdin, output: process.stdout });
      const stop = new Promise<null>((done) => { rl.once("SIGINT", () => done(null)); rl.once("close", () => done(null)); });
      try {
        return await Promise.race([rl.question(prompt), stop]);
      } catch {
        return null;
      } finally {
        rl.close();
      }
    },
    async key(prompt) {
      if (prompt) out(prompt);
      if (next) { const l = await next(); return l === null ? "\u0003" : l[0] ?? "\r"; }
      const s = process.stdin;
      return new Promise((done) => {
        s.setRawMode(true);
        s.resume();
        s.once("data", (d) => { s.setRawMode(false); s.pause(); done(d.toString()[0] ?? "\r"); });
      });
    },
    async edit(text) {
      // The brief may hold prompt text: a private folder, removed straight after.
      const dir = mkdtempSync(join(tmpdir(), "wingman-edit-"));
      const file = join(dir, "prompt.md");
      try {
        writeFileSync(file, text, { mode: 0o600 });
        const editor = (process.env.VISUAL || process.env.EDITOR || "vi").split(" ").filter(Boolean);
        let ok = false;
        try {
          ok = Bun.spawnSync([...editor, file], { stdio: ["inherit", "inherit", "inherit"] }).exitCode === 0;
        } catch (e) {
          out(`editor ${editor[0]} did not start (${e instanceof Error ? e.message : String(e)}); the text is unchanged`);
        }
        return ok ? readFileSync(file, "utf8").replace(/\n$/, "") : text;
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  };
}
