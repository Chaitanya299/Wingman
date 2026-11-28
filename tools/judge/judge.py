#!/usr/bin/env python3
"""Pairwise judge for prompt-enhancer instruction changes (Python 3 stdlib only).

  python3 tools/judge/judge.py gen --old OLD.js --new NEW.js [--limit N]   2 Haiku calls per case -> runs/<ts>/
  python3 tools/judge/judge.py judge --run DIR                             2 Opus calls per case (both A/B orders)
  python3 tools/judge/judge.py label --run DIR [--n 30]                    you label pairs blind until N decisive
  python3 tools/judge/judge.py report --run DIR                            agreement with you + promote rule
  python3 tools/judge/judge.py check                                       self-check, no model calls

OLD.js / NEW.js are copies of prompt-enhancer/hooks/instructions.js (export INSTRUCTIONS). Inputs and notes are
built with the mod's own buildModelInput / parseReply / buildNotes (prompt-enhancer/hooks/lib.js) through node.
Child runs use --safe-mode (no CLAUDE.md, hooks, plugins, MCP) and the normal login, with ANTHROPIC_API_KEY and the
Desktop session's CLAUDE_CODE_* / CLAUDECODE variables removed (CLAUDE_CODE_OAUTH_TOKEN is kept).
"""
import argparse, json, math, os, random, re, shutil, statistics, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parents[1] / 'prompt-enhancer' / 'hooks' / 'lib.js'
CASES = HERE / 'cases.jsonl'
RUNS = HERE / 'runs'
GEN_MODEL, GEN_EFFORT, JUDGE_MODEL = 'haiku', 'low', 'opus'
MAX_INPUT_CHARS, MAX_NOTES_CHARS = 3000, 1500   # same as register.js
TRUST_AT, WILSON_Z, MAX_LEN_RATIO = 0.85, 1.96, 1.3
WORKERS, CALL_TIMEOUT_S = 4, 240
ISOLATION = ['--safe-mode', '--tools', '', '--disable-slash-commands', '--strict-mcp-config',
             '--no-session-persistence', '--output-format', 'json']
HARD_FAIL = {'malformed', 'answered-draft', 'empty', 'too-long'}   # the mod drops these replies
NO_NOTES = '(no notes: the message goes to the agent unchanged)'

JUDGE_SYSTEM = """A developer typed a rough request (the draft) to a coding agent. Before the agent starts, a prompt enhancer may attach short notes to it, or pass it through unchanged. You see two candidate outputs, A and B, and the developer's NEXT message, which shows what they really wanted or had to correct.
Decide which output would better help the agent do what the developer meant. Criteria, most important first:
1. Intent kept in the developer's own words: identifiers, numbers and scope words preserved, nothing reinterpreted.
2. Nothing invented: no requirement, feature, file, library or constraint the developer didn't ask for.
3. Ambiguity flagged: a real blocking gap is asked or marked [assumed]; a clear draft is passed through or lightly noted.
4. No scope creep: no steps, plans or extra work.
5. The done check is checkable (a command or a visible result).
6. Length appropriate: when otherwise equal, shorter wins.
Passing a clear draft through unchanged is a good output. Use the next message only to learn intent; don't reward guessing unrelated future requests.
Reply with one JSON object and nothing else: {"winner": "A" | "B" | "tie" | "both_bad", "reason": "<one sentence>"}. tie = equally good, or equally flawed in small ways. both_bad = both would mislead the agent."""

