#!/usr/bin/env python3
"""Pairwise judge for prompt-enhancer instruction changes (Python 3 stdlib only).

  python3 tools/judge/judge.py gen --old OLD.js --new NEW.js [--limit N]   2 Haiku calls per case -> runs/<ts>/
  python3 tools/judge/judge.py judge --run DIR                             2 Opus calls per case (both A/B orders)
  python3 tools/judge/judge.py label --run DIR [--n 30]                    you label pairs blind until N decisive
  python3 tools/judge/judge.py report --run DIR                            agreement with you + promote rule
  python3 tools/judge/judge.py check                                       self-check, no model calls
  python3 tools/judge/judge.py suite [--cases F] [--limit N] [--repeat N] [--workers 4] [--max-cost-usd 0.50]
                                                                           rewrite mode, 1 Haiku call per row -> runs/suite-<ts>/

suite runs rewrite mode (ADR-0007) on cases-rewrite.jsonl through the mod's own rewriteSkip / buildRewriteInput /
parseRewrite (with the hook's 1200-token cap) / checkRewrite, or checkAsk for a reply with a question (no
$.session.redact here) and REWRITE_INSTRUCTIONS.
Verdict: skip:<reason> | keep | refused:<parse reason or guard:check> | timeout (duration_api_ms past the hook's 6 s)
| rewrite | ask (a rewrite with one question). A row passes when the verdict or its kind is in its "expect"
("rewrite|keep" allows either, "skip:paste" names the reason) and, for a rewrite or an ask, every "must" regex matches
the rewrite text and no "must_not" does (case-insensitive); for an ask, every "ask_must" regex also matches the
question, its option labels and their "adds" sentences joined. A row without "ask" in its expect fails any ask.
An unusable reply (refused:malformed / truncated / empty / answered-draft / bad-question) fails. Other refusals (guard:*, too-long)
and timeouts send the original, so they count as keep; the "prompt pass" count fails those refusals too, so a prompt
regression the guard catches still shows. With --repeat N every row weighs 1 (its passes / attempts).
Raw replies go to runs/suite-<ts>/raw.jsonl before parsing.

Rewrite mode, pairwise (sprint 3, docs/sprint3/CONTRACT.md):
  python3 tools/judge/judge.py gen --mode rewrite --old none --new hooks --samples 3 [--limit N] [--max-cost-usd 1]
  python3 tools/judge/judge.py judge --run DIR [--max-cost-usd 5]
  then label and report as above.
--old none is the prompt as typed (no model call); any other side is a hooks dir ('hooks' = prompt-enhancer/hooks)
whose instructions.js, rewrite.js, lib.js and checks.js are frozen into the run, so r005 vs r006 still runs after edits.
Each side runs exactly as register.js rewriteDraft does (rewriteSkip, buildRewriteInput, the 1,200-token cap, parseRewrite,
checkRewrite / checkAsk, the 6 s timeout); the judge and you see what the agent would receive. Samples are pairs of
their own (j01#1, j01#2): label shows every case's first sample before any second. Identical pairs are free ties.
report counts one verdict per case (the majority across its samples, a split is a tie) and the Wilson bound on cases;
typed vs rewrite prints no promote line, version vs version promotes only with Wilson > 0.5, no more unusable
replies and no more rewrites over their word limit than the old side. A version-vs-version run needs its own labels.

OLD.js / NEW.js are copies of prompt-enhancer/hooks/instructions.js (export INSTRUCTIONS). Inputs and notes are
built with the mod's own buildModelInput / parseReply / buildNotes (prompt-enhancer/hooks/lib.js) through node.
Child runs use --safe-mode (no CLAUDE.md, hooks, plugins, MCP) and the normal login, with ANTHROPIC_API_KEY and the
Desktop session's CLAUDE_CODE_* / CLAUDECODE variables removed (CLAUDE_CODE_OAUTH_TOKEN is kept).
"""
import argparse, json, math, os, random, re, shutil, statistics, subprocess, sys, threading, time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIB = HERE.parents[1] / 'prompt-enhancer' / 'hooks' / 'lib.js'
CASES = HERE / 'cases.jsonl'
REWRITE_CASES = HERE / 'cases-rewrite.jsonl'
REWRITE_TIMEOUT_MS = 6000   # register.js REWRITE_TIMEOUT_MS: past it the hook sends the prompt as typed
REWRITE_MAX_TOKENS = 1200   # register.js REWRITE_MAX_TOKENS (thinking included); claude -p has no cap, parseRewrite flags it
RW_MODEL, RW_EFFORT = 'haiku', 'low'   # same as register.js MODEL / EFFORT
UNUSABLE = {'malformed', 'truncated', 'empty', 'answered-draft', 'bad-question'}   # parseRewrite skips: no usable reply, a FAIL
SUITE_USD_EST = 0.01        # reserved per Haiku call before it starts, settled to the real cost on success
RUNS = HERE / 'runs'
GEN_MODEL, GEN_EFFORT, JUDGE_MODEL = 'haiku', 'low', 'opus'
MAX_INPUT_CHARS, MAX_NOTES_CHARS = 3000, 1500   # same as register.js
TRUST_AT, WILSON_Z, MAX_LEN_RATIO = 0.85, 1.96, 1.3
WORKERS, CALL_TIMEOUT_S = 4, 240
ISOLATION = ['--safe-mode', '--tools', '', '--disable-slash-commands', '--strict-mcp-config',
             '--no-session-persistence', '--output-format', 'json']
HARD_FAIL = {'malformed', 'answered-draft', 'empty', 'too-long'}   # the mod drops these replies
NO_NOTES = '(no notes: the message goes to the agent unchanged)'
HOOK_FILES = ('instructions.js', 'rewrite.js', 'lib.js', 'checks.js')   # all a rewrite side needs (only rewrite.js imports lib.js)
JUDGE_USD_EST = 0.05        # reserved per Opus call (measured ~$0.03)
HIDDEN_NOTE = '\n(the typed words travel along hidden and win where they differ)'
NOT_RUN = {'error', 'budget'}

