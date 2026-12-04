// bin/build.test.ts: package.json's build script must produce a binary that runs bin/wingman.ts
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

test("the build script's binary runs bin/wingman.ts", async () => {
  const dir = mkdtempSync(join(tmpdir(), "wingman-"));
  const out = join(dir, "wingman");
  try {
    // Run the real script, with only its output path moved; process.execPath is this bun, so PATH doesn't matter.
    const pkg = await Bun.file(join(root, "package.json")).json();
    const [cmd, ...args] = String(pkg.scripts.build).split(" ").map((a) => (a === "dist/wingman" ? out : a));
    expect(cmd).toBe("bun");
    expect(args).toContain("--compile");
    expect(args).toContain(out);
    const b = Bun.spawnSync([process.execPath, ...args], { cwd: root });
    expect(b.exitCode).toBe(0);
    const { VERSION } = await import("./wingman.ts");
    expect(Bun.spawnSync([out, "--version"]).stdout.toString().trim()).toBe(`wingman ${VERSION}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
