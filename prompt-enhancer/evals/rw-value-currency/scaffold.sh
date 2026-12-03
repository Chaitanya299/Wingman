# rw-value-currency: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat > src/money.js <<'EOF'
// Formats an amount in cents for the budget summary.
export function formatMoney(cents) {
  return (cents / 100).toFixed(2);
}
EOF
cat > src/summary.js <<'EOF'
import { formatMoney } from './money.js';

// One line per category for the budget summary.
export function summaryLines(totals) {
  return Object.entries(totals).map(([category, cents]) => `${category}: ${formatMoney(cents)}`);
}
EOF
cat > test/money.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney } from '../src/money.js';
import { summaryLines } from '../src/summary.js';

test('formats cents with two decimals', () => {
  assert.equal(formatMoney(1250), '12.50');
});

test('one summary line per category', () => {
  assert.deepEqual(summaryLines({ food: 1250 }), ['food: 12.50']);
});
EOF
commit 'budget summary'
