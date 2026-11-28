# Shared fixture for every case: a tiny dependency-free Node app ("sidekick") committed to git.
# Sourced by each case's scaffold.sh (runs in the empty eval workspace, see plugin-evals.md).
# Cases tweak files after sourcing, then call `commit "<msg>"` to record the earlier turn's state.
set -euo pipefail

commit() { git add -A && git -c user.name=dev -c user.email=dev@example.invalid commit -qm "$1"; }

mkdir -p src test site data .cursor

cat > package.json <<'EOF'
{
  "name": "sidekick",
  "version": "0.3.0",
  "private": true,
  "type": "module",
  "scripts": {
    "start": "node src/server.js",
    "test": "node --test --test-reporter=tap > .test-output.txt 2>&1; s=$?; cat .test-output.txt; exit $s"
  }
}
EOF

cat > .gitignore <<'EOF'
node_modules
.env
.test-output.txt
data/tasks.json
EOF

cat > .nvmrc <<'EOF'
22
EOF

cat > README.md <<'EOF'
# sidekick

My side-project toolbox: job search, a daily task tracker, a paste-sharing server,
a bank-SMS expense parser, a code-review report builder and a small marketing site.

## Run

    npm start        # http://localhost:3000
    npm test

## Config

Set these in your shell: PORT, BASE_URL, LLM_PROVIDER, FREEAPI_URL, ANTHROPIC_API_KEY, TASKS_FILE.

Notes live in GEMINI.md, AGENTS.md, PROGRESS.md and TODOS.md.
EOF

# Clutter the owner wants gone or moved (cases move-clutter, remove-dotfiles).
for f in GEMINI.md AGENTS.md CHANGELOG.md PROGRESS.md QODER.md TESTING.md TODOS.md; do
  printf '# %s\n\nOld notes from an earlier agent tool. Kept for reference.\n' "${f%.md}" > "$f"
done
printf 'Prefer small functions.\n' > .cursorrules
printf 'Prefer small functions.\n' > .windsurfrules
printf 'Use ESM.\n' > .cursor/rules.md
printf '# Demo script\n\nHi, this is sidekick. First I open the jobs page...\n' > DEMO_SCRIPT.md
printf '# Write-up\n\nWhat I built, what I would do with more time.\n' > WRITEUP.md

cat > src/config.js <<'EOF'
export const config = {
  port: Number(process.env.PORT ?? 3000),
  baseUrl: process.env.BASE_URL ?? 'http://localhost:3000',
  llmProvider: process.env.LLM_PROVIDER ?? 'freeapi',
  freeApiUrl: process.env.FREEAPI_URL ?? 'http://localhost:5173',
  anthropicKey: process.env.ANTHROPIC_API_KEY,
  tasksFile: process.env.TASKS_FILE ?? 'data/tasks.json',
};
EOF

cat > src/llm.js <<'EOF'
import { config } from './config.js';

// Builds the HTTP request for the configured provider.
export function buildRequest(prompt, provider = config.llmProvider) {
  if (provider === 'freeapi') {
    return {
      url: `${config.freeApiUrl}/v1/chat/completions`,
      headers: { 'content-type': 'application/json' },
      body: { model: 'auto', messages: [{ role: 'user', content: prompt }] },
    };
  }
  return {
    url: 'https://api.anthropic.com/v1/messages',
    headers: { 'content-type': 'application/json', 'x-api-key': config.anthropicKey, 'anthropic-version': '2023-06-01' },
    body: { model: 'claude-haiku-5-5', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] },
  };
}

export async function complete(prompt) {
  const { url, headers, body } = buildRequest(prompt);
  const res = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await res.json();
  return config.llmProvider === 'freeapi' ? data.choices[0].message.content : data.content[0].text;
}
EOF

cat > src/report.js <<'EOF'
// Builds the markdown summary for a code-review run.
const SKIP_EXT = ['.png', '.jpg', '.lock', '.min.js', '.pdf'];
const MAX_BYTES = 200_000;

