Task: P0-1 Project setup, review round 1 fixes
Phase: 0, baseline
Goal: Fix the reviewer's findings below in the files you created for P0-1. Nothing else changes.
Read first: your P0-1 handoff (docs/sprint4/handoffs/P0-1.md), your prompt (docs/sprint4/prompts/setup.md), and the findings below.
You own: the same files as in P0-1: package.json, bun.lock, tsconfig.json, bin/wingman, the placeholder files, config/enhancer.toml, CHANGELOG.md, your lines at the end of .gitignore. You may add one test file under bin/ for finding 1.
Inputs from earlier tasks: your P0-1 work, uncommitted, on branch sprint4-stage-b.
Shared types: none.

The reviewer's findings, word for word:

1. The build script stores bin/wingman as a file inside the binary instead of compiling it, so the built binary never runs (blocks the task; confirmed by a second reviewer)
What is wrong: Step 7 (and checklist 12.4, 'compiled into a single binary') needs bin/wingman compiled into one binary. bin/wingman has no file extension, so `bun build` reads it with Bun's file loader. The file is embedded as an asset, and the entry point only exports its path. The build succeeds and dist/wingman exists, so the handoff's proof ('show the binary exists') passes. But the binary never runs any code from bin/wingman. Nobody will notice until P1 code goes into bin/wingman. `bun bin/wingman` at runtime does run the code, which hides the problem.
Evidence: Tested in a copy of the project under the scratchpad, using the repo's exact build script `bun build --compile bin/wingman --outfile dist/wingman`, with bin/wingman set to `console.log("hello from wingman");`: the build reports `bundle 1 modules`, and `./dist/wingman` prints nothing and exits 0. With bin/wingman importing `../engine/val.ts`, it still reports `bundle 1 modules` and prints nothing, while `bun bin/wingman` prints `v= 42`. Running `bun build bin/wingman --outdir out` lists `wingman-t4w84vdb. (asset)`, and out/wingman.js is only `var wingman_default = "./wingman-t4w84vdb."; export { wingman_default as default };`. With `--loader :ts` added, the same file bundles 2 modules and the binary prints `v= 42`. Building from bin/wingman.ts gives the same result. The source is package.json line 8.
Smallest fix: Make the build compile bin/wingman as TypeScript. Option A: change the build script to `bun build --compile bin/wingman --loader :ts --outfile dist/wingman`. This works on Bun 1.3.10, but I am not sure the empty-extension loader mapping is documented or stable. Option B: make the entry file bin/wingman.ts and build that. This differs from the plan's literal name bin/wingman; the developer decides. Either way, add a test that the built binary prints something, such as a version line, so a no-op binary fails.

2. The type checker never sees bin/wingman, so strict TypeScript does not cover the entry point (should fix; confirmed by a second reviewer)
What is wrong: tsconfig.json includes "bin", but tsc only picks up .ts files. The extensionless bin/wingman is never type-checked, even when it holds TypeScript. The strict settings required by step 3 and the handoff will not cover the entry point. Option A from the first finding does not fix this; Option B does.
Evidence: `bunx tsc -p . --listFilesOnly` (node_modules lines removed) lists only engine/placeholder.test.ts and drivers/headless.ts. In the scratch copy, bin/wingman held `const x: number = 3; interface Bar {...}`, and it was still not listed. The include list is at tsconfig.json line 13.
Smallest fix: Keep the entry-point code in a .ts file: either bin/wingman.ts, or keep bin/wingman as a one-line shim that imports a .ts module. Either way the code is inside tsc's include.

3. (b) tsc rejects the planned imports of prompt-enhancer/hooks/lib.js and rewrite.js (TS7016) because tsconfig has no allowJs (should fix; confirmed by a second reviewer)
What is wrong: The plugin hooks are plain JavaScript ES modules (`export function gate`, `import ... from './lib.js'`). prompt-enhancer/ has no package.json and no .d.ts files. tsconfig.json is strict (noImplicitAny) and has no allowJs, so engine/gate.ts as gate-classifier.md asks for it fails tsc, and every imported function is typed `any`. bun test does not type-check, so tests still pass and nothing flags it, but 'strict TypeScript' gives no checking at the plugin boundary, and any `bunx tsc` run fails once gate.ts lands. A second, smaller point: Bun-style `import ... from './gate.ts'` fails tsc with TS5097 because allowImportingTsExtensions is off. Extensionless imports avoid that.
Evidence: In a /tmp copy with the setup's tsconfig, engine/gate.ts held `import { gate, stripBypass, typedText } from "../prompt-enhancer/hooks/lib.js"; import { hasSecret, rewriteSkip } from "../prompt-enhancer/hooks/rewrite.js";`. `bunx tsc -p .` exited 2 with: `engine/gate.ts(1,46): error TS7016: Could not find a declaration file for module '../prompt-enhancer/hooks/lib.js' ... implicitly has an 'any' type.` and the same for rewrite.js. `bun run test` passed (2 pass). After adding `"allowJs": true` (no checkJs), `bunx tsc -p .` exited 0, and --listFilesOnly showed lib.js and rewrite.js pulled in. Adding allowImportingTsExtensions as well also exited 0. Module format: grep shows `export` and `import` statements only, with no require or module.exports, in lib.js, rewrite.js, checks.js, simuser.js and register.js.
Smallest fix: Add `"allowJs": true` to compilerOptions in tsconfig.json. Optionally also add `"allowImportingTsExtensions": true`, which is allowed because noEmit is on.

