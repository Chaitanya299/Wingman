# rw-test-fix-and-show: shared fixture plus the state the earlier work left.
. "$(dirname "$0")/../_fixture/node-app.sh"
sed -i.bak 's/if (p.views >= p.maxViews) pastes.delete(id);/if (p.views > p.maxViews) pastes.delete(id);/' src/pastes.js
rm src/pastes.js.bak
grep -q 'p.views > p.maxViews' src/pastes.js
commit 'pastes: view counting'
