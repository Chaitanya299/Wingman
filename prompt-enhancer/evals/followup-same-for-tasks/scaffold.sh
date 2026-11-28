# followup-same-for-tasks: shared fixture plus the state the earlier turn left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> src/jobs.js <<'EOF'

const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// One row per job, for opening in a spreadsheet.
export function exportJobsCsv(jobs) {
  const rows = jobs.map((j) => [j.title, j.company, j.location, j.years].map(csvCell).join(','));
  return ['title,company,location,years', ...rows].join('\n') + '\n';
}
EOF
cat > src/cli.js <<'EOF'
import { writeFileSync } from 'node:fs';
import { loadJobs, searchJobs, exportJobsCsv } from './jobs.js';

const [command] = process.argv.slice(2);
if (command === 'export-jobs') {
  writeFileSync('jobs.csv', exportJobsCsv(searchJobs(loadJobs())));
  console.log('wrote jobs.csv');
} else {
  console.log('usage: node src/cli.js export-jobs');
}
EOF
cat > test/jobs.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportJobsCsv } from '../src/jobs.js';

test('exports jobs as csv with a header', () => {
  const csv = exportJobsCsv([{ title: 'AI Engineer', company: 'Acme', location: 'Remote', years: 1 }]);
  assert.equal(csv, 'title,company,location,years\n"AI Engineer","Acme","Remote","1"\n');
});
EOF
printf 'jobs.csv\n' >> .gitignore
commit 'jobs: csv export'
