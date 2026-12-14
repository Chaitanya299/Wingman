# Sprint 4 known issues

Minor review findings and other issues that nobody fixes now. The lead adds one row per finding, with the task id. A minor finding is anything that is not wrong behaviour, a safety issue, a failing test or a break from the plan. To fix one later, the developer picks it.

| Task | Issue | Found by | Date |
| --- | --- | --- | --- |
| P0-4 | `npm_*` variable leak: `bun run evals/replay.ts` sets `npm_config_local_prefix` and other `npm_*` variables to this repo, and `childEnv()` passes them to both the claude run and the check. In baseline pass 2, row orient-3d59e024bf's npm postinstall used them and installed orient's files into this repo's main checkout (`.agents/` and `.opencode/`, 16 files). No effect on the numbers was found. Fix: drop `npm_*` in the harness's child environment. | Lead, pass 2 snapshot check | 2026-12-14 |
