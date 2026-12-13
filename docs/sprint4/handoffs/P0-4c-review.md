Task: review P0-4c (stop on API connection errors), plus one P0-5 deny-list change
Phase: 0
Goal: confirm the replay harness is fit to rerun baseline pass 1. You are read-only: no edits, and no live or paid call.

Read handoffs/P0-4c-api-error-stop.md for the why. The lead decided that "Request timed out" stays `run_error` and does not stop the pass.

**Check in evals/replay.ts and replay.test.ts (diff against HEAD):**
- `API_DOWN_RE` matches the incident's text ("API Error: Unable to connect to API: SSL certificate has expired") and the other connection errors, but not a timeout, a 500, or a usage limit.
- A usage limit is still reported as `limit`.
- `api_error` is in NOT_RUN, stops later rows, has a summary line, and exits 3.
- `state.stop` replaced `state.limit` everywhere, with no path left that ignores it.
- A row that failed after real work (like the 108-turn one at $3.51) is left out of the numbers, and its cost is still counted in `spent`.
- Helpers imported by evals/switch-tests.ts are unchanged.
- Removing the new branch fails the test. The lead checked this: 1 fail.

**Also check** evals/switch-tests.ts:33. The P0-5 builder added `'Glob', 'Grep'` to the deny list during its live run, after the start probe listed them. That change has not been reviewed. Confirm it only tightens isolation.

Report: pass or needs changes, with numbered findings (file:line, severity, smallest fix).
