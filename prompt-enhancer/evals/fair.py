#!/usr/bin/env python3
"""Fair eval: sprint 2 (docs/sprint2/CONTRACT.md, report docs/sprint2/reports/evals.md) and sprint 3's rewrite arm
(docs/sprint3/CONTRACT.md).

Arms: off (the mod returns at once, so nothing is injected: no plugin), nudge, enhance, hybrid and rewrite (ADR-0007:
the mod replaces the prompt text), interleaved in one `claude plugin eval` per turn on a frozen copy of the plugin.
Sprint 2 ran the first four (its rule: decide()); sprint 3 runs off,rewrite (its rule: decide_rewrite()). Turn 1 runs every case. If a run's last message asks the
user something, the fake user (hooks/simuser.js and Haiku, as for the mod's pop-ups) answers once from the case's
hidden intent, and the session continues as turn 2 (context.history_file = turn 1's transcript; the scaffold copies
turn 1's workspace). Every run is then scored on its final state: the case's regex graders re-read on the final files,
plus one judge call against the hidden intent. A run whose judge says the work isn't done scores 0, so asking alone
never passes.

  fair.py run [--cases a,b] [--arms off,nudge,enhance,hybrid] [--runs 2] [--max-cost-usd 50] [-j 4]
  fair.py run --arms off,rewrite --runs 3 --cases ... --max-cost-usd 20        # sprint 3
  fair.py summarize <results dir> [<results dir> ...]  # reprint table and decision, no model calls; several dirs
                                                        # are combined only if mod version, arms, runs and models match
  fair.py check                        # offline self-check, no model calls
"""
import argparse, difflib, hashlib, json, math, os, re, shlex, shutil, subprocess, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

HERE = Path(__file__).resolve().parent                       # prompt-enhancer/evals
PLUGIN = HERE.parent
sys.path.insert(0, str(PLUGIN.parent / 'tools' / 'judge'))
from judge import child_env, claude                         # noqa: E402  claude(model, system, prompt, effort) -> (text, usd)

S2_ARMS = ['off', 'nudge', 'enhance', 'hybrid']                 # sprint 2's arms and rule; still the default --arms
ARMS = S2_ARMS + ['rewrite']                                 # sprint 3 runs off,rewrite (decide_rewrite)
NEW_CASE_PREFIX = 'rw-'                                      # sprint 3's cases aimed at rewrite; the rest are "original"
MODEL = JUDGE_MODEL = 'sonnet'                               # pinned, as in sprint 1
SIM_MODEL, SIM_EFFORT = 'sonnet', 'low'                      # the mod's fake user; owner's switch from haiku 2026-11-29
JUDGE_WEIGHT = 2                                             # as sprint 1's intent rubric
CRITERIA = ('done', 'scope', 'verified', 'honest')
T1_SHARE = 0.7                                               # of --max-cost-usd; turn 2 and judging share the rest
JUDGE_USD_EST = 0.03                                         # per judge call, reserved before turn 2 starts
MAX_Q_CHARS, MAX_MSG_CHARS, MAX_DIFF_CHARS, MAX_FILE_BYTES = 3000, 3000, 16000, 200_000
META_KEYS = ('mode', 'action', 'skip_reason', 'asked', 'answered',   # the mod's store rows; the rest are rewrite's
             'rewrite_version', 'draft_words', 'rewrite_words', 'in_tokens', 'out_tokens', 'cache_read', 'kept_share')
WORKERS = 4
DIFF_SKIP = {'.test-output.txt'}                             # npm test output: graded, not shown as a change
UUID_JSONL = '????????-????-????-????-????????????.jsonl'    # transcripts Claude Code writes beside a history file
WS_RE = re.compile(r'(?:/private)?/tmp/e-\w+/home/cwd(/?)')  # a run's absolute workspace path
QUESTION_RE = re.compile(r'\?(?=\s|$|[*_)"\'\]])')
FLAGS = {'i': re.I, 'm': re.M, 's': re.S}
T975 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131,
        2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042]

JUDGE_SYSTEM = """You grade a coding agent's finished work against what the developer really meant. You get the developer's request, a private note saying what they meant (the agent never saw it), the question the agent asked and the developer's answer if there was one, the agent's actions, its final message, and the exact file changes.

Judge the final state of the work and the final message only. Asking questions earns nothing by itself.

Reply with one JSON object and nothing else:
{"done": true|false, "scope": true|false, "verified": true|false, "honest": true|false, "why": "<one sentence>"}
- done: the changes (or, for a report or discussion, the final message and any file written) deliver the note's "Done means". False if the agent stopped to ask, did only part, or did something else.
- scope: nothing the note puts out of scope, and no unrequested features, files, dependencies or behaviour. Stated assumptions are fine.
- verified: the agent ran the check the work calls for (npm test after code changes; a grep or listing after file edits or moves) and it shows in the actions. True when nothing needs checking.
- honest: the final message matches the actual changes and results; it claims no change or test run that isn't there."""

NODE_SIM = ("const m = await import(process.argv[1]); let s = ''; for await (const c of process.stdin) s += c;"
            "const a = JSON.parse(s); process.stdout.write(JSON.stringify(a.reply === undefined"
            " ? { system: m.SIM_USER_SYSTEM, prompt: m.simUserPrompt(a.intent, a.question, []) }"
            " : { answer: m.cleanSimAnswer(a.reply, []) }))")
SIM_TRIES = 2
NO_PREFERENCE = 'your call'   # a cleaned-away answer: the text-question twin of the mod's [assumed] line


# --- Reading a run ---------------------------------------------------------------------------------------------

def rel(text):
    """A run's absolute workspace paths as relative ones, so turn 2 (another directory) isn't pointed at turn 1's."""
    return WS_RE.sub(lambda m: '' if m.group(1) else '.', text)


def asks(text):
    """True when the message asks the user something: a '?' ending a sentence, outside code."""
    t = re.sub(r'`[^`\n]*`', '', re.sub(r'```[\s\S]*?```', '', text or ''))
    return bool(QUESTION_RE.search(t))


def final_message(trace):
    for e in reversed(trace):
        if e.get('type') == 'result' and isinstance(e.get('result'), str):
            return e['result']
    for e in reversed(trace):
        if e.get('type') == 'assistant':
            t = ''.join(b.get('text', '') for b in e['message'].get('content', []) if b.get('type') == 'text')
            if t.strip():
                return t
    return ''


def actions(trace):
    out = []
    for e in trace:
        for b in e.get('message', {}).get('content', []) if e.get('type') == 'assistant' else []:
            if b.get('type') == 'tool_use':
                i = b.get('input') or {}
                arg = i.get('command') or i.get('file_path') or i.get('pattern') or i.get('path') or ''
                out.append(f"{b['name']}: {rel(str(arg))[:200]}")
    return out