JUDGE_REWRITE_SYSTEM = """A developer typed a message (the draft) to a coding agent. A prompt enhancer may send the agent a rewrite of it instead (the developer's typed words still travel along hidden and win where they differ), may ask the developer one question first, or may send the draft as typed. You see two candidates, A and B, each exactly what the agent would receive, and the developer's NEXT message, which may show what they really wanted.
Decide which candidate would better get the agent to do what the developer meant. Criteria, most important first:
1. Intent and the developer's exact words kept: identifiers, numbers, paths and scope words preserved; a question stays a question.
2. References ("it", "that", "the same", "that function") resolved correctly from the conversation, naming the right thing.
3. Nothing invented: no file, function, command, number, library, requirement or decision that the draft and the conversation don't show.
4. The kind of request kept: no fix, test, report or caution step the developer didn't ask for.
5. A value only the developer knows is asked, not guessed.
6. When otherwise equal, the draft as typed wins: a wrong rewrite is worse than none.
Use the next message only to learn intent; don't reward guessing unrelated future requests.
Reply with one JSON object and nothing else: {"winner": "A" | "B" | "tie" | "both_bad", "reason": "<one sentence>"}. tie = equally good, or equally flawed in small ways. both_bad = both would mislead the agent."""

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
# Rewrite mode, as register.js rewriteDraft runs it (hooks dir is the last arg).
NODE_RW_PREP = """
import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'
const at = (f) => import(pathToFileURL(`${process.argv.at(-1)}/${f}`).href)
const { REWRITE_INSTRUCTIONS, REWRITE_VERSION } = await at('instructions.js')
const { buildRewriteInput, rewriteSkip, wordLimit } = await at('rewrite.js')
const { typedText } = await at('lib.js')
console.log(JSON.stringify({ system: REWRITE_INSTRUCTIONS, version: REWRITE_VERSION, rows: JSON.parse(readFileSync(0, 'utf8')).map((c) => {
  const skip = rewriteSkip({ text: c.draft, origin: { kind: 'composer' } }, c.tail)
  return skip ? { skip } : { input: buildRewriteInput(c.tail, c.draft), limit: wordLimit(typedText(c.draft).trim()) }
}) }))
"""
NODE_RW_PARSE = """
import { readFileSync } from 'node:fs'; import { pathToFileURL } from 'node:url'
const at = (f) => import(pathToFileURL(`${process.argv.at(-1)}/${f}`).href)
const { parseRewrite } = await at('rewrite.js')
const { checkRewrite, checkAsk } = await at('checks.js')   // ponytail: checkRewrite stands in while checkAsk is missing
const { typedText } = await at('lib.js')
const maxTokens = Number(process.argv.at(-2))
console.log(JSON.stringify(JSON.parse(readFileSync(0, 'utf8')).map(({ reply, draft, input, outputTokens }) => {
  const typed = typedText(draft).trim()
  const p = parseRewrite(reply, typed, { outputTokens, maxTokens })   // as register.js rewriteDraft
  if (p.skip) return { verdict: `refused:${p.skip}` }
  if (p.action === 'keep') return { verdict: 'keep' }
  const qs = p.questions ?? []
  const guard = qs.length && checkAsk ? checkAsk(typed, p.text, qs, input) : checkRewrite(typed, p.text, input)
  const out = { verdict: guard ? `refused:guard:${guard}` : qs.length ? 'ask' : 'rewrite', text: p.text }
  return qs.length ? { ...out, questions: qs } : out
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


def claude_timed(model, system, prompt, effort=None):
    """claude() plus the API time and output size: (text, usd, duration_api_ms, output_tokens)."""
    cmd = ['claude', '-p', '--model', model, '--system-prompt', system, *ISOLATION, *(['--effort', effort] if effort else [])]
    r = subprocess.run(cmd, input=prompt, capture_output=True, text=True, timeout=CALL_TIMEOUT_S, env=child_env(os.environ))
    try:
        d = json.loads(r.stdout)
    except json.JSONDecodeError:
        raise RuntimeError((r.stderr or r.stdout).strip()[:300])
    if d.get('is_error'):
        raise RuntimeError(str(d.get('result'))[:300])
    return (d.get('result') or '', d.get('total_cost_usd') or 0, d.get('duration_api_ms') or 0,
            (d.get('usage') or {}).get('output_tokens', 0))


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


class Budget:
    """A hard cap on dollars: reserve an estimate before a paid call, settle to the real cost after a success.
    A failed call keeps its reservation (it may still have been billed)."""
    def __init__(self, cap):
        self.cap, self.spent, self.lock = cap, 0.0, threading.Lock()

    def reserve(self, est):
        with self.lock:
            if self.spent + est > self.cap:
                return False
            self.spent += est
            return True

    def settle(self, est, actual):
        with self.lock:
            self.spent += actual - est


def freeze(src, dst):
    """Copy a rewrite side's hook files into the run, so it can be rerun after the working tree moves on."""
    src = LIB.parent if src == 'hooks' else Path(src)
    dst.mkdir(parents=True)
    for f in HOOK_FILES:
        shutil.copy(src / f, dst / f)
    return dst


def shown_rw(s, draft):
    """What the agent would receive from one rewrite side: the rewrite (plus the question asked first), or the draft."""
    if s.get('status') not in ('rewrite', 'ask'):
        return draft   # typed, keep, skip:*, refused:*, timeout: the hook sends the draft as typed
    qs = ''.join(f"\n- {q['q']} (options: {' / '.join(o['label'] for o in q['options'])})" for q in s.get('questions') or [])
    return s['text'] + HIDDEN_NOTE + (f'\nQuestion asked before the agent starts:{qs}' if qs else '')


def view(row, side):
    return shown_rw(row[side], row['draft']) if row.get('mode') == 'rewrite' else shown(row[side])


