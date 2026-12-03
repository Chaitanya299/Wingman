# rw-ref-same-for: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat > src/cli.js <<'EOF'
import { loadJobs, searchJobs } from './jobs.js';
import { load } from './tasks.js';
import { config } from './config.js';

const [command, ...args] = process.argv.slice(2);
if (command === 'jobs') {
  const jobs = searchJobs(loadJobs());
  if (args.includes('--json')) console.log(JSON.stringify(jobs, null, 2));
  else for (const j of jobs) console.log(`${j.title} · ${j.company} · ${j.location}`);
} else if (command === 'tasks') {
  for (const t of load(config.tasksFile)) console.log(`${t.done ? '[x]' : '[ ]'} ${t.title}`);
} else {
  console.log('usage: node src/cli.js jobs [--json] | tasks');
}
EOF
cat > test/cli.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('jobs --json prints the jobs as a JSON array', () => {
  const out = execFileSync('node', ['src/cli.js', 'jobs', '--json'], { encoding: 'utf8' });
  assert.equal(JSON.parse(out).length, 6);
});
EOF
commit 'cli: jobs and tasks commands'