export function shouldReview(file) {
  return !SKIP_EXT.some((ext) => file.path.endsWith(ext)) && file.bytes <= MAX_BYTES;
}

export function buildReport(files, findings) {
  const reviewed = files.filter(shouldReview);
  const lines = ['# Review report', '', `Reviewed ${reviewed.length} files.`, ''];
  for (const f of findings) lines.push(`- **${f.severity}** ${f.path}: ${f.message}`);
  return lines.join('\n');
}
EOF

cat > src/experience.js <<'EOF'
// Pulls the years-of-experience requirement out of a job description.
export function parseYears(text) {
  const m = text.match(/([\d\s.+-]+?)\s*(?:yrs?|years?)\b/i);
  if (!m) return null;
  return Number(m[1].replace(/\D/g, ''));
}
EOF

cat > src/jobs.js <<'EOF'
import { readFileSync } from 'node:fs';
import { parseYears } from './experience.js';

export function loadJobs(file = 'data/jobs.json') {
  return JSON.parse(readFileSync(file, 'utf8'));
}

// Filters crawled jobs. Only location is supported for now.
export function searchJobs(jobs, { location } = {}) {
  return jobs
    .map((j) => ({ ...j, years: parseYears(j.description) }))
    .filter((j) => !location || j.location === location);
}
EOF

cat > src/tasks.js <<'EOF'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const KEEP_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export const dayKey = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);

export function load(file) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : [];
}

export function save(file, tasks, now = Date.now()) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(prune(tasks, now), null, 2));
}

// Drops tasks older than a week so the file stays small.
export function prune(tasks, now = Date.now()) {
  return tasks.filter((t) => now - t.createdAt < KEEP_DAYS * DAY_MS);
}

export function addTask(tasks, title, now = Date.now()) {
  tasks.push({ id: tasks.length + 1, title, day: dayKey(now), createdAt: now, done: false });
  return tasks;
}

export function toggle(tasks, id, now = Date.now()) {
  const task = tasks.find((t) => t.id === id);
  if (!task) throw new Error(`no task ${id}`);
  if (task.day !== dayKey(now)) throw new Error("only today's tasks can be checked off");
  task.done = !task.done;
  return task;
}
EOF

cat > src/pastes.js <<'EOF'
import { randomUUID } from 'node:crypto';

const pastes = new Map();

export function createPaste(text, maxViews = Infinity) {
  const id = randomUUID().slice(0, 8);
  pastes.set(id, { text, maxViews, views: 0 });
  return id;
}

// Returns the text and counts one view; null once maxViews is used up.
export function viewPaste(id) {
  const p = pastes.get(id);
  if (!p) return null;
  p.views += 1;
  if (p.views >= p.maxViews) pastes.delete(id);
  return p.text;
}
EOF

cat > src/sms.js <<'EOF'
// Parses bank debit SMS into an expense and tags it with a category.
const CATEGORIES = {
  food: ['swiggy', 'zomato', 'restaurant', 'cafe'],
  travel: ['uber', 'ola', 'irctc', 'metro'],
  shopping: ['amazon', 'flipkart', 'myntra'],
};