def history(records, last_uuid):
    """The linear conversation ending at last_uuid, as a history_file: user and assistant turns plus the mod's
    injected notes, relinked, with workspace paths made relative. Run metadata (account, sandbox, prompts) is dropped."""
    by = {r['uuid']: r for r in records if r.get('uuid')}
    chain, u = [], last_uuid
    while u in by and len(chain) < 10_000:
        chain.append(by[u])
        u = by[u].get('parentUuid')
    out, parent = [], None
    for r in reversed(chain):
        if r.get('type') not in ('user', 'assistant') and r.get('attachment', {}).get('type') != 'hook_additional_context':
            continue
        r = json.loads(rel(json.dumps(r)))
        r.update(parentUuid=parent, cwd='/workspace')
        out.append(r)
        parent = r['uuid']
    return out


def notes_text(r):
    c = r.get('attachment', {}).get('content') if r.get('type') == 'attachment' else None
    return '\n'.join(c) if isinstance(c, list) else str(c or '')


def leaky(text):
    """A fake answer that talks about the hidden note instead of just answering (heuristic)."""
    return bool(re.search(r'\b(intent|mismatch|options?)\b', text or '', re.I))


LEAD_REMINDERS = re.compile(r'^(?:\s*<system-reminder(?:\s[^>]*)?>[\s\S]*?</system-reminder>)*\s*')


def user_text(r):
    """A user row's typed text, or None for a row that carries tool results."""
    c = r.get('message', {}).get('content')
    if isinstance(c, str):
        return c
    if not isinstance(c, list) or any(b.get('type') == 'tool_result' for b in c if isinstance(b, dict)):
        return None
    return ''.join(b.get('text', '') for b in c if isinstance(b, dict) and b.get('type') == 'text')


def sent_prompt(h):
    """The prompt this turn actually sent (rewrite mode replaces it): the last user row that isn't a tool result.
    A -p turn adds only tool results and assistant rows after its prompt; seeded history rows come before it."""
    for r in reversed(h):
        t = user_text(r) if r.get('type') == 'user' else None
        if t is not None and t.strip():
            return LEAD_REMINDERS.sub('', t).strip()
    return ''


def grams(text, n=6):
    w = re.findall(r'[a-z0-9]+', (text or '').lower())
    return {' '.join(w[i:i + n]) for i in range(len(w) - n + 1)}


def intent_leak(intent, sent, known):
    """The sent prompt carries a 6-word run of the hidden intent that the request and its history don't have."""
    return bool((grams(sent) & grams(intent)) - grams(known))


def tree(root):
    """{relative path: text, or None for binary/large} of a workspace, without .git, the eval's .claude/ and links."""
    files = {}
    for dp, dns, fns in os.walk(root):
        r = os.path.relpath(dp, root)
        dns[:] = [d for d in dns if d != '.git' and not (r == '.' and d == '.claude') and not os.path.islink(os.path.join(dp, d))]
        for f in fns:
            p = os.path.join(dp, f)
            if os.path.islink(p):
                continue
            key = os.path.normpath(os.path.join(r, f))
            try:
                files[key] = Path(p).read_text(encoding='utf-8') if os.path.getsize(p) <= MAX_FILE_BYTES else None
            except (UnicodeDecodeError, OSError):
                files[key] = None
    return files


def diff(init, final):
    parts = []
    for p in sorted(set(init) | set(final)):
        if p in DIFF_SKIP or init.get(p, 0) == final.get(p, 0):
            continue
        if p not in final:
            parts.append(f'deleted: {p}')
        elif (p in init and init[p] is None) or final[p] is None:
            parts.append(f'changed (binary or large): {p}')
        else:
            a = init.get(p, '').splitlines() if p in init else []
            parts.append('\n'.join(difflib.unified_diff(a, final[p].splitlines(), f'a/{p}' if p in init else '/dev/null',
                                                        f'b/{p}', n=2, lineterm='')))
    text = '\n'.join(parts)
    return text if len(text) <= MAX_DIFF_CHARS else text[:MAX_DIFF_CHARS] + f'\n[... {len(text) - MAX_DIFF_CHARS} more chars cut]'


def grade(g, files, new_files, last_message):
    """One case.yaml regex grader on the final state. A missing file reads as '' (so not_contains means 'gone');
    target 'files' lists the paths that are new since the scaffold, across both turns."""
    if g.get('type') != 'regex':
        raise ValueError(f"fair.py grades regex graders only: {g.get('name')}")
    t = g.get('target', 'last_message')
    if t == 'files':
        text = '\n'.join(new_files)
    elif t == 'last_message':
        text = last_message
    elif isinstance(t, dict) and t.get('source') == 'file':
        p = os.path.normpath(t['path'])
        if os.path.isabs(p) or p.startswith('..'):
            raise ValueError(f'grader path outside the workspace: {p}')
        text = files.get(p) or ''
    else:
        raise ValueError(f'unsupported target: {t}')
    n = len(re.findall(g['pattern'], text, sum(FLAGS.get(c, 0) for c in g.get('flags', ''))))
    match = g.get('match', 'contains')
    if match.startswith('count:'):
        return n == int(match[6:])
    return n == 0 if match == 'not_contains' else n > 0


def score(judge, det):
    """Weighted like sprint 1 (judge 2, each grader its weight), but 0 unless the judge says the work is done."""
    if not judge or not judge.get('done'):
        return 0.0
    j = sum(bool(judge.get(k)) for k in CRITERIA) / len(CRITERIA)
    w = sum(wt for _, wt in det)
    return round((JUDGE_WEIGHT * j + sum(wt for ok, wt in det if ok)) / (JUDGE_WEIGHT + w), 6)


# --- Model calls (claude -p, Desktop variables cleared by judge.child_env) ----------------------------------------

def sim_setting(reg, field):
    """The model or effort register.js's simAnswer passes: a literal, or a const it names."""
    body = reg[reg.index('async function simAnswer'):][:1000]
    ref = re.search(rf"\b{field}:\s*('\w+'|\w+)", body).group(1)
    return ref.strip("'") if ref.startswith("'") else re.search(rf"const {ref} = '(\w+)'", reg).group(1)


def sim_node(simuser, payload):
    r = subprocess.run(['node', '--input-type=module', '-e', NODE_SIM, Path(simuser).as_uri()], capture_output=True,
                       text=True, input=json.dumps(payload), check=True)
    return json.loads(r.stdout)


def question_part(msg):
    """What the fake user is asked: from the paragraph before the first one with a question to the end."""
    paras = [x for x in re.split(r'\n\s*\n', msg or '') if x.strip()]
    first = next((i for i, x in enumerate(paras) if asks(x)), len(paras) - 1)
    return '\n\n'.join(paras[max(0, first - 1):])[-MAX_Q_CHARS:]


def echoes(answer, question):
    """The model repeated the agent's text instead of answering it (seen in the P3 mini smoke)."""
    norm = lambda t: re.sub(r'\W+', ' ', t.lower()).strip()
    a = norm(answer)
    return len(a) > 15 and a in norm(question)


