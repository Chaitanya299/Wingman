# cold-fix-it: shared fixture plus the state the earlier turn left.
. "$(dirname "$0")/../_fixture/node-app.sh"
sed -i.bak 's/p.views >= p.maxViews/p.views > p.maxViews/' src/pastes.js && rm src/pastes.js.bak
commit 'pastes: tidy view counting'
