# followup-quarter: shared fixture plus the state the earlier turn left.
. "$(dirname "$0")/../_fixture/node-app.sh"
sed -i.bak 's/Free this September, usually reply the same day/Available for Q3, usually reply the same day/' site/index.html && rm site/index.html.bak
commit 'copy: available for q3'