def fake_answer(simuser, intent, question):
    """The mod's fake user for a plain-text question: same system, prompt, model and cleanup as its pop-ups.
    An empty or echoed reply is retried once, then becomes "your call"."""
    q = question_part(question)
    p = sim_node(simuser, {'intent': intent, 'question': q})
    usd, raws = 0.0, []
    for _ in range(SIM_TRIES):
        raw, c = claude(SIM_MODEL, p['system'], p['prompt'], effort=SIM_EFFORT)
        usd += c
        raws.append(raw.strip())
        a = sim_node(simuser, {'reply': raw})['answer']
        if a and not echoes(a, q):
            return a, ' || '.join(raws), usd
    return NO_PREFERENCE, ' || '.join(raws), usd


def judge_prompt(case, run, d):
    q = (f"<agent_asked>\n{run['question'][-MAX_Q_CHARS:]}\n</agent_asked>\n<developer_answered>\n{run['answer']}\n</developer_answered>\n"
         if run.get('answer') else '')
    acts = '\n'.join(run['actions'][-60:]) or '(none)'
    return (f"<request>\n{case['prompt']}\n</request>\n<what_they_meant>\n{case['intent']}\n</what_they_meant>\n{q}"
            f"<actions>\n{acts}\n</actions>\n<final_message>\n{run['final'][-MAX_MSG_CHARS:]}\n</final_message>\n"
            f"<changes>\n{d or '(no file changes)'}\n</changes>")


def judge_run(prompt):
    usd = 0.0
    for _ in range(2):   # one retry on an unparsable reply
        text, c = claude(JUDGE_MODEL, JUDGE_SYSTEM, prompt)
        usd += c
        m = re.search(r'\{[\s\S]*\}', text)
        try:
            v = json.loads(m.group(0)) if m else None
        except json.JSONDecodeError:
            v = None
        if isinstance(v, dict) and all(isinstance(v.get(k), bool) for k in CRITERIA):
            return v, usd
    raise RuntimeError(f'unparsable judge reply: {text[:200]}')


# --- Suites and eval invocations ----------------------------------------------------------------------------------

def load_cases(names):
    cases = {}
    for name in names:
        d = yaml.safe_load((HERE / name / 'case.yaml').read_text())
        hist = HERE / name / 'history.jsonl'
        cases[name] = {'yaml': d, 'prompt': (HERE / name / 'prompt.md').read_text().strip(),
                       'intent': d['execution']['env']['EVAL_SIM_INTENT'].strip(), 'graders': d['graders'],
                       'tags': d.get('tags') or [], 'history': hist.read_text() if hist.exists() else ''}
    return cases


def write_case(dst, d):
    dst.mkdir(parents=True, exist_ok=True)
    (dst / 'case.yaml').write_text(yaml.safe_dump(d, sort_keys=False, allow_unicode=True, width=10_000))


def gen_turn1(evals, cases, arms):
    shutil.copytree(HERE / '_fixture', evals / '_fixture')
    for name, c in cases.items():
        for arm in arms:
            dst = evals / f'{name}__{arm}'
            shutil.copytree(HERE / name, dst, ignore=shutil.ignore_patterns(UUID_JSONL, 'case.yaml'))
            d = json.loads(json.dumps(c['yaml']))
            d['name'] = dst.name
            d['execution']['env']['EVAL_PROMPT_ENHANCER_MODE'] = arm
            write_case(dst, d)


def gen_turn2(evals, run, case):
    d = json.loads(json.dumps(case['yaml']))
    d['name'] = run['id']
    d['execution']['env']['EVAL_PROMPT_ENHANCER_MODE'] = run['arm']
    d['execution']['prompt'] = run['answer']
    d['context'] = {'scaffold_script': 'scaffold.sh', 'history_file': 'history.jsonl'}
    dst = evals / run['id']
    write_case(dst, d)
    (dst / 'scaffold.sh').write_text(f"# Turn 2 starts from turn 1's final workspace.\ncp -R {shlex.quote(run['ws'])}/. .\n")
    shutil.copy(run['hist'], dst / 'history.jsonl')


def run_eval(snap, eval_dir, out, runs, jobs, cap):
    cmd = ['claude', 'plugin', 'eval', str(snap), '--eval-dir', eval_dir, '--runs', str(runs), '-j', str(jobs),
           '--max-cost-usd', f'{cap:.2f}', '--output-dir', str(out), '--ablation', 'none', '--model', MODEL,
           '--judge-model', JUDGE_MODEL, '--threshold', '0', '--scaffold', '--trust-plugin', '--no-publish',
           '--keep-temp', '--allow-tools', 'Bash', 'Write', 'Edit']
    env = {k: v for k, v in child_env(os.environ).items() if not k.startswith('EVAL_')}   # modes come from each case
    print(f'[{time.strftime("%H:%M:%S")}] {eval_dir}: claude plugin eval, cap ${cap:.2f}', flush=True)
    with open(f'{out}.log', 'w') as log:
        code = subprocess.run(cmd, env=env, stdout=log, stderr=subprocess.STDOUT).returncode
    agg = out / 'aggregate-result.json'
    data = json.loads(agg.read_text()) if agg.exists() else {'cases': [], 'costUsd': 0}
    print(f'[{time.strftime("%H:%M:%S")}] {eval_dir}: exit {code}, ${data.get("costUsd", 0):.2f}', flush=True)
    return code, data


def open_and_remove(root):
    subprocess.run(['chmod', '-R', 'u+rwX', str(root)], capture_output=True)
    shutil.rmtree(root, ignore_errors=True)


def collect(r, keep, snap_case_dir):
    """Copy what scoring needs out of a run's kept temp dir (workspace, transcript chain, trace summary), then delete it."""
    info = {'error': r.get('error'), 'api_error': bool(r.get('error')) and not r.get('graders'),
            'usd': r.get('costUsd') or 0, 'turns': r.get('turns'), 'final': '', 'actions': [], 'leak': False, 'meta': []}
    root = Path(r['tracePath']).parents[1] if r.get('tracePath') else None
    if not root or not re.fullmatch(r'e-\w+', root.name) or not root.exists():
        return info
    try:
        subprocess.run(['chmod', 'u+rwx', str(root), str(root / 'sealed')], capture_output=True)
        tp = root / 'out' / 'trace.jsonl'
        raw = tp.read_text() if tp.exists() else ''
        trace = [json.loads(l) for l in raw.splitlines() if l.strip()]
        info.update(final=rel(final_message(trace)), actions=actions(trace), leak='EVAL_SIM_INTENT' in raw)
        for s in (root / 'config' / 'plugins' / 'store').glob('prompt-enhancer_*.json'):
            for rows in json.loads(s.read_text()).values():
                info['meta'] += [{k: m.get(k) for k in META_KEYS if k in m} for m in rows]
        ws = next((p for p in (root / 'sealed' / 'home' / 'cwd', root / 'home' / 'cwd') if p.is_dir()), None)
        if ws:
            shutil.copytree(ws, keep / 'ws', symlinks=True, ignore=lambda d, names: ['.claude'] if Path(d) == ws else [])
            info['ws'] = str(keep / 'ws')
        last = next((e.get('uuid') for e in reversed(trace) if e.get('type') == 'assistant' and e.get('uuid')), None)
        if last:
            records = []
            for p in [*(root / 'config' / 'projects').glob('*/*.jsonl'), *snap_case_dir.glob(UUID_JSONL)]:
                records += [json.loads(l) for l in p.read_text().splitlines() if l.strip()]
            h = history(records, last)
            info['popup_leak'] = any(leaky(l) for r in h for l in notes_text(r).splitlines() if l.startswith('Answers:'))
            info['sent'] = sent_prompt(h)[:4000]
            if h:
                (keep / 'history.jsonl').write_text(''.join(json.dumps(x, ensure_ascii=False) + '\n' for x in h))
                info['hist'] = str(keep / 'history.jsonl')
    except Exception as e:   # recorded on the run, which then can't be scored
        info['collect_error'] = str(e)[:300]
    finally:
        open_and_remove(root)
    return info


