# sms-failing-test: shared fixture plus the state the earlier turn left.
. "$(dirname "$0")/../_fixture/node-app.sh"
sed -i.bak 's/const m = merchant.toLowerCase();/const m = merchant;/' src/sms.js && rm src/sms.js.bak
commit 'sms: simplify categorize'
