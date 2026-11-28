# followup-skipped-types: shared fixture plus the state the earlier turn left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat > src/report.js <<'EOF'
// Builds the markdown summary for a code-review run.
const SKIP_EXT = ['.png', '.jpg', '.lock', '.min.js', '.pdf'];
const MAX_BYTES = 200_000;

export function shouldReview(file) {
  return !SKIP_EXT.some((ext) => file.path.endsWith(ext)) && file.bytes <= MAX_BYTES;
}

export function buildReport(files, findings) {
  const reviewed = files.filter(shouldReview);
  const skipped = files.length - reviewed.length;
  const lines = ['# Review report', '', `Skipped ${skipped} of ${files.length} files.`, `Reviewed ${reviewed.length} files.`, ''];
  for (const f of findings) lines.push(`- **${f.severity}** ${f.path}: ${f.message}`);
  return lines.join('\n');
}
EOF
cat >> test/report.test.js <<'EOF'

test('report shows the skipped count at the top', () => {
  const files = [{ path: 'a.js', bytes: 10 }, { path: 'logo.png', bytes: 10 }];
  assert.match(buildReport(files, []).split('\n')[2], /Skipped 1 of 2 files/);
});
EOF
commit 'report: skipped count at the top'
