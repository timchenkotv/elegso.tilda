#!/bin/sh
set -eu
cd "$(dirname "$0")"
ssh -F /home/queen/.ssh/config tilda-sites 'set -eu
hooks=/srv/git/elegso.tilda.git/hooks
stage=$(mktemp "$hooks/.web-receive.XXXXXXXX")
trap '\''rm -f -- "$stage"'\'' EXIT
cat > "$stage"
sh -n "$stage"
exec 9>/srv/www/elegso.ru/.deploy.lock
flock 9
if cmp -s "$stage" "$hooks/post-receive"; then test -x "$hooks/post-receive.classic"; exit 0; fi
test "$(sha256sum "$hooks/post-receive" | cut -d" " -f1)" = 347d7063820ebd690d8685e5411ca2b3d5d2c9c33a44132febb7fe0275271e25
if [ -e "$hooks/post-receive.classic" ]; then cmp "$hooks/post-receive" "$hooks/post-receive.classic"; else cp -p "$hooks/post-receive" "$hooks/post-receive.classic"; fi
chown --reference="$hooks/post-receive" "$stage"
chmod --reference="$hooks/post-receive" "$stage"
mv -Tf "$stage" "$hooks/post-receive"' < post-receive