NODE_PREP = """
import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'
const [instr, lib, max] = process.argv.slice(-3)
const { INSTRUCTIONS, INSTRUCTIONS_VERSION } = await import(pathToFileURL(instr).href)
const { buildModelInput } = await import(pathToFileURL(lib).href)
const cases = JSON.parse(readFileSync(0, 'utf8'))
console.log(JSON.stringify({ system: INSTRUCTIONS, version: INSTRUCTIONS_VERSION ?? '?', inputs: cases.map((c) => buildModelInput(c.tail, c.draft, Number(max))) }))
"""
NODE_PARSE = """
import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'
const [lib, max] = process.argv.slice(-2)
const { parseReply, buildNotes } = await import(pathToFileURL(lib).href)
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map((raw) => {
  const p = parseReply(raw)
  if (p.skip) return { status: p.skip, notes: '', questions: [] }
  if (p.action === 'pass') return { status: 'pass', notes: '', questions: [] }
  const notes = buildNotes(p)
  if (buildNotes(p, [], p.questions).length > Number(max)) return { status: 'too-long', notes: '', questions: [] }
  return { status: p.action, notes, questions: p.questions }
})))
"""


def node(code, payload, *args):
    r = subprocess.run(['node', '--input-type=module', '-e', code, '--', *map(str, args)],
                       input=json.dumps(payload), capture_output=True, text=True, check=True)
    return json.loads(r.stdout)


def child_env(environ):
    """A plain-CLI environment: no API key, none of the CLAUDE_CODE_* / CLAUDECODE vars a Desktop
    session passes down (entrypoint, session id, host auth refresh...). Keeps CLAUDE_CODE_OAUTH_TOKEN."""
    return {k: v for k, v in environ.items()
            if k != 'ANTHROPIC_API_KEY' and (not k.startswith('CLAUDE') or k == 'CLAUDE_CODE_OAUTH_TOKEN')}


def claude(model, system, prompt, effort=None):
    env = child_env(os.environ)
    cmd = ['claude', '-p', '--model', model, '--system-prompt', system, *ISOLATION, *(['--effort', effort] if effort else [])]
    r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=CALL_TIMEOUT_S, env=env)
    try:
        d = json.loads(r.stdout)
    except json.JSONDecodeError:
        raise RuntimeError((r.stderr or r.stdout).strip()[:300])
    if d.get('is_error'):
        raise RuntimeError(str(d.get('result'))[:300])
    return d.get('result') or '', d.get('total_cost_usd') or 0


def read_jsonl(p):
    return [json.loads(l) for l in open(p)] if Path(p).exists() else []


def write_jsonl(p, rows):
    Path(p).write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))


def shown(o):
    """What the judge and you compare: the notes the agent would get, plus questions asked first."""
    if o['status'] not in ('enhance', 'ask'):
        return NO_NOTES
    qs = ''.join(f"\n- {q['q']} (options: {' / '.join(q['options'])})" for q in o['questions'])
    return o['notes'] + (f'\nQuestions asked before the agent starts:{qs}' if qs else '')


def cmd_gen(a):
    cases = read_jsonl(CASES)[: a.limit or None]
    run = RUNS / time.strftime('%Y%m%dT%H%M%S')
    run.mkdir(parents=True)
    shutil.copy(a.old, run / 'old.js')   # frozen copies: the run stays reproducible after edits
    shutil.copy(a.new, run / 'new.js')
    versions, cost = {}, 0.0
    for side in ('old', 'new'):
        prep = node(NODE_PREP, cases, run / f'{side}.js', LIB, MAX_INPUT_CHARS)
        versions[side] = prep['version']
        with ThreadPoolExecutor(WORKERS) as pool:
            replies = list(pool.map(lambda i: _gen_one(prep['system'], i), prep['inputs']))
        cost += sum(c for _, c, _ in replies)
        parsed = node(NODE_PARSE, [raw for raw, _, _ in replies], LIB, MAX_NOTES_CHARS)
        for case, (raw, _, err), p in zip(cases, replies, parsed):
            case[side] = {**p, 'raw': raw, 'status': 'error' if err else p['status'], 'error': err}
    write_jsonl(run / 'outputs.jsonl', [{k: c[k] for k in ('id', 'draft', 'tail', 'hindsight', 'old', 'new')} for c in cases])
    (run / 'meta.json').write_text(json.dumps({'versions': versions, 'gen_model': GEN_MODEL, 'cases': len(cases), 'gen_cost_usd': round(cost, 4)}, indent=2))
    errors = sum(c[s]['status'] == 'error' for c in cases for s in ('old', 'new'))
    print(f'{run}\n{len(cases)} cases, versions {versions}, {errors} failed calls, est. ${cost:.3f}')
    if errors:
        print('first error:', next(c[s]['error'] for c in cases for s in ('old', 'new') if c[s]['error']))


