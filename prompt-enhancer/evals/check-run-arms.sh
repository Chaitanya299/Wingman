#!/usr/bin/env bash
# Runnable check for run-arms.sh's decision rule: fake results in, expected decision out. No model calls.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

# fake <dir> <baseline> <nudge> <enhance>: one case with the given scores
fake() {
  mkdir -p "$1/nudge" "$1/enhance"
  printf '{"cases":[{"name":"c","aggregates":{"score":%s,"delta":%s},"arms":{"with":[],"without":[]}}]}' \
    "$3" "$(python3 -c "print($3 - $2)")" > "$1/nudge/aggregate-result.json"
  printf '{"cases":[{"name":"c","aggregates":{"score":%s},"arms":{"with":[]}}]}' "$4" > "$1/enhance/aggregate-result.json"
}

expect() { # <baseline> <nudge> <enhance> <expected decision prefix>
  local d="$TMP/$RANDOM"
  fake "$d" "$1" "$2" "$3"
  local got
  got=$("$HERE/run-arms.sh" --summarize "$d" | sed -n 's/^decision (assumption mode): //p')
  case "$got" in "$4"*) echo "ok   $1/$2/$3 -> $got" ;; *) echo "FAIL $1/$2/$3 -> $got (want $4)"; exit 1 ;; esac
}

expect 0.50 0.60 0.75 'KEEP ENHANCE'      # gap +0.15
expect 0.50 0.60 0.70 'KEEP ENHANCE'      # gap exactly +0.10 (floating point gives 0.0999...)
expect 0.50 0.60 0.65 'SWITCH TO NUDGE'   # gap +0.05, within 0.10
expect 0.50 0.70 0.55 'SWITCH TO NUDGE'   # nudge clearly better
expect 0.50 0.45 0.50 'DISABLE'           # neither beats no plugin
expect 0.50 0.40 0.55 'KEEP ENHANCE'      # gap +0.15, enhance beats baseline

# An enhance run that ended on an API error (error, no graders) drops its case; a non-zero exit code flags the decision.
d="$TMP/api"; fake "$d" 0.50 0.60 0.75
python3 - "$d" <<'EOF'
import json, sys
for mode, case in (('enhance', {'name': 'broken', 'aggregates': {'score': 0}, 'arms': {'with': [{'error': 'API Error: 529', 'graders': []}]}}),
                   ('nudge', {'name': 'broken', 'aggregates': {'score': 0.5, 'delta': 0.0}, 'arms': {'with': [], 'without': []}})):
    p = f'{sys.argv[1]}/{mode}/aggregate-result.json'
    d = json.load(open(p)); d['cases'].append(case); json.dump(d, open(p, 'w'))
EOF
printf 'nudge exit 0\nenhance exit 1\n' > "$d/exit-codes.txt"
out=$("$HERE/run-arms.sh" --summarize "$d")
if grep -q 'skip broken: a run ended on an API error' <<<"$out" && grep -q 'cases compared: 1 ' <<<"$out" && grep -q 'do not act on this' <<<"$out"; then
  echo "ok   API-error case skipped, non-zero exit flagged"
else
  echo "FAIL API-error skip / exit flag"; echo "$out"; exit 1
fi

# Optional fourth arm: enhance-alt/ gives the four-arm table and a paired head-to-head.
d="$TMP/alt"; fake "$d" 0.50 0.60 0.75
mkdir -p "$d/enhance-alt"
printf '{"cases":[{"name":"c","aggregates":{"score":0.60},"arms":{"with":[]}}],"costUsd":1.5}' > "$d/enhance-alt/aggregate-result.json"
out=$("$HERE/run-arms.sh" --summarize "$d")
if grep -q 'FOUR ARMS (assumption mode), 1 cases' <<<"$out" && grep -q 'enhance (alt)     0.600         +0.100' <<<"$out" \
   && grep -q 'ours wins 1, ties 0, alt wins 0' <<<"$out" && grep -q 'is WITHIN noise' <<<"$out"; then
  echo "ok   fourth arm: table and head-to-head"
else
  echo "FAIL fourth arm"; echo "$out"; exit 1
fi
