# rw-value-separator: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> src/jobs.js <<'EOF'

// One row per job, for opening in a spreadsheet.
export function exportJobsCsv(jobs) {
  const rows = jobs.map((j) => [j.title, j.company, j.location].join(','));
  return [['title', 'company', 'location'].join(','), ...rows].join('\n') + '\n';
}
EOF
cat > test/export.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportJobsCsv } from '../src/jobs.js';

test('jobs csv has a header and one row per job', () => {
  const csv = exportJobsCsv([{ title: 'AI Engineer', company: 'Northwind Labs', location: 'Remote' }]);
  assert.equal(csv, 'title,company,location\nAI Engineer,Northwind Labs,Remote\n');
});
EOF
commit 'jobs csv export'