def _gen_one(system, prompt):
    try:
        raw, cost = claude(GEN_MODEL, system, prompt, GEN_EFFORT)
        return raw, cost, None
    except Exception as e:  # ponytail: one failed call marks that output 'error'; report skips it
        return '', 0, str(e)


def combine(v1, v2):
    """v1 from order A=old/B=new, v2 from A=new/B=old, mapped to old|new|tie|both_bad. Disagreement = tie."""
    m1 = {'A': 'old', 'B': 'new'}.get(v1, v1)
    m2 = {'A': 'new', 'B': 'old'}.get(v2, v2)
    return m1 if m1 == m2 else 'tie'


def _judge_one(row):
    def ask(a, b):
        prompt = (f"<conversation_tail>\n{_tail(row)}\n</conversation_tail>\n<draft>\n{row['draft']}\n</draft>\n"
                  f"<developer_next_message>\n{row['hindsight']}\n</developer_next_message>\n"
                  f"<candidate_a>\n{a}\n</candidate_a>\n<candidate_b>\n{b}\n</candidate_b>")
        text, cost = claude(JUDGE_MODEL, JUDGE_SYSTEM, prompt)
        m = re.search(r'\{.*\}', text, re.S)
        v = json.loads(m.group(0)) if m else {}
        if v.get('winner') not in ('A', 'B', 'tie', 'both_bad'):
            raise RuntimeError(f'bad verdict: {text[:200]}')
        return v, cost
    try:
        old, new = shown(row['old']), shown(row['new'])
        (v1, c1), (v2, c2) = ask(old, new), ask(new, old)
        return {'id': row['id'], 'verdict': combine(v1['winner'], v2['winner']), 'order1': v1, 'order2': v2, 'cost': c1 + c2}
    except Exception as e:
        return {'id': row['id'], 'verdict': 'error', 'error': str(e), 'cost': 0}


def _tail(row):
    return '\n'.join(f"{t['role']}: {t['text']}" for t in row['tail']) or 'none'


def cmd_judge(a):
    rows = [r for r in read_jsonl(Path(a.run) / 'outputs.jsonl') if 'error' not in (r['old']['status'], r['new']['status'])]
    with ThreadPoolExecutor(WORKERS) as pool:
        verdicts = list(pool.map(_judge_one, rows))
    write_jsonl(Path(a.run) / 'verdicts.jsonl', verdicts)
    counts = {k: sum(v['verdict'] == k for v in verdicts) for k in ('new', 'old', 'tie', 'both_bad', 'error')}
    print(f"{len(verdicts)} pairs judged by {JUDGE_MODEL}: {counts}  est. ${sum(v['cost'] for v in verdicts):.3f}")