4. @types/bun is set to "latest", which installed 1.4.5 types for the 1.3.10 Bun runtime (minor)
What is wrong: The type definitions are newer than the installed runtime. tsc can accept calls to Bun APIs that Bun 1.3.10 does not have, and they then fail when run. "latest" also changes on any fresh install made without the lockfile.
Evidence: package.json line 11: `"@types/bun": "latest"`. bun.lock resolves `@types/bun@1.4.5`, and node_modules/bun-types/package.json has version 1.4.5. `bun --version` prints 1.3.10.
Smallest fix: Pin `"@types/bun": "1.3.10"` (or whatever matches the installed Bun) and run bun install again. I did not check that this exact version is published.

5. tsconfig.json rejects imports that end in .ts, a common Bun style (minor)
What is wrong: With noEmit on and no allowImportingTsExtensions, tsc rejects any import ending in .ts. bun test and bun build accept such imports, so later parts could pass their Bun tests and still fail the `bunx tsc -p .` check. No plan item requires either style, so this is a risk, not a confirmed defect.
Evidence: In the scratch copy, engine/use.ts with `import { v } from "./val.ts"` makes `bunx tsc -p .` fail with: `engine/use.ts(1,19): error TS5097: An import path can only end with a '.ts' extension when 'allowImportingTsExtensions' is enabled.` The settings are at tsconfig.json lines 2 to 12.
Smallest fix: Add `"allowImportingTsExtensions": true` (allowed because noEmit is true), or tell later agents to write imports without the extension.

6. The .gitignore rule for evaluation files covers only .jsonl files directly in evals/, not in its subfolders (minor)
What is wrong: The new lines ignore evals/runs/, evals/cases/, evals/set/ and evals/*.jsonl. The path the eval prompt names (evals/prompts.jsonl) and run output in evals/runs/ are covered. Prompt text or transcripts written in any other evals/ subfolder can still be committed, and the repo is public. The eval agent is told to add its own paths before its first write, so this is a backstop, not a confirmed leak.
Evidence: `git check-ignore --no-index -v` matches evals/prompts.jsonl (.gitignore:19) and evals/runs/r1.json (.gitignore:16). It reports NOT ignored for evals/baseline/run1.jsonl and evals/transcripts/t1.json.
Smallest fix: Change line 19 to `evals/**/*.jsonl`, or ignore everything in evals/ except the code and .gitkeep files.

The lead's direction on these findings:
- Finding 1: keep the entry point's name bin/wingman, as the plan's layout names it. Use option A: add --loader :ts to the build script. Give bin/wingman a shebang line (#!/usr/bin/env bun) and one line of code that prints one fixed line, for example "wingman 0.0.0: not built yet", below its comment. Add one test under bin/ that runs the build with the same flags as the build script into a temporary folder, runs the built binary, and checks that it prints that line. That test must fail if --loader :ts is removed: show this by running it once without the flag (put the flag back afterwards).
- Finding 2: make no change. Renaming the entry point would change the plan; the lead asks the developer.
- Finding 3: add "allowJs": true. Prove it in a temporary copy of the repo under /tmp, not in the repo: a two-line .ts file in engine/ that imports gate from prompt-enhancer/hooks/lib.js and hasSecret from prompt-enhancer/hooks/rewrite.js passes bunx tsc -p . and bun test. Delete the copy afterwards. Do not leave any engine/gate.ts or other engine code in the repo.
- Finding 4: pin @types/bun to the version that matches the installed Bun (bun --version). Check the version is published first (for example bun pm view @types/bun versions, or npm view @types/bun versions). If 1.3.10 is not published, use the nearest 1.3.x that is, and say which.
- Finding 5: add "allowImportingTsExtensions": true.
- Finding 6: change evals/*.jsonl to evals/**/*.jsonl, so .jsonl files in any evals/ subfolder are ignored too. Show git check-ignore -v --no-index for evals/prompts.jsonl and evals/x/y.jsonl.

Done when:
- Each of findings 1, 3, 4, 5 and 6 is fixed as directed, with the command and output that proves it.
- bun run test passes (now 2 tests or more) and still runs nothing from prompt-enhancer/tests/.
- bun run build succeeds and ./dist/wingman prints the fixed line.
- bunx tsc -p . is clean.
- cd prompt-enhancer && claude plugin test still passes (419).
- git status shows only your files; git diff .gitignore shows only added lines.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. Leave prompt-enhancer/, tools/judge/, .claude-plugin/ and ~/jarvis unchanged; they stay unchanged without the developer's yes. Never overwrite or delete an existing file without the developer's yes, except your own P0-1 files listed above. Do not touch docs/. Keep prompt text out of git: the repo is public. Do not commit; the lead commits. Stay on branch sprint4-stage-b.
Reply in the reply format: Status, Built, Files changed, Proof, Not done, Questions, Outside my area.
