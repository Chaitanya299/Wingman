# rw-ref-latest-csv: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> src/jobs.js <<'EOF'

// One row per job, for opening in a spreadsheet.
export function exportJobsCsv(jobs) {
  const rows = jobs.map((j) => [j.title, j.company, j.location].join(','));
  return ['title,company,location', ...rows].join('\n') + '\n';
}
EOF
cat >> src/tasks.js <<'EOF'

// One row per task, for opening in a spreadsheet.
export function exportTasksCsv(tasks) {
  const rows = tasks.map((t) => [t.id, t.title, t.day, t.done].join(','));
  return ['id,title,day,done', ...rows].join('\n') + '\n';
}
EOF
cat > test/export.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportJobsCsv } from '../src/jobs.js';
import { exportTasksCsv } from '../src/tasks.js';

test('jobs csv has a header and one row per job', () => {
  const csv = exportJobsCsv([{ title: 'AI Engineer', company: 'Northwind Labs', location: 'Remote' }]);
  assert.equal(csv.split('\n')[0], 'title,company,location');
  assert.equal(csv.trim().split('\n').length, 2);
});

test('tasks csv has a header and one row per task', () => {
  const csv = exportTasksCsv([{ id: 1, title: 'write tests', day: '2026-11-20', done: false }]);
  assert.equal(csv.split('\n')[0], 'id,title,day,done');
  assert.equal(csv.trim().split('\n').length, 2);
});
EOF
commit 'csv exports for jobs and tasks'