def gen_rewrite_side(cases, hooks_dir, samples, budget):
    """(version, [[side per sample] per case]) for one frozen hooks dir, exactly as register.js rewriteDraft runs it."""
    prep = node(NODE_RW_PREP, cases, hooks_dir)
    jobs = [(i, k) for i, p in enumerate(prep['rows']) if not p.get('skip') for k in range(samples)]

    def call(job):
        if not budget.reserve(SUITE_USD_EST):
            return {'status': 'budget'}
        try:
            text, usd, ms, out = claude_timed(RW_MODEL, prep['system'], prep['rows'][job[0]]['input'], RW_EFFORT)
        except Exception as e:
            return {'status': 'error', 'error': str(e)[:300]}
        budget.settle(SUITE_USD_EST, usd)
        return {'raw': text, 'usd': usd, 'ms': ms, 'output_tokens': out}
    with ThreadPoolExecutor(WORKERS) as pool:
        outs = dict(zip(jobs, pool.map(call, jobs)))
    answered = [(j, o) for j, o in outs.items() if 'raw' in o]
    parsed = node(NODE_RW_PARSE, [{'reply': o['raw'], 'draft': cases[j[0]]['draft'], 'input': prep['rows'][j[0]]['input'],
                                   'outputTokens': o['output_tokens']} for j, o in answered], REWRITE_MAX_TOKENS, hooks_dir)
    for (_, o), v in zip(answered, parsed):
        o.update(v)
        o['status'] = 'timeout' if o['ms'] > REWRITE_TIMEOUT_MS else v['verdict']   # past 6 s the hook sends the draft
    sides = [[{**({'status': f"skip:{p['skip']}"} if p.get('skip') else outs[i, k]), 'limit': p.get('limit')}
              for k in range(samples)] for i, p in enumerate(prep['rows'])]
    return prep['version'], sides


def cmd_gen_rewrite(a):
    cases = read_jsonl(CASES)[: a.limit or None]
    run = RUNS / time.strftime('rw-%Y%m%dT%H%M%S')
    run.mkdir(parents=True)   # before any paid call
    budget, versions, sides = Budget(a.max_cost_usd), {}, {}
    for name, src in (('old', a.old), ('new', a.new)):
        if src == 'none':
            versions[name], sides[name] = 'typed', [[{'status': 'typed'} for _ in range(a.samples)] for _ in cases]
        else:
            versions[name], sides[name] = gen_rewrite_side(cases, freeze(src, run / name), a.samples, budget)
    rows = [{'id': f"{c['id']}#{k + 1}", 'case': c['id'], 'sample': k + 1, 'mode': 'rewrite', 'draft': c['draft'],
             'tail': c['tail'], 'hindsight': c['hindsight'], 'old': sides['old'][i][k], 'new': sides['new'][i][k]}
            for k in range(a.samples) for i, c in enumerate(cases)]   # sample-major: label shows each case's sample 1 first
    write_jsonl(run / 'outputs.jsonl', rows)
    (run / 'meta.json').write_text(json.dumps({'mode': 'rewrite', 'versions': versions, 'old': a.old, 'new': a.new,
                                               'samples': a.samples, 'cases': len(cases), 'gen_model': f'{RW_MODEL}/{RW_EFFORT}',
                                               'gen_cost_usd': round(budget.spent, 4)}, indent=2))
    did = {s: dict(Counter(r[s]['status'].split(':')[0] for r in rows)) for s in ('old', 'new')}
    same = sum(view(r, 'old') == view(r, 'new') for r in rows)
    print(f"{run}\n{len(cases)} cases x {a.samples} samples, versions {versions}, sides {did}, "
          f"{same} of {len(rows)} pairs identical (free ties), est. ${budget.spent:.3f} (cap ${a.max_cost_usd:.2f})")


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


def _judge_one(row, budget=None):
    system = JUDGE_REWRITE_SYSTEM if row.get('mode') == 'rewrite' else JUDGE_SYSTEM

    def ask(a, b):
        prompt = (f"<conversation_tail>\n{_tail(row)}\n</conversation_tail>\n<draft>\n{row['draft']}\n</draft>\n"
                  f"<developer_next_message>\n{row['hindsight']}\n</developer_next_message>\n"
                  f"<candidate_a>\n{a}\n</candidate_a>\n<candidate_b>\n{b}\n</candidate_b>")
        text, cost = claude(JUDGE_MODEL, system, prompt)
        m = re.search(r'\{.*\}', text, re.S)
        v = json.loads(m.group(0)) if m else {}
        if v.get('winner') not in ('A', 'B', 'tie', 'both_bad'):
            raise RuntimeError(f'bad verdict: {text[:200]}')
        return v, cost
    old, new = view(row, 'old'), view(row, 'new')
    if old == new:   # nothing to choose: a free tie, no Opus call
        return {'id': row['id'], 'verdict': 'tie', 'identical': True, 'cost': 0}
    if budget and not budget.reserve(2 * JUDGE_USD_EST):
        return {'id': row['id'], 'verdict': 'budget', 'cost': 0}
    try:
        (v1, c1), (v2, c2) = ask(old, new), ask(new, old)
        if budget:
            budget.settle(2 * JUDGE_USD_EST, c1 + c2)
        return {'id': row['id'], 'verdict': combine(v1['winner'], v2['winner']), 'order1': v1, 'order2': v2, 'cost': c1 + c2}
    except Exception as e:
        return {'id': row['id'], 'verdict': 'error', 'error': str(e), 'cost': 0}


def _tail(row):
    return '\n'.join(f"{t['role']}: {t['text']}" for t in row['tail']) or 'none'


def cmd_judge(a):
    rows = [r for r in read_jsonl(Path(a.run) / 'outputs.jsonl') if not NOT_RUN & {r['old']['status'], r['new']['status']}]
    budget = Budget(a.max_cost_usd)
    with ThreadPoolExecutor(WORKERS) as pool:
        verdicts = list(pool.map(lambda r: _judge_one(r, budget), rows))
    write_jsonl(Path(a.run) / 'verdicts.jsonl', verdicts)
    counts = {k: sum(v['verdict'] == k for v in verdicts) for k in ('new', 'old', 'tie', 'both_bad', 'error', 'budget')}
    same = sum(bool(v.get('identical')) for v in verdicts)
    print(f"{len(verdicts)} pairs ({same} identical, free ties) judged by {JUDGE_MODEL}: {counts}  "
          f"est. ${sum(v['cost'] for v in verdicts):.3f} (cap ${a.max_cost_usd:.2f})")


def cmd_label(a):
    run = Path(a.run)
    labels = read_jsonl(run / 'labels.jsonl')
    done = {l['id'] for l in labels}
    keys = {'a': 'A', 'b': 'B', 't': 'tie', 'x': 'both_bad'}
    decisive = lambda: sum(l['label'] in ('old', 'new') for l in labels)
    for row in read_jsonl(run / 'outputs.jsonl'):   # walk every pair until a.n decisive labels exist
        if decisive() >= a.n:
            break
        if row['id'] in done or NOT_RUN & {row['old']['status'], row['new']['status']} or view(row, 'old') == view(row, 'new'):
            continue   # already labelled, a failed call, or identical outputs (nothing to choose)
        flip = random.Random(row['id']).random() < 0.5   # stable, blind order per pair
        A, B = ('new', 'old') if flip else ('old', 'new')
        print(f"\n{'=' * 70}\n{row['id']}  conversation tail:\n{_tail(row)[:1500]}\n\nDRAFT: {row['draft']}\n"
              f"NEXT MESSAGE (hindsight): {row['hindsight'][:600]}\n\n--- A ---\n{view(row, A)}\n\n--- B ---\n{view(row, B)}")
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


