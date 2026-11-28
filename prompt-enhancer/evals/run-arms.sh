#!/usr/bin/env bash
# Phase 5 eval: no plugin vs nudge vs enhance, then the pre-set decision rule.
#   baseline = the no-plugin arm of the nudge run (claude plugin eval's built-in without-arm)
#   nudge    = EVAL_PROMPT_ENHANCER_MODE=nudge,   --ablation with-without
#   enhance  = EVAL_PROMPT_ENHANCER_MODE=enhance, --ablation none (compared with the same baseline)
# EVAL_* variables from this shell reach every child session (plugin-evals.md, prompt.md `env` row),
# so the mod's $.env.get('EVAL_PROMPT_ENHANCER_MODE') sees the forced mode.
# Usage: prompt-enhancer/evals/run-arms.sh [--runs 5] [--max-cost-usd 150] [--model sonnet]
#                                          [--judge-model sonnet] [--concurrency 4] [--case <glob>]
#        prompt-enhancer/evals/run-arms.sh --summarize <results/arms-...>   (re-print, no runs)
# --max-cost-usd 0 is a free check that every case loads (nothing runs).
set -euo pipefail

RUNS=5
MAX_COST_USD=150     # list-price estimate ceiling for both invocations together
MODEL=sonnet         # pinned so a model rollout isn't read as a plugin effect
JUDGE_MODEL=sonnet
CONCURRENCY=4        # agent runs in flight (1-8); they share one rate limit
CASE=
OUT=

while [ $# -gt 0 ]; do
  case "$1" in
    --runs) RUNS=$2; shift 2 ;;
    --max-cost-usd) MAX_COST_USD=$2; shift 2 ;;
    --model) MODEL=$2; shift 2 ;;
    --judge-model) JUDGE_MODEL=$2; shift 2 ;;
    --concurrency) CONCURRENCY=$2; shift 2 ;;
    --case) CASE=$2; shift 2 ;;
    --summarize) OUT=$2; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 64 ;;
  esac
done

PLUGIN=$(cd "$(dirname "$0")/.." && pwd)
# A history case resumes <case>/history.jsonl, and Claude Code writes the resumed session (account email, org ids,
# home PATH) back beside it as <case>/<session-id>.jsonl. Runs still resume from history.jsonl; delete the copies.
trap 'rm -f "$PLUGIN"/evals/*/????????-????-????-????-????????????.jsonl' EXIT
SUMMARIZE_ONLY=${OUT:+1}
OUT=${OUT:-"$PLUGIN/evals/results/arms-$(date +%Y%m%dT%H%M%S)"}
mkdir -p "$OUT"
# ponytail: fixed 2:1 budget split (the nudge invocation runs two arms); rebalance if one side starves
NUDGE_BUDGET=$(python3 -c "print(round($MAX_COST_USD * 2 / 3, 2))")
ENHANCE_BUDGET=$(python3 -c "print(round($MAX_COST_USD / 3, 2))")

run_arm() { # <mode> <ablation> <budget>
  local status=0
  # Plain-CLI parity: a Desktop session passes CLAUDE_CODE_* / CLAUDECODE down and the eval allowlist keeps most of
  # them, so clear them (CLAUDE_CODE_OAUTH_TOKEN stays for unattended login). No API keys (CONTRACT.md).
  ( for v in $(compgen -e | grep '^CLAUDE' | grep -vx CLAUDE_CODE_OAUTH_TOKEN); do unset "$v"; done; unset ANTHROPIC_API_KEY
  EVAL_PROMPT_ENHANCER_MODE=$1 exec claude plugin eval "$PLUGIN" ${CASE:+--case "$CASE"} \
    --runs "$RUNS" -j "$CONCURRENCY" --ablation "$2" --model "$MODEL" --judge-model "$JUDGE_MODEL" \
    --max-cost-usd "$3" --threshold 0 --scaffold --trust-plugin --no-publish \
    --output-dir "$OUT/$1" --allow-tools Bash Write Edit ) || status=$?
  echo "$1 exit $status" >> "$OUT/exit-codes.txt"
}

if [ -z "$SUMMARIZE_ONLY" ]; then
  run_arm nudge with-without "$NUDGE_BUDGET"
  run_arm enhance none "$ENHANCE_BUDGET"
fi

python3 - "$OUT" <<'EOF' | tee "$OUT/summary.txt"
import json, math, os, sys

out = sys.argv[1]
def load(mode):
    p = os.path.join(out, mode, 'aggregate-result.json')
    return json.load(open(p)) if os.path.exists(p) else None

nudge, enhance = load('nudge'), load('enhance')
print('ASSUMPTION MODE: eval runs are headless, so the enhancer cannot ask; its questions become [assumed] lines.')
codes_path = os.path.join(out, 'exit-codes.txt')
codes = open(codes_path).read() if os.path.exists(codes_path) else ''
print('exit codes:', codes.replace('\n', '  ') or 'n/a')
# exit 1 = load/API/run-start failure, 2 = cost ceiling or auth (--threshold 0 rules out score failures)
exit_of = dict(line.split()[0::2] for line in codes.splitlines() if len(line.split()) == 3)   # "<mode> exit <n>"
bad_exit = any(exit_of.get(m, '0') != '0' for m in ('nudge', 'enhance'))
if not nudge or not enhance:
    sys.exit('No aggregate-result.json for one of the arms: nothing to compare.')

