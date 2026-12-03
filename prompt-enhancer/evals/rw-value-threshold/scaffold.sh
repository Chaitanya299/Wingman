# rw-value-threshold: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> src/tasks.js <<'EOF'

const MAX_OPEN = 20;

// True when the open task list is getting long.
export function tooManyOpen(tasks) {
  return tasks.filter((t) => !t.done).length > MAX_OPEN;
}
EOF
cat > test/open.test.js <<'EOF'
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addTask, tooManyOpen } from '../src/tasks.js';

const open = (n) => Array.from({ length: n }).reduce((ts, _, i) => addTask(ts, `task ${i}`), []);

test('a long open list warns', () => {
  assert.equal(tooManyOpen(open(21)), true);
});

test('a short open list does not warn', () => {
  assert.equal(tooManyOpen(open(3)), false);
});
EOF
commit 'tasks: open-list warning'
