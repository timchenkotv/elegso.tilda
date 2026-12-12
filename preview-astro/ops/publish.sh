#!/bin/sh
# Atomically publish only the Astro dist/ tree to the isolated preview vhost.
set -eu
project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
dist=$project/dist
test -f "$dist/leasing_lawyer/index.html"
test -f "$dist/robots.txt"
python3 "$project/scripts/verify-preview.py"
if [ -n "$(find "$dist" -type l -print -quit)" ]; then
    echo 'Refusing a preview build containing symbolic links.' >&2
    exit 1
fi
digest=$(cd "$dist" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | cut -d' ' -f1)
root=/srv/www/site.elegso.ru
stage=$(ssh -F /home/queen/.ssh/config tilda-sites "mktemp -d $root/releases/.upload.XXXXXXXX")
cleanup() {
    ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" <<'REMOTE'
case "$1" in
    /srv/www/site.elegso.ru/releases/.upload.????????) rm -rf -- "$1" ;;
esac
REMOTE
}
trap cleanup EXIT
rsync -rt --chmod=D755,F644 -e 'ssh -F /home/queen/.ssh/config' "$dist/" "tilda-sites:$stage/"
ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" "$digest" <<'REMOTE'
set -eu
root=/srv/www/site.elegso.ru
stage=$1
digest=$2
case "$stage" in "$root/releases/.upload."????????) ;; *) exit 1 ;; esac
exec 9>"$root/.publish.lock"
flock 9
remote_digest=$(cd "$stage" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | cut -d' ' -f1)
test "$remote_digest" = "$digest"
chmod 755 "$stage"
if [ -d "$root/releases/$digest" ]; then
    rm -r -- "$stage"
else
    mv -- "$stage" "$root/releases/$digest"
fi
candidate="$root/.current.$$"
ln -s "releases/$digest" "$candidate"
mv -Tf "$candidate" "$root/current"
printf 'Preview release %s\n' "$digest"
REMOTE