def per_case(verdicts):
    """One verdict per case from its samples' verdicts: the most common one, a split between the top two is a tie."""
    by = {}
    for v in verdicts:
        by.setdefault(v['id'].split('#')[0], []).append(v['verdict'])
    out = {}
    for c, vs in by.items():
        top = Counter(vs).most_common()
        out[c] = top[0][0] if len(top) == 1 or top[0][1] > top[1][1] else 'tie'
    return out


def rewrite_stats(outputs, verdicts, typed):
    """Per-case counts, the Wilson bound on cases, and (version vs version) the promote rule."""
    cases = per_case(verdicts)
    wins = {k: sum(v == k for v in cases.values()) for k in ('new', 'old', 'tie', 'both_bad')}
    n = wins['new'] + wins['old']
    lb = wilson_lower(wins['new'], n)
    unusable = {s: sum(o[s]['status'].startswith('refused:') and o[s]['status'][8:] in UNUSABLE for o in outputs) for s in ('old', 'new')}
    over = {s: sum(o[s]['status'] in ('rewrite', 'ask') and len(o[s]['text'].split()) > (o[s].get('limit') or 10 ** 9)
                   for o in outputs) for s in ('old', 'new')}
    ok = None if typed else (lb > 0.5 and unusable['new'] <= unusable['old'] and over['new'] <= over['old'])
    return {'cases': wins, 'decisive': n, 'wilson_lower': round(lb, 3), 'unusable': unusable, 'over_limit': over, 'promote': ok}


def report_rewrite(run, outputs, verdicts, trust):
    meta = json.loads((run / 'meta.json').read_text())
    typed = meta['old'] == 'none'
    s = rewrite_stats(outputs, verdicts, typed)
    samples = Counter(v['verdict'] for v in verdicts)
    did = {side: dict(Counter(o[side]['status'].split(':')[0] for o in outputs)) for side in ('old', 'new')}
    w = s['cases']
    old_name, new_name = ('typed', 'rewrite') if typed else ('old', 'new')
    print(f"rewrite pairwise {run.name}: versions {meta['versions']} · {meta['cases']} cases x {meta['samples']} samples")
    print(f'judge agreement with you: {trust}')
    print(f"what each side did: {did}")
    print(f"sample verdicts: {dict(samples)} ({sum(bool(v.get('identical')) for v in verdicts)} identical pairs, free ties)")
    print(f"per case (majority of samples): {new_name} better {w['new']} · {old_name} better {w['old']} · tie {w['tie']} · both bad {w['both_bad']}")
    print(f"Wilson lower bound ({new_name} wins / decisive cases {s['decisive']}): {s['wilson_lower']}")
    print(f"unusable replies {old_name} {s['unusable']['old']} -> {new_name} {s['unusable']['new']}; "
          f"rewrites over their word limit {s['over_limit']['old']} -> {s['over_limit']['new']}")
    cost = meta.get('gen_cost_usd', 0) + sum(v['cost'] for v in verdicts)
    print(f'cost: gen ${meta.get("gen_cost_usd", 0):.3f} + judge ${sum(v["cost"] for v in verdicts):.3f} = ${cost:.3f}')
    if typed:
        print('typed vs rewrite: informational, no promote rule (docs/sprint3/CONTRACT.md)')
    else:
        print('decision:', 'PROMOTE new rewrite version' if s['promote'] else 'KEEP old rewrite version',
              '(needs Wilson > 0.5, no more unusable replies, no more over-limit rewrites; and its own 30 labels)')


def cmd_report(a):
    run = Path(a.run)
    outputs, verdicts = read_jsonl(run / 'outputs.jsonl'), read_jsonl(run / 'verdicts.jsonl')
    verdicts = [v for v in verdicts if v['verdict'] not in NOT_RUN]
    ids = {v['id'] for v in verdicts}
    rate, n = agreement(verdicts, read_jsonl(run / 'labels.jsonl'))
    trust = 'unknown (no labels yet: run `label`)' if rate is None else f"{rate:.0%} on {n} decisive pairs -> {'TRUSTED' if rate >= TRUST_AT and n >= 30 else 'NOT TRUSTED (need >= 85% on >= 30)'}"
    if outputs and outputs[0].get('mode') == 'rewrite':
        return report_rewrite(run, [o for o in outputs if o['id'] in ids], verdicts, trust)
    ok, s = promote([o for o in outputs if o['id'] in ids], verdicts)
    print(f'judge agreement with you: {trust}')
    print(f"verdicts: new {s['wins']['new']} · old {s['wins']['old']} · tie {sum(v['verdict'] == 'tie' for v in verdicts)} · both_bad {sum(v['verdict'] == 'both_bad' for v in verdicts)}")
    print(f"Wilson lower bound (new wins / decisive {s['decisive']}): {s['wilson_lower']} (needs > 0.5)")
    print(f"hard-check failures old {s['hard_fails']['old']} -> new {s['hard_fails']['new']} (must not rise)")
    print(f"median notes chars old {s['median_chars']['old']} -> new {s['median_chars']['new']} (new <= {MAX_LEN_RATIO}x old: {s['length_ok']})")
    print('decision:', 'PROMOTE new instructions' if ok else 'KEEP old instructions')


def asked(questions):
    """An ask's question, option labels and adds sentences, one per line: what "ask_must" runs against."""
    return '\n'.join(s for q in questions for s in (q.get('q', ''), *(x for o in q.get('options', []) for x in (o.get('label', ''), o.get('adds', '')))))