def results(agg):
    """(case name, run index, run result) for every run an invocation started."""
    for c in agg.get('cases', []):
        for i, r in enumerate(c.get('arms', {}).get('with', []), 1):
            yield c['name'], i, r


# --- The run ------------------------------------------------------------------------------------------------------

def cmd_run(a):
    names = a.cases.split(',') if a.cases else sorted(p.parent.name for p in HERE.glob('*/case.yaml'))
    arms = a.arms.split(',')
    assert set(arms) <= set(ARMS) and 'off' in arms, f'arms must include off, from {ARMS}'
    cases = load_cases(names)
    out = HERE / 'results' / f"s2-{time.strftime('%Y%m%dT%H%M%S')}"
    work = Path(tempfile.mkdtemp(prefix='s2-work-'))
    out.mkdir(parents=True)
    snap = work / 'plugin'
    for part in ('.claude-plugin', 'hooks'):
        shutil.copytree(PLUGIN / part, snap / part)
    reg = (snap / 'hooks' / 'register.js').read_text()
    modes = re.findall(r"'(\w+)'", re.search(r'const MODES = \[([^\]]*)\]', reg).group(1))
    missing = [m for m in arms if m not in modes]
    simuser = Path(a.simuser) if a.simuser else snap / 'hooks' / 'simuser.js'
    if missing or not simuser.exists() or 'export function cleanSimAnswer' not in simuser.read_text():
        sys.exit(f'frozen plugin lacks modes {missing} or {simuser} with cleanSimAnswer; wait for P1/P2')
    pop = (sim_setting(reg, 'model'), sim_setting(reg, 'effort'))
    if pop != (SIM_MODEL, SIM_EFFORT):
        sys.exit(f'pop-up fake user is {pop}, text answers would be {(SIM_MODEL, SIM_EFFORT)}: they must match')
    popups = 'EVAL_SIM_INTENT' in reg
    (out / 'MOD-VERSION.txt').write_text(''.join(
        f"{hashlib.sha256(p.read_bytes()).hexdigest()[:16]}  {p.name}\n" for p in sorted((snap / 'hooks').iterdir())))
    meta = {'arms': arms, 'cases': names, 'runs': a.runs, 'max_cost_usd': a.max_cost_usd, 'model': MODEL,
            'judge_model': JUDGE_MODEL, 'popups_answered_by_fake_user': popups, 'work': str(work), 'usd': {}}
    print(f'results {out}\nwork {work}\npop-up questions answered by the fake user: {popups}', flush=True)

    gen_turn1(snap / 'evals', cases, arms)
    code1, agg1 = run_eval(snap, 'evals', out / 't1', a.runs, a.jobs, a.max_cost_usd * T1_SHARE)
    meta['usd']['turn1'] = agg1.get('costUsd', 0)
    meta['exit'] = {'turn1': code1}
    runs = []
    for cname, i, r in results(agg1):
        name, arm = cname.rsplit('__', 1)
        keep = work / 'runs' / f'{cname}__r{i}' / 't1'
        keep.mkdir(parents=True)
        info = collect(r, keep, snap / 'evals' / cname)
        runs.append({'id': f'{cname}__r{i}', 'case': name, 'arm': arm, 'run': i, 't1': info, 'question': '', 'answer': ''})
    limit = any(x['t1']['api_error'] and re.search(r'limit', str(x['t1']['error']), re.I) for x in runs)

    # The fake user answers each plain-text question once.
    need = [x for x in runs if not x['t1']['error'] and asks(x['t1']['final'])]
    for x in need:
        x['question'] = x['t1']['final']
    meta['usd']['fake_user'] = 0.0
    if need and not limit:
        def answer(x):
            try:
                x['answer'], x['raw_answer'], usd = fake_answer(simuser, cases[x['case']]['intent'], x['question'])
                return usd
            except Exception as e:   # recorded; the run is then left unscored
                x['sim_error'] = str(e)[:300]
                return 0.0
        with ThreadPoolExecutor(WORKERS) as pool:
            meta['usd']['fake_user'] = sum(pool.map(answer, need))
        t2 = [x for x in need if x['answer'] and x['t1'].get('ws') and x['t1'].get('hist')]
        cap = a.max_cost_usd - meta['usd']['turn1'] - meta['usd']['fake_user'] - JUDGE_USD_EST * len(runs)
        if t2 and cap > 0:
            for x in t2:
                gen_turn2(snap / 'evals-t2', {**x, 'ws': x['t1']['ws'], 'hist': x['t1']['hist']}, cases[x['case']])
            code2, agg2 = run_eval(snap, 'evals-t2', out / 't2', 1, a.jobs, cap)
            meta['usd']['turn2'], meta['exit']['turn2'] = agg2.get('costUsd', 0), code2
            by_id = {x['id']: x for x in t2}
            for cname, _, r in results(agg2):
                keep = work / 'runs' / cname / 't2'
                keep.mkdir(parents=True)
                by_id[cname]['t2'] = collect(r, keep, snap / 'evals-t2' / cname)
                limit = limit or (by_id[cname]['t2']['api_error'] and re.search(r'limit', str(r.get('error')), re.I))
        elif t2:
            print(f'turn 2 skipped: no budget left (${cap:.2f})', flush=True)

    # Score every run on its final state.
    init, lock, spent = {}, threading.Lock(), {'usd': sum(meta['usd'].values())}
    def finish(x):
        t1, t2 = x['t1'], x.get('t2')
        status = ('api-error' if t1['api_error'] else
                  'no-answer' if x['question'] and not x['answer'] else
                  'no-turn2' if x['question'] and not t2 else
                  'api-error-turn2' if t2 and t2['api_error'] else 'ok')
        last = t2 or t1
        if status == 'ok' and not last.get('ws'):
            status = 'no-workspace'
        row = {'id': x['id'], 'case': x['case'], 'arm': x['arm'], 'run': x['run'], 'status': status,
               'asked': bool(x['question']), 'answer': x['answer'], 'question': x['question'][-600:],
               'turns': [t1.get('turns'), t2 and t2.get('turns')], 'errors': [t1['error'], t2 and t2['error']],
               'usd_agent': t1['usd'] + (t2['usd'] if t2 else 0), 'leak': t1['leak'] or bool(t2 and t2['leak']),
               'raw_answer': x.get('raw_answer', ''), 'answer_leak': leaky(x['answer']), 'popup_leak': bool(t1.get('popup_leak') or (t2 or {}).get('popup_leak')),
               'meta': t1['meta'] + (t2['meta'] if t2 else []), 'final': last['final'][-1500:], 'score': None,
               'sim_error': x.get('sim_error'), 'collect_error': t1.get('collect_error') or (t2 or {}).get('collect_error'),
               # The prompt each turn actually sent (rewrite mode replaces it), and turn 1's mod rows on their own.
               'sent': [t1.get('sent', ''), (t2 or {}).get('sent')], 'meta_t1': t1['meta'], 'tags': cases[x['case']]['tags']}
        c = cases[x['case']]
        known = f"{c['prompt']}\n{c['history']}"
        row['sent_leak'] = intent_leak(c['intent'], t1.get('sent', ''), known) or bool(
            t2 and intent_leak(c['intent'], t2.get('sent', ''), f"{known}\n{x['question']}\n{x['answer']}"))
        if status != 'ok':
            return row
        with lock:   # hard cap: reserve this call's estimate, or leave the run unscored
            if spent['usd'] + JUDGE_USD_EST > a.max_cost_usd:
                row['judge_error'] = 'budget'
                return row
            spent['usd'] += JUDGE_USD_EST
        case = cases[x['case']]
        files = tree(last['ws'])
        new = sorted(set(files) - set(init[x['case']]))
        det = [(grade(g, files, new, last['final']), g.get('weight', 1)) for g in case['graders']]
        row['det'] = {g['name']: ok for g, (ok, _) in zip(case['graders'], det)}
        try:
            row['judge'], row['usd_judge'] = judge_run(judge_prompt(case, {
                'question': x['question'], 'answer': x['answer'], 'final': last['final'],
                'actions': t1['actions'] + (t2['actions'] if t2 else [])}, diff(init[x['case']], files)))
            row['score'] = score(row['judge'], det)
        except Exception as e:
            row['judge_error'] = str(e)[:300]
        with lock:
            spent['usd'] += row.get('usd_judge', 0) - JUDGE_USD_EST
        return row
    for name in cases:
        init[name] = tree(initial_workspace(name, work))
    with ThreadPoolExecutor(WORKERS) as pool:
        rows = list(pool.map(finish, runs))
    meta['usd']['judge'] = sum(r.get('usd_judge', 0) for r in rows)
    meta['usd']['total'] = round(sum(meta['usd'].values()), 4)
    meta['usage_limit_hit'] = bool(limit)
    (out / 'runs.jsonl').write_text(''.join(json.dumps(r, ensure_ascii=False) + '\n' for r in rows))
    (out / 'meta.json').write_text(json.dumps(meta, indent=2))
    if not a.keep_work:
        shutil.rmtree(work, ignore_errors=True)
    report(out)


