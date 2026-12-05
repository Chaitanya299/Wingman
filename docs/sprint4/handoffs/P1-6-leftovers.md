Task: review three small P1-6 fixes from the live check (L-findings in progress.md, P1-6 row)
Phase: 1, Stage B wrapper
Goal: Check the three fixes below do what they say and break nothing. Give a verdict.
Code: `git diff -- engine/ui/session.ts engine/ui/ui.test.ts engine/pipeline.ts engine/pipeline.test.ts`.
You own: nothing. Read-only: change no files.

What the lead changed
1. The r offer skips refusals Wingman's own deny rules cover (allow-list recheck note: deny refusals appear in permission_denials, and the allow rule r adds cannot beat a deny rule). `covers(deny, rule)` in engine/ui/session.ts turns a deny rule into a regex (`*` is any text, newlines included; everything else literal) and tests the denial's rule (`Bash(<command>)` or a tool name). Covered denials print "blocked by Wingman's deny rules: …" with no offer; the rest get the usual "denied: …" and "[r] allow and carry on". If all are covered, no key is asked. `ponytail:` it matches the call's text; Claude Code matches parsed words, so an escaped spelling it refused may still be offered.
2. `wingman run`'s JSON (L4): `framework` is null unless the prompt was sent as a brief (`reason === "brief"`); before, an "already clear" or raw send named the classifier's framework.
3. Decision-log day files (L5): named by the local date (`now` shifted by its timezone offset), not the UTC date; a turn at 4 am IST had gone into the previous day's file. Retention still compares the file's date with `now`, now off by at most the timezone offset.
Tests: ui.test.ts, a deny-covered denial is shown as blocked, no r offer, one turn sent; the run test expects `framework: null` for a raw and an "already clear" send; pipeline.test.ts, local 00:30 and 23:30 both land in that day's file.
Lead's rerun (5 December 2026): `bun test engine/ui engine/pipeline.test.ts` 53 pass; tsc clean.

Done when: a verdict with evidence. Check in particular:
- `covers`: can a crafted denied command make it throw (a regex built from a deny rule only, never from the command) or match a deny rule it should not (anchors, special characters such as `(`, `)`, `|`, `$`, `\`)? Try the real DENIED_TOOLS from bin/wingman.ts against plain, `--output` and escaped commands, and `Monitor`.
- Does anything else read `framework` from runOnce's JSON?
- Retention with local names: can a file be deleted a day early or kept a day late, and does it matter?
Run: ~/.bun/bin/bun test engine/ui engine bin; ~/.bun/bin/bun run test; ~/.bun/bin/bunx tsc --noEmit -p .; pgrep -fl fake-claude afterwards.
Limits: plan sign-in only, no API key, never --bare, never bypass permissions, never set EVAL_PROMPT_ENHANCER_MODE. No real claude -p run, no worktree, no evals/replay.ts. Do not write to ~/.wingman. No git stash. Do not commit. Keep prompt text out of your reply.
Reply: the verdict, the three fixes one by one with evidence, new findings with file and line, then the commands you ran.