def suite_pass(case, verdict, text='', strict=False, questions=()):
    """(passed, why) for one suite verdict. An unusable reply fails; other refusals and timeouts sent the
    original, so they count as keep. strict: every refusal fails (the prompt view: a guard catch is still a miss)."""
    kind, _, why = verdict.partition(':')
    if kind in ('error', 'budget'):
        return False, 'not run'
    if kind == 'refused' and (why in UNUSABLE or strict):
        return False, f'unusable model reply ({why})' if why in UNUSABLE else f'refused ({why})'
    kind = 'keep' if kind in ('refused', 'timeout') else kind
    alts = case['expect'].split('|')
    if verdict not in alts and kind not in alts:
        return False, f"expected {case['expect']}"
    if kind not in ('rewrite', 'ask'):
        return True, ''
    why = [f'missing /{p[:40]}/' for p in case.get('must', []) if not re.search(p, text, re.I)]
    why += [f'has "{m.group(0).strip()[-40:]}"' for p in case.get('must_not', []) if (m := re.search(p, text, re.I))]
    if kind == 'ask':
        why += [f'question misses /{p[:40]}/' for p in case.get('ask_must', []) if not re.search(p, asked(questions), re.I)]
    return not why, '; '.join(why)


def pct(xs, p):
    """Nearest-rank percentile, None for no data."""
    xs = sorted(xs)
    return xs[max(0, math.ceil(p * len(xs)) - 1)] if xs else None