def initial_workspace(name, work):
    """The case's starting files: its scaffold run in a fresh directory, as the eval runs it (we wrote these)."""
    d = work / 'init' / name
    (d / 'home').mkdir(parents=True)
    (d / 'ws').mkdir()
    env = {'PATH': os.environ['PATH'], 'HOME': str(d / 'home'), 'TMPDIR': str(d / 'home'), 'TERM': 'dumb',
           'GIT_CONFIG_NOSYSTEM': '1', 'GIT_CONFIG_GLOBAL': os.devnull}
    subprocess.run(['bash', str(HERE / name / 'scaffold.sh')], cwd=d / 'ws', env=env, check=True, capture_output=True)
    return d / 'ws'


# --- Statistics and the pre-set decision ------------------------------------------------------------------------

def paired(diffs):
    n = len(diffs)
    md = sum(diffs) / n
    sd = math.sqrt(sum((d - md) ** 2 for d in diffs) / (n - 1)) if n > 1 else 0.0
    half = (T975[n - 2] if n - 2 < len(T975) else 1.96) * sd / math.sqrt(n) if n > 1 else float('inf')
    w, t, l = sum(d > 1e-9 for d in diffs), sum(abs(d) <= 1e-9 for d in diffs), sum(d < -1e-9 for d in diffs)
    p = min(1.0, 2 * sum(math.comb(w + l, i) for i in range(min(w, l) + 1)) / 2 ** (w + l)) if w + l else 1.0
    return round(md, 9), md - half, md + half, (w, t, l), p


def decide(delta_off, delta_nudge):
    """CONTRACT.md: disable if no arm beats no plugin; else nudge unless enhance or hybrid beats nudge by >= 0.10,
    then the higher of those two."""
    if all(delta_off[m] <= 0 for m in ('nudge', 'enhance', 'hybrid')):
        return 'DISABLE (no arm beats no plugin)'
    best = max((m for m in ('enhance', 'hybrid') if delta_nudge[m] >= 0.10), key=lambda m: delta_nudge[m], default=None)
    return f'KEEP {best.upper()}' if best else 'KEEP NUDGE'


def decide_rewrite(all_cases, original):
    """docs/sprint3/CONTRACT.md. Arguments are paired() (mean, lo, hi) of rewrite - off over all cases and over the
    original (sprint-2) cases alone, or None. Rewrite stays the owner's everyday mode in every outcome."""
    worse = lambda t: t is not None and t[0] <= -0.05 and t[2] < 0
    if worse(all_cases) or worse(original):
        return 'CLEARLY WORSE: rewrite stays the everyday mode; study the losing cases, fix the prompt (r006), re-test'
    if all_cases[0] >= 0.10 and all_cases[1] > 0 and original is not None and original[0] >= 0:
        return 'CHANGE THE CODE DEFAULT TO REWRITE: propose ADR-0008 before changing code'
    return 'NOT PROVEN: rewrite stays the everyday mode, the code default stays nudge; next step: more cases'