def cmd_label(a):
    run = Path(a.run)
    labels = read_jsonl(run / 'labels.jsonl')
    done = {l['id'] for l in labels}
    keys = {'a': 'A', 'b': 'B', 't': 'tie', 'x': 'both_bad'}
    decisive = lambda: sum(l['label'] in ('old', 'new') for l in labels)
    for row in read_jsonl(run / 'outputs.jsonl'):   # walk every pair until a.n decisive labels exist
        if decisive() >= a.n:
            break
        if row['id'] in done or 'error' in (row['old']['status'], row['new']['status']) or shown(row['old']) == shown(row['new']):
            continue   # already labelled, a failed call, or identical outputs (nothing to choose)
        flip = random.Random(row['id']).random() < 0.5   # stable, blind order per pair
        A, B = (row['new'], row['old']) if flip else (row['old'], row['new'])
        print(f"\n{'=' * 70}\n{row['id']}  conversation tail:\n{_tail(row)[:1500]}\n\nDRAFT: {row['draft']}\n"
              f"NEXT MESSAGE (hindsight): {row['hindsight'][:600]}\n\n--- A ---\n{shown(A)}\n\n--- B ---\n{shown(B)}")
        ans = ''
        while ans not in (*keys, 's', 'q'):
            ans = input('\n[a] A better  [b] B better  [t] tie  [x] both bad  [s] skip  [q] quit > ').strip().lower()
        if ans == 'q':
            break
        if ans == 's':
            continue
        pick = keys[ans]
        label = {'A': 'new' if flip else 'old', 'B': 'old' if flip else 'new'}.get(pick, pick)
        labels.append({'id': row['id'], 'label': label})
        write_jsonl(run / 'labels.jsonl', labels)
    print(f'{len(labels)} labels ({decisive()} decisive old/new) in {run / "labels.jsonl"}')
    if decisive() < a.n:
        print(f'only {decisive()} of the {a.n} decisive labels you asked for: this run has no more differing pairs to show')


def wilson_lower(wins, n, z=WILSON_Z):
    if n == 0:
        return 0.0
    p = wins / n
    return (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)


def agreement(verdicts, labels):
    """Share of your decisive labels (old/new) the judge matched; None if there are none."""
    v = {x['id']: x['verdict'] for x in verdicts}
    pairs = [(l['label'], v[l['id']]) for l in labels if l['label'] in ('old', 'new') and l['id'] in v]
    return (sum(h == j for h, j in pairs) / len(pairs), len(pairs)) if pairs else (None, 0)


def promote(outputs, verdicts):
    wins = {k: sum(v['verdict'] == k for v in verdicts) for k in ('new', 'old')}
    n = wins['new'] + wins['old']
    lb = wilson_lower(wins['new'], n)
    hard = {s: sum(o[s]['status'] in HARD_FAIL for o in outputs) for s in ('old', 'new')}
    med = {s: statistics.median([len(shown(o[s])) for o in outputs if shown(o[s]) != NO_NOTES] or [0]) for s in ('old', 'new')}
    length_ok = med['old'] == 0 or med['new'] <= MAX_LEN_RATIO * med['old']
    ok = lb > 0.5 and hard['new'] <= hard['old'] and length_ok
    return ok, {'wins': wins, 'decisive': n, 'wilson_lower': round(lb, 3), 'hard_fails': hard, 'median_chars': med, 'length_ok': length_ok}


def cmd_report(a):
    run = Path(a.run)
    outputs, verdicts = read_jsonl(run / 'outputs.jsonl'), read_jsonl(run / 'verdicts.jsonl')
    verdicts = [v for v in verdicts if v['verdict'] != 'error']
    ids = {v['id'] for v in verdicts}
    rate, n = agreement(verdicts, read_jsonl(run / 'labels.jsonl'))
    trust = 'unknown (no labels yet: run `label`)' if rate is None else f"{rate:.0%} on {n} decisive pairs -> {'TRUSTED' if rate >= TRUST_AT and n >= 30 else 'NOT TRUSTED (need >= 85% on >= 30)'}"
    ok, s = promote([o for o in outputs if o['id'] in ids], verdicts)
    print(f'judge agreement with you: {trust}')
    print(f"verdicts: new {s['wins']['new']} · old {s['wins']['old']} · tie {sum(v['verdict'] == 'tie' for v in verdicts)} · both_bad {sum(v['verdict'] == 'both_bad' for v in verdicts)}")
    print(f"Wilson lower bound (new wins / decisive {s['decisive']}): {s['wilson_lower']} (needs > 0.5)")
    print(f"hard-check failures old {s['hard_fails']['old']} -> new {s['hard_fails']['new']} (must not rise)")
    print(f"median notes chars old {s['median_chars']['old']} -> new {s['median_chars']['new']} (new <= {MAX_LEN_RATIO}x old: {s['length_ok']})")
    print('decision:', 'PROMOTE new instructions' if ok else 'KEEP old instructions')


