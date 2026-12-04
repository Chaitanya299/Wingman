# sprint4-stage-b
Focus: build Wingman Stage B (ADR-0009), a `wingman` entry point that runs Claude Code headless, beside the unchanged plugin.

## Done
- P0-1 project setup: Bun TypeScript package `wingman` in the repo root (strict `tsconfig.json` with `allowJs`, so Stage B can import the plugin's hooks), the empty Stage B folders, `config/enhancer.toml` placeholders, and new `.gitignore` lines for `node_modules/`, `dist/` and the prompt-text paths in `evals/`. `bun run test` runs only the Stage B folders (2 pass); `bun run build` compiles `bin/wingman` to `dist/wingman` (it needs `--loader :ts`, because the file has no extension). Plugin tests unchanged: 419 pass. Review passed on round 2.

## In progress
- P0-2 docs checker: verify flags, hooks and file formats against the official docs.

## Blocked
- Owner: rename `bin/wingman` to `bin/wingman.ts`? `tsc` cannot check a file with no extension. Needed before P1-6.
- Owner: who builds `claude/agents/` (Wingman's runtime agents) and `claude/skills/interview/`; no task owns them yet.
- Owner: commit `docs/sprint4/` (the plan and build records) or git-ignore it like `docs/sprint/`.

## Known issues
- `bin/build.test.ts` repeats the build command instead of reading `scripts.build`, and assumes `bun` is on PATH. Hand to P1-6, which owns `bin/`.
