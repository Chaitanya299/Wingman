# rw-ref-latest-boundary: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat > src/budget.js <<'EOF'
// Spending checks for the monthly budget (amounts in paise).
export function overBudget(spent, limit) {
  return spent > limit;
}

export function nearBudget(spent, limit) {
  return spent > 0.9 * limit;
}
EOF
cat > test/budget.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overBudget, nearBudget } from '../src/budget.js';

test('over budget above the limit', () => {
  assert.equal(overBudget(110, 100), true);
  assert.equal(overBudget(50, 100), false);
});

test('near budget close to the limit', () => {
  assert.equal(nearBudget(95, 100), true);
  assert.equal(nearBudget(50, 100), false);
});
EOF
commit 'budget checks'
