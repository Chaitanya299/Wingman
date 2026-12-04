// bin/wingman.test.ts: the command line. No model call: only parsing, and main() paths that exit before a turn.
import { expect, test } from "bun:test";
import { main, parseArgs, type Args } from "./wingman.ts";

const ok = (argv: string[]): Args => {
  const a = parseArgs(argv);
  if ("error" in a) throw new Error(a.error);
  return a;
};
const err = (argv: string[]) => {
  const a = parseArgs(argv);
  return "error" in a ? a.error : null;
};

test("options may come before or after the command", () => {
  expect(ok(["--cwd", "/w", "run", "fix it"])).toMatchObject({ cmd: "run", prompt: "fix it", cwd: "/w" });
  expect(ok(["run", "--no-text", "fix it", "--max-budget-usd", "1.5"])).toMatchObject({ cmd: "run", prompt: "fix it", budget: 1.5 });
  expect(ok(["run", "--no-text", "fix it"]).flags.has("--no-text")).toBe(true);
  expect(ok(["--auto"])).toMatchObject({ cmd: "" });
  expect(ok(["new", "--raw"]).cmd).toBe("new");
  expect(ok(["run", "--", "--looks like an option"]).prompt).toBe("--looks like an option");
});

test("eval passes everything after it to the replay harness", () => {
  expect(ok(["eval", "--max-cost-usd", "5", "--ids", "a,b"])).toMatchObject({ cmd: "eval", rest: ["--max-cost-usd", "5", "--ids", "a,b"] });
});

test("bad input is refused with one line", () => {
  expect(err(["frob"])).toBe("unknown command: frob");
  expect(err(["--frob"])).toBe("unknown option: --frob");
  expect(err(["run"])).toContain("takes one prompt");
  expect(err(["run", "a", "b"])).toContain("takes one prompt");
  expect(err(["new", "extra"])).toBe("unexpected argument: extra");
  expect(err(["--cwd"])).toBe("--cwd needs a value");
  for (const b of ["0", "-1", "abc", "Infinity", "NaN"]) expect(err(["--max-budget-usd", b])).toContain("positive number");
  expect(err(["--permission-mode", "bypassPermissions"])).toContain("must be one of");
  expect(err(["--review", "--auto"])).toBe("pick one of --review and --auto");
});

test("main: --version, --help, doctor and bad input exit before any turn", async () => {
  expect(await main(["--version"])).toBe(0);
  expect(await main(["--help"])).toBe(0);
  expect(await main(["doctor"])).toBe(2);
  expect(await main(["--cwd", "/tmp", "run"])).toBe(2);
  expect(await main(["--max-budget-usd", "Infinity", "run", "x"])).toBe(2);
});