def api_failed(case):
    # A run that ended on an API error scores 0 with no grader results; timeouts and turn caps keep their graders.
    return any(r.get('error') and not r.get('graders') for arm in case.get('arms', {}).values() for r in arm)

enh = {c['name']: c for c in enhance['cases']}
rows = []
for c in nudge['cases']:
    a, e = c['aggregates'], enh.get(c['name'])
    if a.get('delta') is None or e is None:
        print(f"skip {c['name']}: no baseline or no enhance score")
        continue
    if api_failed(c) or api_failed(e):
        print(f"skip {c['name']}: a run ended on an API error (scored 0 without grading)")
        continue
    base = a['score'] - a['delta']
    rows.append((c['name'], base, a['score'], e['aggregates']['score']))

errors = sum(1 for d in (nudge, enhance) for c in d['cases'] for arm in c.get('arms', {}).values() for r in arm if r.get('error'))
print(f"\n{'case':28} {'none':>6} {'nudge':>6} {'enh':>6}")
for name, b, n, e in rows:
    print(f'{name:28} {b:6.2f} {n:6.2f} {e:6.2f}')
if not rows:
    sys.exit('No comparable cases.')

mean = lambda xs: sum(xs) / len(xs)
# Rounded once, so an exact 0.10 gap isn't 0.0999... in floating point.
d_nudge = round(mean([n - b for _, b, n, _ in rows]), 9)
d_enh = round(mean([e - b for _, b, _, e in rows]), 9)
gap = round(d_enh - d_nudge, 9)
# Pre-set rule (docs/prompt-enhancer-plan.md, Phase 5); "beats no plugin" means delta > 0.
if d_nudge <= 0 and d_enh <= 0:
    decision = 'DISABLE (neither mode beats no plugin)'
elif gap >= 0.10:
    decision = 'KEEP ENHANCE'
else:
    decision = 'SWITCH TO NUDGE'
if decision != 'KEEP ENHANCE' and not decision.startswith('DISABLE') and d_nudge <= 0:
    decision += ' (note: nudge itself does not beat no plugin)'
partial = nudge.get('partial') or enhance.get('partial')
print(f'\ncases compared: {len(rows)}  runs with errors: {errors}  cost: ${nudge.get("costUsd", 0) + enhance.get("costUsd", 0):.2f}')
print(f'delta(nudge) = {d_nudge:+.3f}   delta(enhance) = {d_enh:+.3f}   delta(enhance) - delta(nudge) = {gap:+.3f}')
flag = '   [do not act on this: an eval invocation exited non-zero or stopped early]' if bad_exit or partial else ''
print(f'decision (assumption mode): {decision}{flag}')

# Optional fourth arm: another build's enhance run saved as <out>/enhance-alt/ (same flags, same baseline).
alt = load('enhance-alt')
if alt:
    altc = {c['name']: c for c in alt['cases']}
    quad = [(name, b, n, e, altc[name]['aggregates']['score']) for name, b, n, e in rows
            if name in altc and not api_failed(altc[name])]
    alt_flag = '   [do not act on this: the alt invocation exited non-zero or stopped early]' if exit_of.get('enhance-alt', '0') != '0' or alt.get('partial') else ''
    print(f'\nFOUR ARMS (assumption mode), {len(quad)} cases common to all arms{alt_flag}')
    if quad:
        base_mean = mean([q[1] for q in quad])
        print(f"{'arm':16} {'mean':>6} {'delta vs none':>14}")
        for label, i in (('no plugin', 1), ('nudge', 2), ('enhance (ours)', 3), ('enhance (alt)', 4)):
            print(f'{label:16} {mean([q[i] for q in quad]):6.3f} {mean([q[i] for q in quad]) - base_mean:+14.3f}')
        print(f"\n{'case':28} {'ours':>6} {'alt':>6}")
        for q in quad:
            print(f'{q[0]:28} {q[3]:6.2f} {q[4]:6.2f}')
        diffs = [round(q[3] - q[4], 9) for q in quad]
        w, t, l = sum(d > 0 for d in diffs), sum(d == 0 for d in diffs), sum(d < 0 for d in diffs)
        md = round(mean(diffs), 9)
        sd = (sum((d - md) ** 2 for d in diffs) / (len(diffs) - 1)) ** 0.5 if len(diffs) > 1 else 0.0
        half = 1.96 * sd / math.sqrt(len(diffs))   # ponytail: normal approximation; bootstrap if n stays small
        p = min(1.0, 2 * sum(math.comb(w + l, i) for i in range(min(w, l) + 1)) / 2 ** (w + l)) if w + l else 1.0
        print(f'\nhead-to-head delta(ours) - delta(alt) = {md:+.3f}  95% CI {md - half:+.3f}..{md + half:+.3f}')
        print(f'paired per case: ours wins {w}, ties {t}, alt wins {l}; two-sided sign test p = {p:.3f}')
        noise = (md - half > 0 or md + half < 0) and p < 0.05
        print('gap ' + ('EXCEEDS' if noise else 'is WITHIN') + ' noise (needs the CI to exclude 0 and sign-test p < 0.05)')
    print(f"alt cost: ${alt.get('costUsd', 0):.2f}")
print(f'results: {out}')
EOF