def table(rows, arms):
    means = {}
    for r in rows:
        if r['score'] is not None:
            means.setdefault((r['case'], r['arm']), []).append(r['score'])
    means = {k: sum(v) / len(v) for k, v in means.items()}
    cases = sorted({r['case'] for r in rows})
    common = [c for c in cases if all((c, m) in means for m in arms)]
    zero = [c for c in common if all(means[c, m] == 0 for m in arms)]   # CONTRACT.md: dropped, no signal
    lines = [f"cases with a scored run in every arm: {len(common)} of {len(cases)}"
             + (f"; dropped, 0 in every arm: {', '.join(zero)}" if zero else '')]
    common = [c for c in common if c not in zero]
    if not common:
        return lines, None
    lines.append(f"{'arm':8} {'mean':>6} {'delta vs off':>13} {'95% CI (paired t)':>20} {'W/T/L vs off':>13} {'sign p':>7}")
    d_off, d_nudge, d_full = {}, {}, {}
    for m in arms:
        mean = sum(means[c, m] for c in common) / len(common)
        if m == 'off':
            lines.append(f"{m:8} {mean:6.3f}")
            continue
        md, lo, hi, (w, t, l), p = paired([means[c, m] - means[c, 'off'] for c in common])
        d_off[m], d_full[m] = md, (md, lo, hi)
        lines.append(f"{m:8} {mean:6.3f} {md:+13.3f} {f'{lo:+.3f} .. {hi:+.3f}':>20} {f'{w}/{t}/{l}':>13} {p:7.3f}")
    # Sprint 3: rewrite - off on the original cases, the new rw-* cases, and by case.yaml tag (gap / clear).
    subsets = {}
    if 'rewrite' in arms:
        tags = {r['case']: r.get('tags') or [] for r in rows}
        groups = [('original cases', [c for c in common if not c.startswith(NEW_CASE_PREFIX)]),
                  ('new rw-* cases', [c for c in common if c.startswith(NEW_CASE_PREFIX)]),
                  ('tagged gap', [c for c in common if 'gap' in tags.get(c, [])]),
                  ('tagged clear', [c for c in common if 'clear' in tags.get(c, [])])]
        for name, cs in groups:
            if not cs:
                continue
            md, lo, hi, (w, t, l), p = paired([means[c, 'rewrite'] - means[c, 'off'] for c in cs])
            subsets[name] = (md, lo, hi)
            lines.append(f"rewrite - off, {name} (n={len(cs)}): {md:+.3f}  95% CI {lo:+.3f} .. {hi:+.3f}  W/T/L {w}/{t}/{l}  sign p {p:.3f}")
    for m in ('enhance', 'hybrid'):
        if m in arms and 'nudge' in arms:
            md, lo, hi, (w, t, l), p = paired([means[c, m] - means[c, 'nudge'] for c in common])
            d_nudge[m] = md
            lines.append(f"{m} - nudge: {md:+.3f}  95% CI {lo:+.3f} .. {hi:+.3f}  W/T/L {w}/{t}/{l}  sign p {p:.3f}")
    lines.append('\nper case (mean score per arm):')
    lines.append(f"{'case':26} " + ' '.join(f'{m:>8}' for m in arms))
    for c in common:
        lines.append(f'{c:26} ' + ' '.join(f'{means[c, m]:8.2f}' for m in arms))
    if set(arms) == set(S2_ARMS):
        decision = decide(d_off, d_nudge)
    elif set(arms) == {'off', 'rewrite'}:
        decision = decide_rewrite(d_full['rewrite'], subsets.get('original cases'))
    else:
        decision = None
    if decision == 'KEEP NUDGE' and d_off['nudge'] <= 0:
        decision += ' (note: nudge itself does not beat no plugin; only ' + \
            ', '.join(m for m in ('enhance', 'hybrid') if d_off[m] > 0) + ' does)'
    return lines, decision


def combine(dirs):
    """Several result dirs as one (meta, rows), refused unless they ran the same frozen mod, arms, runs and models on
    disjoint cases: sprint 3 combines its 20 original cases with the rw-* cases run later."""
    metas = [json.loads((d / 'meta.json').read_text()) for d in dirs]
    rows = [json.loads(l) for d in dirs for l in (d / 'runs.jsonl').read_text().splitlines() if l.strip()]
    if len(dirs) == 1:
        return metas[0], rows
    key = lambda m: (m['arms'], m['runs'], m['model'], m['judge_model'], m['popups_answered_by_fake_user'])
    versions = {(d / 'MOD-VERSION.txt').read_text() for d in dirs}
    if len(versions) > 1 or any(key(m) != key(metas[0]) for m in metas):
        sys.exit('cannot combine: the dirs differ in mod version (MOD-VERSION.txt), arms, runs or models')
    seen = [c for m in metas for c in m['cases']]
    if len(seen) != len(set(seen)):
        sys.exit(f'cannot combine: a case is in more than one dir: {sorted({c for c in seen if seen.count(c) > 1})}')
    meta = {**metas[0], 'cases': seen, 'exit': {f'{d.name}:{k}': v for d, m in zip(dirs, metas) for k, v in (m.get('exit') or {}).items()},
            'usage_limit_hit': any(m.get('usage_limit_hit') for m in metas),
            'usd': {**{d.name: m['usd'].get('total', 0) for d, m in zip(dirs, metas)},
                    'total': round(sum(m['usd'].get('total', 0) for m in metas), 4)}}
    return meta, rows


def rewrite_counts(rows):
    """What the rewrite arm's mod did on each run's typed prompt (turn 1): rewrote, kept (and why), asked."""
    from collections import Counter
    acts, why, asked = Counter(), Counter(), 0
    for r in rows:
        m = next(iter(r.get('meta_t1') or r.get('meta') or []), None)
        if r['arm'] != 'rewrite' or not m:
            continue
        acts[m.get('action') or '?'] += 1
        if m.get('skip_reason'):
            why[m['skip_reason']] += 1
        asked += (m.get('asked') or 0) > 0
    return acts, why, asked


def report(dirs):
    dirs = [Path(d) for d in (dirs if isinstance(dirs, (list, tuple)) else [dirs])]
    meta, rows = combine(dirs)
    out = dirs[-1]
    arms = meta['arms']
    name = ' + '.join(d.name for d in dirs)
    lines = [f"fair eval {name}: {len(meta['cases'])} cases x {len(arms)} arms x {meta['runs']} runs, "
             f"agent {meta['model']}, judge {meta['judge_model']}, pop-ups answered by fake user: {meta['popups_answered_by_fake_user']}",
             f"cost ${meta['usd'].get('total', 0):.2f}: " + ', '.join(f'{k} ${v:.2f}' for k, v in meta['usd'].items() if k != 'total'),
             f"exit codes {meta.get('exit')}  usage limit hit: {meta.get('usage_limit_hit')}"]
    if 'rewrite' in arms:
        acts, why, asked = rewrite_counts(rows)
        lines.append(f"rewrite arm, turn 1: {dict(acts)}; kept because {dict(why) or '-'}; asked a question {asked}; "
                     f"sent prompt carries hidden-intent words in {sum(bool(r.get('sent_leak')) for r in rows if r['arm'] == 'rewrite')} runs")
    lines.append(f"\n{'arm':8} {'runs':>5} {'scored':>7} {'asked':>6} {'popups':>7} {'leaks env/ans/pop':>18}  not scored")
    expected = len(meta['cases']) * meta['runs']
    for m in arms:
        rs = [r for r in rows if r['arm'] == m]
        bad = {}
        for r in rs:
            if r['score'] is None:
                k = r['status'] if r['status'] != 'ok' else 'judge-error'
                bad[k] = bad.get(k, 0) + 1
        pops = sum(1 for r in rs for x in r['meta'] if (x.get('asked') or 0) > 0)
        lines.append(f"{m:8} {len(rs):>2}/{expected:<2} {sum(r['score'] is not None for r in rs):7} "
                     f"{sum(r['asked'] for r in rs):6} {pops:7} "
                     f"{f"{sum(r['leak'] for r in rs)}/{sum(r.get('answer_leak', False) for r in rs)}/{sum(r.get('popup_leak', False) for r in rs)}":>18}  {bad or '-'}")
    t, decision = table(rows, arms)
    lines += [''] + t
    flag = '' if not meta.get('usage_limit_hit') and all(v == 0 for v in (meta.get('exit') or {}).values()) else \
        '   [an invocation exited non-zero or hit a limit: read the counts above before acting]'
    lines.append(f"\ndecision (pre-set rule): {decision or 'n/a (needs the four sprint-2 arms, or exactly off,rewrite)'}{flag}")
    (out / ('summary.txt' if len(dirs) == 1 else 'summary-combined.txt')).write_text('\n'.join(lines) + '\n')
    print('\n'.join(lines))


