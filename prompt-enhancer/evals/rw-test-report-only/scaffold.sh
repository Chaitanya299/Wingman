# rw-test-report-only: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> src/report.js <<'EOF'

// Counts findings per severity for the report header.
export function countBySeverity(findings) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const f of findings.slice(1)) counts[f.severity] += 1;
  return counts;
}
EOF
cat >> test/report.test.js <<'EOF'

test('counts findings by severity', () => {
  const counts = countBySeverity([{ severity: 'high' }, { severity: 'low' }]);
  assert.deepEqual(counts, { high: 1, medium: 0, low: 1 });
});
EOF
sed -i.bak "s/import { buildReport } from '..\/src\/report.js';/import { buildReport, countBySeverity } from '..\/src\/report.js';/" test/report.test.js
rm test/report.test.js.bak
grep -q 'buildReport, countBySeverity' test/report.test.js
commit 'report: severity counts'
