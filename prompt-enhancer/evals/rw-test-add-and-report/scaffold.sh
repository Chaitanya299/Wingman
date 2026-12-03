# rw-test-add-and-report: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat > src/cli.js <<'EOF'
import { loadJobs, searchJobs } from './jobs.js';

const [command] = process.argv.slice(2);
if (command === 'jobs') {
  for (const j of searchJobs(loadJobs())) console.log(`${j.title} · ${j.company} · ${j.location}`);
} else {
  console.log('usage: node src/cli.js jobs');
}
EOF
cat > test/cli.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

test('jobs prints one line per job', () => {
  const out = execFileSync('node', ['src/cli.js', 'jobs'], { encoding: 'utf8' });
  assert.equal(out.trim().split('\n').length, 6);
});
EOF
commit 'cli: jobs command'