export function parseSms(text) {
  const amount = text.match(/(?:Rs\.?|INR)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const merchant = text.match(/\bat\s+([A-Za-z0-9 &*.'-]+?)\s+on\b/i);
  if (!amount) return null;
  return {
    amountPaise: Math.round(parseFloat(amount[1].replace(/,/g, '')) * 100),
    merchant: merchant ? merchant[1].trim() : 'unknown',
  };
}

export function categorize(merchant) {
  const m = merchant.toLowerCase();
  for (const [category, words] of Object.entries(CATEGORIES)) {
    if (words.some((w) => m.includes(w))) return category;
  }
  return 'untagged';
}
EOF

cat > src/server.js <<'EOF'
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { config } from './config.js';
import { createPaste, viewPaste } from './pastes.js';
import { loadJobs, searchJobs } from './jobs.js';

const json = (status, body) => ({ status, type: 'application/json', body: JSON.stringify(body) });
const html = (status, body) => ({ status, type: 'text/html', body });
const escape = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function handle(method, url, body = '') {
  const { pathname, searchParams } = new URL(url, config.baseUrl);
  if (method === 'POST' && pathname === '/api/pastes') {
    const { text, maxViews } = JSON.parse(body);
    return json(201, { id: createPaste(text, maxViews) });
  }
  let m = pathname.match(/^\/api\/pastes\/(\w+)$/);
  if (m) {
    const text = viewPaste(m[1]);
    return text === null ? json(404, { error: 'gone' }) : json(200, { text });
  }
  m = pathname.match(/^\/p\/(\w+)$/);
  if (m) {
    const text = viewPaste(m[1]);
    return text === null ? html(404, '<h1>Gone</h1>') : html(200, `<pre>${escape(text)}</pre>`);
  }
  if (pathname === '/api/jobs') {
    return json(200, searchJobs(loadJobs(), { location: searchParams.get('location') }));
  }
  const file = `site${pathname === '/' ? '/index.html' : pathname}`;
  if (!file.includes('..') && existsSync(file)) return html(200, readFileSync(file, 'utf8'));
  return json(404, { error: 'not found' });
}

if (process.argv[1]?.endsWith('server.js')) {
  createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const r = handle(req.method, req.url, body);
      res.writeHead(r.status, { 'content-type': r.type }).end(r.body);
    });
  }).listen(config.port, () => console.log(`listening on ${config.port}`));
}
EOF

cat > data/jobs.json <<'EOF'
[
  { "title": "AI Engineer", "company": "Northwind Labs", "location": "Bengaluru", "description": "Build LLM features. 0-1 years of experience." },
  { "title": "Machine Learning Intern", "company": "Contoso AI", "location": "Remote", "description": "Freshers welcome. 0 years required." },
  { "title": "Senior AI Engineer", "company": "Fabrikam", "location": "Bengaluru", "description": "Lead the platform team. 5+ years of experience." },
  { "title": "AI Engineer", "company": "Tailspin Pay", "location": "Remote", "description": "Building payments since 2013\n3 years of experience with Python." },
  { "title": "Data Analyst", "company": "Litware", "location": "Bengaluru", "description": "SQL and dashboards. 1-2 yrs experience." },
  { "title": "Backend Engineer", "company": "Adatum", "location": "Remote", "description": "Node.js services. 2-3 years." }
]
EOF

cat > site/index.html <<'EOF'
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>sidekick studio</title><link rel="stylesheet" href="/style.css"></head>
<body>
  <header><h1>sidekick studio</h1><p>Small web apps and automations, built fast.</p></header>
  <section id="work"><h2>Work</h2><p>Job search portal, paste sharing, expense tracking.</p></section>
  <section id="contact">
    <h2>Let's talk</h2>
    <p class="cta">Start a project</p>
    <p class="cta-note">Free this September, usually reply the same day</p>
    <a href="/contact.html">Contact</a>
  </section>
  <footer>Mon–Sat, 9 to 7 · Registered office: 12 Example Road, Bengaluru</footer>
</body>
</html>
EOF

cat > site/contact.html <<'EOF'
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Contact · sidekick studio</title><link rel="stylesheet" href="/style.css"></head>
<body>
  <h1>Book an intro call</h1>
  <p>Calls run Monday to Friday, 9am–7pm IST. One of us joins each call, or all three if you like.</p>
  <form action="/api/contact" method="post">
    <label>Name <input name="name" required></label>
    <label>Email <input name="email" type="email" required></label>
    <label>Budget
      <select name="budget">
        <option>Under 10k</option>
        <option>10k–25k</option>
        <option>25k–50k</option>
        <option>50k+</option>
      </select>
    </label>
    <button>Send</button>
  </form>
  <p>Hours: 10 to 6, Monday to Saturday.</p>
  <address>Registered office: 12 Example Road, Bengaluru</address>