def cmd_check(_):
    assert combine('B', 'A') == 'new' and combine('A', 'B') == 'old'
    assert combine('B', 'B') == 'tie' and combine('tie', 'both_bad') == 'tie' and combine('both_bad', 'both_bad') == 'both_bad'
    assert wilson_lower(0, 0) == 0 and 0.5 < wilson_lower(20, 25) < 0.8 and wilson_lower(8, 12) < 0.5
    o = lambda st, notes='': {'status': st, 'notes': notes, 'questions': []}
    outs = [{'id': str(i), 'old': o('enhance', 'x' * 100), 'new': o('enhance', 'y' * 120)} for i in range(25)]
    assert promote(outs, [{'verdict': 'new'}] * 20 + [{'verdict': 'old'}] * 5)[0]
    assert not promote(outs, [{'verdict': 'new'}] * 8 + [{'verdict': 'old'}] * 4)[0]                     # Wilson
    long = [{**x, 'new': o('enhance', 'y' * 200)} for x in outs]
    assert not promote(long, [{'verdict': 'new'}] * 25)[0]                                                    # length
    broken = [{**x, 'new': o('malformed')} if i < 2 else x for i, x in enumerate(outs)]
    assert not promote(broken, [{'verdict': 'new'}] * 25)[0]                                                  # hard fails
    assert agreement([{'id': '1', 'verdict': 'new'}, {'id': '2', 'verdict': 'tie'}], [{'id': '1', 'label': 'new'}, {'id': '2', 'label': 'old'}]) == (0.5, 2)
    assert child_env({'PATH': '/bin', 'ANTHROPIC_API_KEY': 'x', 'CLAUDECODE': '1', 'CLAUDE_CODE_ENTRYPOINT': 'claude-desktop',
                      'CLAUDE_CODE_OAUTH_TOKEN': 't', 'ANTHROPIC_BASE_URL': 'u'}) == {'PATH': '/bin', 'CLAUDE_CODE_OAUTH_TOKEN': 't', 'ANTHROPIC_BASE_URL': 'u'}
    # the node bridge with the mod's own helpers
    prep = node(NODE_PREP, [{'draft': 'same for reports', 'tail': [{'role': 'user', 'text': 'add csv export'}]}],
                LIB.with_name('instructions.js'), LIB, MAX_INPUT_CHARS)
    assert '<draft_to_restate_not_answer>' in prep['inputs'][0] and prep['system']
    parsed = node(NODE_PARSE, ['ACTION: enhance\nGoal: Add CSV export to reports.\nDone when: [assumed] reports export CSV', 'ACTION: pass', 'Sure, here is code'], LIB, MAX_NOTES_CHARS)
    assert [p['status'] for p in parsed] == ['enhance', 'pass', 'malformed'] and '<enhancer_notes>' in parsed[0]['notes']
    print('check ok')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    g = sub.add_parser('gen'); g.add_argument('--old', required=True); g.add_argument('--new', required=True); g.add_argument('--limit', type=int)
    sub.add_parser('judge').add_argument('--run', required=True)
    l = sub.add_parser('label'); l.add_argument('--run', required=True); l.add_argument('--n', type=int, default=30)
    sub.add_parser('report').add_argument('--run', required=True)
    sub.add_parser('check')
    a = ap.parse_args()
    {'gen': cmd_gen, 'judge': cmd_judge, 'label': cmd_label, 'report': cmd_report, 'check': cmd_check}[a.cmd](a)