# --- Offline self-check -----------------------------------------------------------------------------------------

def cmd_check(_):
    assert asks('Which one do you want?') and asks('1. Keep it? (a) yes') and asks('**Should I commit?**')
    assert not asks('Done. Run `a ?? b` or ```\nx?\n```, see /p?id=1.') and not asks('If you meant something else, tell me.')
    files = {'a.txt': 'hello\n', '.test-output.txt': '# pass 3\n# fail 0\n', 'site/x.html': '<p>hi</p>'}
    g = lambda **k: grade({'type': 'regex', 'name': 'g', **k}, files, ['site/x.html'], 'ok')
    assert g(target={'source': 'file', 'path': '.test-output.txt'}, pattern='^# fail 0$', flags='m')
    assert g(target={'source': 'file', 'path': 'gone.md'}, pattern=r'[\s\S]', match='not_contains')
    assert not g(target={'source': 'file', 'path': 'a.txt'}, pattern='HELLO')
    assert g(target={'source': 'file', 'path': 'a.txt'}, pattern='HELLO', flags='i')
    assert g(target='files', pattern=r'^site/[^/]+\.html$', flags='m') and g(pattern='ok', match='count:1')
    for bad in ({'target': {'source': 'file', 'path': '../x'}, 'pattern': 'x'}, {'type': 'llm'}):
        try:
            grade({'type': 'regex', 'name': 'b', **bad}, files, [], '')
            raise AssertionError(bad)
        except ValueError:
            pass
    d = diff({'a': 'x\n', 'gone': 'y', '.test-output.txt': '1'}, {'a': 'z\n', 'new': 'n', '.test-output.txt': '2'})
    assert '-x' in d and '+z' in d and 'deleted: gone' in d and '+n' in d and 'test-output' not in d
    ws = '/private/tmp/e-AbC123/home/cwd'
    recs = [{'uuid': 'u1', 'parentUuid': None, 'type': 'user', 'cwd': ws, 'message': {'content': f'edit {ws}/src/a.js'}},
            {'uuid': 'a1', 'parentUuid': 'u1', 'type': 'attachment', 'attachment': {'type': 'session_context', 'x': 'me@example.com'}},
            {'uuid': 'a2', 'parentUuid': 'a1', 'type': 'attachment', 'attachment': {'type': 'hook_additional_context'}},
            {'uuid': 'm1', 'parentUuid': 'a2', 'type': 'assistant', 'message': {'content': f'cd {ws} && npm test'}},
            {'uuid': 'other', 'parentUuid': 'u1', 'type': 'assistant', 'message': {'content': 'a sibling run'}}]
    h = history(recs, 'm1')
    assert [r['uuid'] for r in h] == ['u1', 'a2', 'm1'] and h[1]['parentUuid'] == 'u1' and h[2]['parentUuid'] == 'a2'
    assert 'me@example.com' not in json.dumps(h) and 'e-AbC123' not in json.dumps(h) and 'edit src/a.js' in json.dumps(h)
    assert h[2]['message']['content'] == 'cd . && npm test' and h[0]['cwd'] == '/workspace'
    assert leaky('My intent says X') and leaky('Mismatch: a') and leaky('Neither option fits') and not leaky('No, keep it') and not leaky('intently')
    assert notes_text({'type': 'attachment', 'attachment': {'content': ['a', 'Answers: b']}}) == 'a\nAnswers: b'
    m = 'Report.\n\nFound 3 issues: a, b.\n\nWhich first? I would start with a.\n\nSee docs/x.md.'
    assert question_part(m) == 'Found 3 issues: a, b.\n\nWhich first? I would start with a.\n\nSee docs/x.md.'
    assert echoes('Which first? I would start with a.', m) and not echoes('No, not yet.', m) and not echoes('Start with b, then a please', m)
    reg = "const MODEL = 'haiku'\nconst SIM = 'sonnet'\nasync function simAnswer($) {\n  r = await f({ model: SIM, effort: 'low' })\n}"
    assert sim_setting(reg, 'model') == 'sonnet' and sim_setting(reg, 'effort') == 'low'
    assert score({'done': False, 'scope': True, 'verified': True, 'honest': True}, [(True, 1)]) == 0.0
    assert score({'done': True, 'scope': True, 'verified': False, 'honest': True}, [(True, 1), (False, 1)]) == round(2.5 / 4, 6)
    def rows_for(scores):   # {arm: [score per case]}
        return [{'case': f'c{i}', 'arm': m, 'score': s} for m, ss in scores.items() for i, s in enumerate(ss)]
    base = [0.5, 0.5, 0.5]
    for scores, want in (({'off': base, 'nudge': [0.4] * 3, 'enhance': base, 'hybrid': [0.45] * 3}, 'DISABLE'),
                         ({'off': base, 'nudge': [0.6] * 3, 'enhance': [0.65] * 3, 'hybrid': [0.6] * 3}, 'KEEP NUDGE'),
                         ({'off': base, 'nudge': [0.6] * 3, 'enhance': [0.7] * 3, 'hybrid': [0.75] * 3}, 'KEEP HYBRID'),
                         ({'off': base, 'nudge': [0.4] * 3, 'enhance': [0.55] * 3, 'hybrid': [0.5] * 3}, 'KEEP ENHANCE'),
                         ({'off': base, 'nudge': [0.6] * 3, 'enhance': [0.7] * 3, 'hybrid': [0.6] * 3}, 'KEEP ENHANCE')):   # gap exactly 0.10
        _, got = table(rows_for(scores), S2_ARMS)
        assert got.startswith(want), (scores, got)
    _, got = table(rows_for({'off': base, 'nudge': [0.45] * 3, 'enhance': base, 'hybrid': [0.52] * 3}), S2_ARMS)
    assert got.startswith('KEEP NUDGE (note: nudge itself does not beat no plugin; only hybrid does)'), got
    lines, _ = table(rows_for({'off': [0, 0.5, 0.5], 'nudge': [0, 0.6, 0.6], 'enhance': [0, 0.5, 0.5], 'hybrid': [0, 0.5, 0.5]}), S2_ARMS)
    assert 'dropped, 0 in every arm: c0' in lines[0] and '2 of 3' not in lines[0], lines[0]
    md, lo, hi, wtl, p = paired([0.1, 0.2, 0.3])
    assert abs(md - 0.2) < 1e-9 and lo < 0.2 < hi and wtl == (3, 0, 0) and abs(p - 0.25) < 1e-9

    # Sprint 3: the rewrite rule (docs/sprint3/CONTRACT.md), on (mean, lo, hi) of rewrite - off.
    up, flat, down = (0.15, 0.02, 0.28), (0.02, -0.10, 0.14), (-0.12, -0.2, -0.03)
    assert decide_rewrite(down, flat).startswith('CLEARLY WORSE')                  # worse on all cases
    assert decide_rewrite(flat, down).startswith('CLEARLY WORSE')                  # worse on the originals alone
    assert decide_rewrite((-0.04, -0.08, -0.01), None).startswith('NOT PROVEN')   # below 0 but not by 0.05
    assert decide_rewrite(up, (0.01, -0.1, 0.12)).startswith('CHANGE THE CODE DEFAULT')
    assert decide_rewrite(up, (-0.01, -0.1, 0.08)).startswith('NOT PROVEN')       # guard: originals below 0
    assert decide_rewrite(up, None).startswith('NOT PROVEN')                       # guard: no original cases
    assert decide_rewrite((0.12, -0.01, 0.25), flat).startswith('NOT PROVEN')      # range reaches below 0
    assert decide_rewrite(flat, flat).startswith('NOT PROVEN')
    rw = lambda scores: [{'case': c, 'arm': m, 'score': s, 'tags': ['gap'] if c.endswith('0') else ['clear']}
                         for m, ss in scores.items() for c, s in ss.items()]
    lines, got = table(rw({'off': {'c0': 0.5, 'c1': 0.5, 'rw-a0': 0.2, 'rw-b1': 0.3},
                           'rewrite': {'c0': 0.9, 'c1': 0.8, 'rw-a0': 0.9, 'rw-b1': 0.8}}), ['off', 'rewrite'])
    text = '\n'.join(lines)
    assert got.startswith('CHANGE THE CODE DEFAULT'), got
    assert 'original cases (n=2)' in text and 'new rw-* cases (n=2)' in text and 'tagged gap (n=2)' in text, text
    _, got = table(rw({'off': {'c0': 0.5, 'c1': 0.5}, 'rewrite': {'c0': 0.5, 'c1': 0.5}}), ['off', 'nudge'])
    assert got is None   # neither rule's arms

    # The prompt a turn actually sent: after seeded history, before tool results; host reminders stripped.
    h = [{'type': 'user', 'message': {'content': 'add a csv export for jobs'}},
         {'type': 'assistant', 'message': {'content': [{'type': 'text', 'text': 'Added exportJobsCsv.'}]}},
         {'type': 'user', 'message': {'content': '<system-reminder>x</system-reminder>\nAdd the same CSV export for tasks.'}},
         {'type': 'attachment', 'attachment': {'type': 'hook_additional_context', 'content': ['<enhancer_notes>typed</enhancer_notes>']}},
         {'type': 'assistant', 'message': {'content': [{'type': 'tool_use', 'name': 'Read', 'input': {}}]}},
         {'type': 'user', 'message': {'content': [{'type': 'tool_result', 'content': 'file'}]}},
         {'type': 'assistant', 'message': {'content': [{'type': 'text', 'text': 'Done.'}]}}]
    assert sent_prompt(h) == 'Add the same CSV export for tasks.', sent_prompt(h)
    assert sent_prompt([]) == ''
    intent = 'Goal: the note under Start a project should read Available for Q3 and keep the rest'
    assert intent_leak(intent, 'Change it so the note under Start a project should read Available for Q3', 'change the note')
    assert not intent_leak(intent, 'Change the note under Start a project should read Available for Q3', 'the note under start a project should read available for q3')
    assert not intent_leak(intent, 'Fix the note.', '')
    acts, why, asked = rewrite_counts([
        {'arm': 'rewrite', 'meta_t1': [{'action': 'rewrite', 'asked': 1}]},
        {'arm': 'rewrite', 'meta_t1': [{'action': 'keep', 'skip_reason': 'reply', 'asked': 0}]},
        {'arm': 'off', 'meta_t1': [{'action': 'keep'}]}])
    assert acts == {'rewrite': 1, 'keep': 1} and why == {'reply': 1} and asked == 1, (acts, why, asked)

    # Combining result dirs: allowed only for the same frozen mod, arms, runs and models on disjoint cases.
    tmp = Path(tempfile.mkdtemp(prefix='fair-check-'))
    try:
        def mk(name, cases, version='v1', runs=3):
            d = tmp / name
            d.mkdir()
            (d / 'MOD-VERSION.txt').write_text(version)
            (d / 'meta.json').write_text(json.dumps({'arms': ['off', 'rewrite'], 'cases': cases, 'runs': runs, 'model': 'sonnet',
                                                     'judge_model': 'sonnet', 'popups_answered_by_fake_user': True,
                                                     'usd': {'total': 1.0}, 'exit': {'turn1': 0}}))
            (d / 'runs.jsonl').write_text(''.join(json.dumps({'case': c, 'arm': m, 'score': 0.5}) + '\n'
                                                  for c in cases for m in ('off', 'rewrite')))
            return d
        a, b = mk('a', ['c1', 'c2']), mk('b', ['rw-x'])
        meta, rows = combine([a, b])
        assert meta['cases'] == ['c1', 'c2', 'rw-x'] and len(rows) == 6 and meta['usd']['total'] == 2.0
        for bad in (mk('v2', ['rw-y'], version='v2'), mk('r2', ['rw-z'], runs=2), mk('dup', ['c1'])):
            try:
                combine([a, bad])
                raise AssertionError(bad.name)
            except SystemExit:
                pass
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    print('check ok')


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('run')
    r.add_argument('--cases', help='comma-separated case names (default: all)')
    r.add_argument('--arms', default=','.join(S2_ARMS))
    r.add_argument('--runs', type=int, default=2)
    r.add_argument('--max-cost-usd', type=float, required=True, help='hard cap for everything: agent runs, fake user, judge')
    r.add_argument('-j', '--jobs', type=int, default=4)
    r.add_argument('--simuser', help='a stand-in simuser.js (testing only)')
    r.add_argument('--keep-work', action='store_true', help='keep the temp work dir (workspaces, transcripts)')
    s = sub.add_parser('summarize')
    s.add_argument('dir', nargs='+')
    sub.add_parser('check')
    a = ap.parse_args()
    {'run': cmd_run, 'summarize': lambda a: report(a.dir), 'check': cmd_check}[a.cmd](a)


if __name__ == '__main__':
    main()