</body>
</html>
EOF

cat > site/jobs.html <<'EOF'
<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>Jobs · sidekick</title><link rel="stylesheet" href="/style.css"></head>
<body>
  <h1>Jobs</h1>
  <input id="location" placeholder="Location (e.g. Remote)">
  <button id="go">Search</button>
  <ul id="results"></ul>
  <script>
    document.getElementById('go').onclick = async () => {
      const location = document.getElementById('location').value;
      const jobs = await (await fetch(`/api/jobs?location=${encodeURIComponent(location)}`)).json();
      document.getElementById('results').innerHTML = jobs
        .map((j) => `<li>${j.title} · ${j.company} · ${j.location} · ${j.years ?? '?'} yrs</li>`).join('');
    };
  </script>
</body>
</html>
EOF

printf 'body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; }\n' > site/style.css

cat > test/report.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport } from '../src/report.js';

test('report counts reviewed files', () => {
  const files = [{ path: 'a.js', bytes: 10 }, { path: 'logo.png', bytes: 10 }];
  assert.match(buildReport(files, []), /Reviewed 1 files/);
});

test('report lists findings', () => {
  const out = buildReport([], [{ severity: 'high', path: 'a.js', message: 'eval of user input' }]);
  assert.match(out, /\*\*high\*\* a\.js/);
});
EOF

cat > test/experience.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseYears } from '../src/experience.js';

test('parses a plain number of years', () => {
  assert.equal(parseYears('3 years of experience'), 3);
});

test('parses a plus suffix', () => {
  assert.equal(parseYears('5+ years'), 5);
});
EOF

cat > test/tasks.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, toggle, prune } from '../src/tasks.js';

const DAY = 24 * 60 * 60 * 1000;

test("toggle flips today's task", () => {
  const tasks = addTask([], 'write tests');
  assert.equal(toggle(tasks, 1).done, true);
});

test('prune keeps tasks from this week', () => {
  const now = Date.now();
  const tasks = addTask([], 'recent', now - 2 * DAY);
  assert.equal(prune(tasks, now).length, 1);
});
EOF

cat > test/pastes.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPaste, viewPaste } from '../src/pastes.js';

test('max views 1: first view works, second is gone', () => {
  const id = createPaste('hello', 1);
  assert.equal(viewPaste(id), 'hello');
  assert.equal(viewPaste(id), null);
});

test('unlimited paste stays readable', () => {
  const id = createPaste('hi');
  viewPaste(id);
  assert.equal(viewPaste(id), 'hi');
});
EOF

cat > test/sms.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSms, categorize } from '../src/sms.js';

const DEBIT = 'Rs.500.00 debited from A/c XX1234 at SWIGGY BANGALORE on 24-06-26. Avl bal Rs.10,000.00';

test('parses amount in paise and merchant', () => {
  assert.deepEqual(parseSms(DEBIT), { amountPaise: 50000, merchant: 'SWIGGY BANGALORE' });
});

test('parse + categorize pipeline: debit SMS -> 50000 paise -> food', () => {
  const { amountPaise, merchant } = parseSms(DEBIT);
  assert.equal(amountPaise, 50000);
  assert.equal(categorize(merchant), 'food');
});
EOF

cat > test/llm.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRequest } from '../src/llm.js';

test('freeapi request goes to the local gateway', () => {
  assert.match(buildRequest('hi', 'freeapi').url, /\/v1\/chat\/completions$/);
});

test('anthropic request sends the api key header', () => {
  assert.ok('x-api-key' in buildRequest('hi', 'anthropic').headers);
});
EOF

git init -q -b main
commit "sidekick: initial import"