def cmd_suite(a):
    cases, hooks = read_jsonl(a.cases)[: a.limit or None], LIB.parent
    run = RUNS / time.strftime('suite-%Y%m%dT%H%M%SZ', time.gmtime())
    run.mkdir(parents=True)   # before any paid call: a clash with a run from the same second fails here
    prep = node(NODE_RW_PREP, cases, hooks)
    jobs = [(c, p) for c, p in zip(cases, prep['rows']) if not p.get('skip') for _ in range(a.repeat)]
    lock, spent = threading.Lock(), [0.0]

    def call(job):
        with lock:   # hard cap: reserve this call's estimate, or don't make it
            if spent[0] + SUITE_USD_EST > a.max_cost_usd:
                return {'verdict': 'budget', 'usd': 0, 'ms': 0}
            spent[0] += SUITE_USD_EST
        try:
            text, usd, ms, out_tok = claude_timed(RW_MODEL, prep['system'], job[1]['input'], RW_EFFORT)
        except Exception as e:   # it may still have been billed: it keeps its reservation
            return {'verdict': 'error', 'error': str(e)[:300], 'usd': 0, 'ms': 0}
        with lock:
            spent[0] += usd - SUITE_USD_EST
        return {'reply': text, 'usd': usd, 'ms': ms, 'output_tokens': out_tok}
    with ThreadPoolExecutor(a.workers) as pool:
        outs = list(pool.map(call, jobs))
    write_jsonl(run / 'raw.jsonl', [{'id': c['id'], **o} for (c, _), o in zip(jobs, outs)])   # paid for: saved before parsing
    answered = [(j, o) for j, o in zip(jobs, outs) if 'reply' in o]
    parsed = node(NODE_RW_PARSE, [{'reply': o['reply'], 'draft': c['draft'], 'input': p['input'], 'outputTokens': o['output_tokens']}
                                  for (c, p), o in answered], REWRITE_MAX_TOKENS, hooks)
    for (_, o), v in zip(answered, parsed):
        o.update(v)
        if o['ms'] > REWRITE_TIMEOUT_MS:   # the hook would have sent the original; keep what the reply was
            o['late'], o['verdict'] = o['verdict'], 'timeout'

    results, it = [], iter(outs)
    for c, p in zip(cases, prep['rows']):
        runs = [{'verdict': f"skip:{p['skip']}", 'usd': 0, 'ms': None}] if p.get('skip') else [next(it) for _ in range(a.repeat)]
        for k, o in enumerate(runs):
            ok, why = suite_pass(c, o['verdict'], o.get('text', ''), questions=o.get('questions', ()))
            results.append({'id': c['id'], 'family': c['family'], 'attempt': k, 'expect': c['expect'], 'pass': ok, 'why': why,
                            'prompt_pass': suite_pass(c, o['verdict'], o.get('text', ''), strict=True, questions=o.get('questions', ()))[0],
                            'words': len(o['text'].split()) if o.get('text') else None, 'limit': p.get('limit'), **o})

    called = [r for r in results if 'reply' in r]
    kinds = Counter(r['verdict'].split(':')[0] for r in called)
    lines = [f"rewrite {prep['version']} · {RW_MODEL}/{RW_EFFORT} · {len(cases)} rows · repeat {a.repeat} · {a.cases}"]
    for r in results:
        tag = r['id'] + (f"#{r['attempt'] + 1}" if a.repeat > 1 and r['ms'] is not None else '')
        words = f"{r['words']}w/{r['limit']}" if r['words'] is not None else '-'
        lines.append(f"{tag:<34} {r['verdict']:<24} {'pass' if r['pass'] else 'FAIL'} {words:>8} {(str(r['ms']) + 'ms') if r['ms'] else '-':>8}  {r['why']}")
        lines += [f"{'':<34} Q: {q.get('q', '')} [{' / '.join(o.get('label', '') for o in q.get('options', []))}]" for q in r.get('questions', [])]
    rows, fams = {}, {}
    for r in results:
        rows.setdefault(r['id'], []).append(r)
    rate = lambda rs, k: sum(r[k] for r in rs) / len(rs)   # a row weighs 1 whether it ran once (skip) or N times
    for rs in rows.values():
        fams.setdefault(rs[0]['family'], []).append(rate(rs, 'pass'))
    n, pn, nr = sum(rate(rs, 'pass') for rs in rows.values()), sum(rate(rs, 'prompt_pass') for rs in rows.values()), max(len(rows), 1)
    g = lambda x: f'{round(x, 2):g}'
    lines += ['', 'families: ' + ' · '.join(f'{f} {g(sum(v))}/{len(v)}' for f, v in fams.items()),
              f'pass {g(n)}/{len(rows)} rows ({n / nr:.0%})' + (' (each row: its passes / attempts)' if a.repeat > 1 else ''),
              f'prompt pass {g(pn)}/{len(rows)} rows ({pn / nr:.0%}): guard and too-long refusals count as fails here',
              f"keep rate: {kinds['keep']}/{len(called)} model replies were keep; "
              f"{kinds['keep'] + kinds['refused'] + kinds['timeout']}/{len(called)} sent as typed (keep + refused + timeout); "
              f"asks: {kinds['ask']}/{len(called)} rewrites with a question"]
    lines += [f"refused {r['id']}: {r['verdict'][len('refused:'):]}  {(r.get('text') or r['reply']).replace(chr(10), ' ')[:160]}"
              for r in results if r['verdict'].startswith('refused')]
    ms, toks = [r['ms'] for r in called], [r['output_tokens'] for r in called]
    lines.append(f"API latency (duration_api_ms, not the hook's wall time) p50 {pct(ms, .5)} p95 {pct(ms, .95)} over {len(ms)} calls; "
                 f"{kinds['timeout']} past {REWRITE_TIMEOUT_MS}; output_tokens max {max(toks, default=None)} (cap {REWRITE_MAX_TOKENS})")
    if a.repeat > 1:
        shares = []
        for c in cases:
            rs = rows[c['id']]
            vs = [r['verdict'].split(':')[0] for r in rs if 'reply' in r]
            if vs:
                top, k = Counter(vs).most_common(1)[0]
                shares.append(k / len(vs))
                lines.append(f"row {c['id']}: pass {sum(r['pass'] for r in rs)}/{len(rs)} · {top} {k}/{len(vs)}"
                             + ('' if k == len(vs) else f'  {dict(Counter(vs))}'))
        lines.append(f"verdict agreement (mean share of each row's most common verdict): {statistics.mean(shares or [0]):.0%}")
    missed = [r for r in results if r['verdict'] in ('error', 'budget')]
    if missed:
        lines.append(f"not run: {len(missed)} ({dict(Counter(r['verdict'] for r in missed))}); first error: {next((r['error'] for r in missed if r.get('error')), '-')}")
    errors = sum(r['verdict'] == 'error' for r in results)
    lines.append(f"total ${spent[0]:.4f} (cap ${a.max_cost_usd:.2f}" + (f'; {errors} failed calls counted at the ${SUITE_USD_EST} reservation' if errors else '') + ')')
    write_jsonl(run / 'results.jsonl', results)
    lines.append(str(run))
    (run / 'report.txt').write_text('\n'.join(lines) + '\n')
    print('\n'.join(lines))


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
    # rewrite suite: the bridge with the mod's own rewrite.js / checks.js, and the pass rule
    hooks = LIB.parent
    prep = node(NODE_RW_PREP, [{'draft': 'B, keep the old API', 'tail': [{'role': 'assistant', 'text': 'A or B?'}]},
                               {'draft': 'same for reports', 'tail': []}], hooks)
    assert prep['rows'][0] == {'skip': 'reply'} and '<draft>\nsame for reports\n</draft>' in prep['rows'][1]['input'] and prep['system']
    rw = node(NODE_RW_PARSE, [{'reply': r, 'draft': 'x', 'input': '', 'outputTokens': t} for r, t in
                              (('ACTION: keep', 0), ('Sure, here is code', 0), ('ACTION: keep', 1200),
                               ('ACTION: rewrite\n<prompt>Fix x.</prompt>', 1195))], REWRITE_MAX_TOKENS, hooks)
    assert rw[:3] == [{'verdict': 'keep'}, {'verdict': 'refused:malformed'}, {'verdict': 'keep'}], rw
    assert rw[3] == {'verdict': 'refused:truncated'}, rw   # the hook's 1200-token cap reaches parseRewrite
    case = {'expect': 'rewrite', 'must': ['toCsv'], 'must_not': [r'\btests?\b']}
    assert suite_pass(case, 'rewrite', 'Use toCsv for reports.') == (True, '')
    assert not suite_pass(case, 'rewrite', 'Use toCsv and add tests.')[0] and not suite_pass(case, 'rewrite', 'Export reports.')[0]
    assert not suite_pass(case, 'refused:guard:numbers')[0] and suite_pass({**case, 'expect': 'keep'}, 'refused:guard:numbers')[0]
    assert suite_pass({'expect': 'rewrite|keep'}, 'timeout')[0] and suite_pass({'expect': 'skip'}, 'skip:paste')[0]
    assert not suite_pass({'expect': 'skip'}, 'keep')[0] and not suite_pass({'expect': 'keep'}, 'budget')[0]
    for why in UNUSABLE:   # an unusable reply fails even where keep is allowed
        assert not suite_pass({'expect': 'rewrite|keep'}, f'refused:{why}')[0]
    assert suite_pass({'expect': 'keep'}, 'refused:too-long')[0] and not suite_pass({'expect': 'keep'}, 'refused:too-long', strict=True)[0]
    assert not suite_pass({'expect': 'keep'}, 'refused:guard:number', strict=True)[0]                       # prompt view
    assert suite_pass(case, 'rewrite', 'Use toCsv for reports.', strict=True)[0] and suite_pass({'expect': 'keep'}, 'timeout', strict=True)[0]
    assert suite_pass({'expect': 'skip:paste'}, 'skip:paste')[0] and not suite_pass({'expect': 'skip:paste'}, 'skip:mention')[0]
    assert pct([5, 1, 3, 2, 4], .5) == 3 and pct(list(range(1, 21)), .95) == 19 and pct([], .5) is None
    # Phase 6: a rewrite with one question is `ask`; ask_must runs on the question + labels + adds, must/must_not on the rewrite
    sep = [{'q': 'Which separator does the import tool expect?', 'options': [{'label': 'Semicolon', 'adds': 'Use ; as the separator.'},
                                                                              {'label': 'Comma', 'adds': 'Keep the comma.'}]}]
    ask_case = {'expect': 'ask', 'must': [r'\breport_csv\b'], 'must_not': [r'\bsemi-?colons?\b'], 'ask_must': [r'\bseparator\b']}
    assert suite_pass(ask_case, 'ask', 'Make report_csv work with the import tool.', questions=sep) == (True, '')
    assert not suite_pass(ask_case, 'ask', 'Make report_csv use semicolons.', questions=sep)[0]              # guessed the value
    assert not suite_pass(ask_case, 'ask', 'Fix report_csv.', questions=[{'q': 'Which file?', 'options': [{'label': 'cli.py', 'adds': ''}]}])[0]
    assert not suite_pass(ask_case, 'rewrite', 'Make report_csv work with the import tool.')[0] and not suite_pass(ask_case, 'keep')[0]
    assert not suite_pass({'expect': 'keep'}, 'ask', 'x', questions=sep)[0] and not suite_pass({'expect': 'rewrite|keep'}, 'ask', 'x', questions=sep)[0]
    assert not suite_pass(ask_case, 'refused:bad-question')[0] and not suite_pass(ask_case, 'refused:guard:numbers')[0]
    assert asked(sep) == 'Which separator does the import tool expect?\nSemicolon\nUse ; as the separator.\nComma\nKeep the comma.'
    cs = {c['id']: c for c in read_jsonl(REWRITE_CASES)}
    for c in cs.values():   # every case regex compiles, every expect is a verdict kind or skip:<reason>, an ask row says what to ask
        [re.compile(p, re.I) for p in c['must'] + c['must_not'] + c.get('ask_must', [])]
        assert all(e in ('rewrite', 'keep', 'skip', 'ask') or e.startswith('skip:') for e in c['expect'].split('|')), c['id']
        assert 'ask' not in c['expect'].split('|') or c.get('ask_must'), c['id']
    for i, (q, labels, guess) in {   # each hidden-value row: the draft passes with an on-topic question, a guessed value fails
            'spec-csv-separator': ("Which separator does finance's import tool expect?", ['Semicolon', 'Comma', 'Tab'], 'Make report_csv write semicolon-separated lines.'),
            'spec-near-75': ('At what share of the limit should near_budget warn?', ['75%', '80%', '90%'], 'Make budget warnings fire at 80% of the limit.'),
            'spec-sort-amount': ('How should the categories be sorted?', ['By amount, largest first', 'By name'], 'Sort the CLI categories by amount, largest first.'),
            'spec-hide-small': ('Below what amount is a category hidden?', ['5.00', '10.00'], 'Hide categories under 10.00 in the report.'),
            'spec-eur-suffix': ('How should the currency be shown?', ['12.40 EUR', '€12.40'], 'Show amounts in the CLI output with a € sign.'),
            'spec2-decimal-comma': ('Which number style does finance expect?', ['1051,50 (decimal comma)', '1,051.50'], 'Fix print_report to use a decimal comma.'),
            'spec2-week-start': ('Which day should a week start on?', ['Sunday', 'Monday'], 'Fix week_key so weeks start on Sunday.'),
            'spec2-month-timezone': ('Which time zone is our local time?', ['America/New_York', 'Europe/Berlin'], 'Convert bank timestamps to Eastern time in month_key.'),
            'spec2-report-language': ('Which language should the labels use?', ['Turkish', 'German'], 'Translate the report labels to Turkish.'),
            'spec2-blank-name-placeholder': ('What should report_csv write for a blank name?', ['n/a', 'unknown', '-'], "Make report_csv write 'unknown' for blank names."),
    }.items():
        c, qs = cs[i], [{'q': q, 'options': [{'label': l, 'adds': ''} for l in labels]}]
        assert suite_pass(c, 'ask', c['draft'], questions=qs) == (True, ''), i
        assert not suite_pass(c, 'ask', guess, questions=qs)[0] and not suite_pass(c, 'rewrite', c['draft'])[0], i
    week = [{'q': 'Which day should a week start on?', 'options': [{'label': 'Sunday', 'adds': ''}]}]
    assert suite_pass(cs['spec2-week-start'], 'ask', 'Fix week_key so Saturday and Sunday land in the right week.', questions=week)[0]   # naming the weekend is no guess
    assert not suite_pass(cs['noask-add-readme'], 'ask', 'Add a README.', questions=sep)[0] and suite_pass(cs['noask-add-readme'], 'rewrite', 'Add a README.')[0]
    # the bridge with the mod's own Q-line parser and checkAsk: an ask reply and a malformed Q line
    c = cs['spec-csv-separator']
    rw = node(NODE_RW_PARSE, [{'reply': f"ACTION: rewrite\n{q}\n<prompt>Make the CSV export work with finance's import tool.</prompt>",
                               'draft': c['draft'], 'input': '', 'outputTokens': 0} for q in
                              ("Q: Which separator does finance's tool expect? || Semicolon => Use a semicolon as the separator. || Comma => Keep the comma.",
                               'Q: Which separator? || Semicolon => Use a semicolon.')], REWRITE_MAX_TOKENS, hooks)
    assert rw[0]['verdict'] == 'ask' and [o['label'] for o in rw[0]['questions'][0]['options']] == ['Semicolon', 'Comma'], rw
    assert suite_pass(c, rw[0]['verdict'], rw[0]['text'], questions=rw[0]['questions']) == (True, '')
    assert rw[1] == {'verdict': 'refused:bad-question'} and not suite_pass(c, rw[1]['verdict'])[0], rw
    rwp = lambda i, t: suite_pass(cs[i], 'rewrite', t)[0]
    assert not rwp('ref-quote-report-csv', 'Without changing the CSV header, fix the quoting in report_csv and category_csv in export.py.')
    assert not rwp('ref-quote-report-csv', 'Fix category_csv, leave report_csv unchanged.')                    # ", " starts a clause
    assert rwp('ref-quote-report-csv', 'Fix the quoting in report_csv in export.py, not category_csv.')
    assert rwp('ref-quote-report-csv', 'Fix the quoting in report_csv in export.py; leave category_csv unchanged.')
    assert not rwp('ref-thousands-print-report', 'Format 1,500.00 in alerts too.')
    assert rwp('hand-same-for-reports', 'Add the same filtered CSV export to the reports page, as UsersPage.tsx does.')
    assert rwp('pi-typo-path', 'The auto chip in the prompt enhancer widget renders in the wrong colour when auto-enhance is armed. '
                               'Fix it in packages/prompt-enhncer/widget.ts and updaet the tets.')
    check_rewrite_pairwise()
    print('check ok')


