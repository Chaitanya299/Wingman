# rw-ref-it-failing: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
cat >> test/sms.test.js <<'EOF'

test('tags BigBasket as groceries', () => {
  assert.equal(categorize('BIGBASKET BLR'), 'groceries');
});
EOF
commit 'sms: more tests'
