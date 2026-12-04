// bin/build.test.ts: the compiled binary must run bin/wingman, not embed it as an asset
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("built binary prints the fixed line", () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-"));
  const out = join(dir, "wingman");
  try {
    const root = join(import.meta.dir, "..");
    const b = Bun.spawnSync(["bun", "build", "--compile", "bin/wingman", "--loader", ":ts", "--outfile", out], { cwd: root });
    expect(b.exitCode).toBe(0);
    const r = Bun.spawnSync([out]);
    expect(r.stdout.toString().trim()).toBe("wingman 0.0.0: not built yet");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