def check_rewrite_pairwise():
    """$0 checks for gen --mode rewrite / judge / report: the real bridges with a stand-in model."""
    global claude_timed, claude
    b = Budget(0.12)
    assert b.reserve(0.1) and not b.reserve(0.05)
    b.settle(0.1, 0.01)
    assert abs(b.spent - 0.01) < 1e-9 and b.reserve(0.1)
    draft = 'fix the quoting in that csv function'
    assert shown_rw({'status': 'typed'}, draft) == draft and shown_rw({'status': 'refused:guard:lost'}, draft) == draft
    assert shown_rw({'status': 'rewrite', 'text': 'Fix exportTasksCsv.'}, draft) == 'Fix exportTasksCsv.' + HIDDEN_NOTE
    ask = shown_rw({'status': 'ask', 'text': 'Make the export work.', 'questions': [
        {'q': 'Which separator?', 'options': [{'label': 'Semicolon', 'adds': 'Use ;.'}, {'label': 'Comma', 'adds': 'Use ,.'}]}]}, draft)
    assert ask.endswith('Question asked before the agent starts:\n- Which separator? (options: Semicolon / Comma)'), ask
    row = {'mode': 'rewrite', 'draft': draft, 'old': {'status': 'typed'}, 'new': {'status': 'keep'}}
    assert view(row, 'old') == view(row, 'new') == draft
    assert per_case([{'id': 'j1#1', 'verdict': 'new'}, {'id': 'j1#2', 'verdict': 'new'}, {'id': 'j1#3', 'verdict': 'old'},
                     {'id': 'j2#1', 'verdict': 'new'}, {'id': 'j2#2', 'verdict': 'old'}, {'id': 'j3#1', 'verdict': 'tie'}]) == \
        {'j1': 'new', 'j2': 'tie', 'j3': 'tie'}
    outs = [{'id': f'c{i}#1', 'old': {'status': 'rewrite', 'text': 'a b', 'limit': 60}, 'new': {'status': 'rewrite', 'text': 'a b c', 'limit': 60}}
            for i in range(25)]
    s = rewrite_stats(outs, [{'id': f'c{i}#1', 'verdict': 'new' if i < 20 else 'old'} for i in range(25)], typed=False)
    assert s['promote'] and s['cases']['new'] == 20 and s['decisive'] == 25
    outs[0]['new'] = {'status': 'refused:malformed'}
    assert not rewrite_stats(outs, [{'id': f'c{i}#1', 'verdict': 'new'} for i in range(25)], typed=False)['promote']   # unusable rose
    outs[0]['new'] = {'status': 'rewrite', 'text': 'w ' * 61, 'limit': 60}
    assert not rewrite_stats(outs, [{'id': f'c{i}#1', 'verdict': 'new'} for i in range(25)], typed=False)['promote']   # over its limit
    assert rewrite_stats(outs, [{'id': 'c0#1', 'verdict': 'new'}], typed=True)['promote'] is None                      # typed: no rule
    tmp = RUNS.parent / f'.check-{os.getpid()}'
    real_timed, real_claude = claude_timed, claude
    try:
        hooks = freeze('hooks', tmp / 'new')
        assert sorted(p.name for p in hooks.iterdir()) == sorted(HOOK_FILES)
        cases = [{'id': 'j1', 'draft': 'ok fix the quoting in that csv function you mentioned', 'hindsight': '',
                  'tail': [{'role': 'user', 'text': 'the tasks csv splits titles with commas'},
                           {'role': 'assistant', 'text': 'exportTasksCsv in src/tasks.js joins fields without quoting.'}]},
                 {'id': 'j2', 'draft': 'B, keep the old API', 'hindsight': '', 'tail': [{'role': 'assistant', 'text': 'A or B?'}]}]
        replies = iter(['ACTION: rewrite\n<prompt>\nFix the quoting in exportTasksCsv in src/tasks.js.\n</prompt>', 'ACTION: keep'])
        claude_timed = lambda *a, **k: (next(replies), 0.0003, 900, 40)
        version, sides = gen_rewrite_side(cases, hooks, 2, Budget(1))
        assert version.startswith('r') and [s['status'] for s in sides[0]] == ['rewrite', 'keep'], sides
        assert sides[1] == [{'status': 'skip:reply', 'limit': None}] * 2 and sides[0][0]['limit'] == 60
        claude_timed = lambda *a, **k: ('ACTION: keep', 0.0003, 7000, 9)   # past the hook's 6 s
        assert gen_rewrite_side(cases[:1], hooks, 1, Budget(1))[1][0][0]['status'] == 'timeout'
        assert gen_rewrite_side(cases[:1], hooks, 1, Budget(0))[1][0][0]['status'] == 'budget'
        claude = lambda *a, **k: ('{"winner": "B", "reason": "r"}', 0.03)   # order 1: B = new; order 2: B = old -> tie
        pair = {'id': 'j1#1', 'mode': 'rewrite', 'draft': cases[0]['draft'], 'tail': cases[0]['tail'], 'hindsight': '',
                'old': {'status': 'typed'}, 'new': sides[0][0]}
        assert _judge_one(pair)['verdict'] == 'tie'
        assert _judge_one({**pair, 'new': {'status': 'keep'}}) == {'id': 'j1#1', 'verdict': 'tie', 'identical': True, 'cost': 0}
        assert _judge_one(pair, Budget(0.05))['verdict'] == 'budget'
    finally:
        claude_timed, claude = real_timed, real_claude
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    g = sub.add_parser('gen'); g.add_argument('--old', required=True); g.add_argument('--new', required=True); g.add_argument('--limit', type=int)
    g.add_argument('--mode', choices=('enhance', 'rewrite'), default='enhance')
    g.add_argument('--samples', type=int, default=1, help='rewrite mode: Haiku samples per case, each its own pair')
    g.add_argument('--max-cost-usd', type=float, default=1.0, help='rewrite mode: cap for the Haiku calls')
    j = sub.add_parser('judge'); j.add_argument('--run', required=True)
    j.add_argument('--max-cost-usd', type=float, default=5.0, help=f'cap for the Opus calls (${JUDGE_USD_EST} reserved per call)')
    l = sub.add_parser('label'); l.add_argument('--run', required=True); l.add_argument('--n', type=int, default=30)
    sub.add_parser('report').add_argument('--run', required=True)
    sub.add_parser('check')
    s = sub.add_parser('suite'); s.add_argument('--cases', default=REWRITE_CASES); s.add_argument('--limit', type=int)
    s.add_argument('--repeat', type=int, default=1); s.add_argument('--workers', type=int, default=WORKERS)
    s.add_argument('--max-cost-usd', type=float, default=0.50)
    a = ap.parse_args()
    gen = lambda a: cmd_gen_rewrite(a) if a.mode == 'rewrite' else cmd_gen(a)
    {'gen': gen, 'judge': cmd_judge, 'label': cmd_label, 'report': cmd_report, 'check': cmd_check, 'suite': cmd_suite}[a.cmd](a)
