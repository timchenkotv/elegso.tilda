#!/bin/sh
# Publish the static tree and routing for the isolated Astro host under one lock.
set -eu
if ssh -F /home/queen/.ssh/config tilda-sites 'test -e /srv/www/elegso-public/current/revision'; then
    echo 'The public domains use ops/domains/build.sh and ops/domains/publish.sh.' >&2
    exit 1
fi
project=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
dist=$project/dist
test -f "$dist/index.html"
test -f "$dist/leasing_lawyer/index.html"
test -f "$dist/robots.txt"
python3 "$project/scripts/verify-preview.py"
if [ -n "$(find "$dist" -type l -print -quit)" ]; then
    echo 'Refusing a preview build containing symbolic links.' >&2
    exit 1
fi
local_conf=$(mktemp)
stage=
cleanup() {
    rm -f -- "$local_conf"
    if [ -n "$stage" ]; then
        ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" <<'REMOTE'
case "$1" in /srv/www/site.elegso.ru/releases/.upload.????????) rm -rf -- "$1" ;; esac
REMOTE
    fi
}
trap cleanup EXIT
python3 "$project/scripts/preview-routing.py" > "$local_conf"
digest=$(cd "$dist" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | cut -d' ' -f1)
root=/srv/www/site.elegso.ru
previous=$(ssh -F /home/queen/.ssh/config tilda-sites "readlink $root/current")
stage=$(ssh -F /home/queen/.ssh/config tilda-sites "umask 077; mktemp -d $root/releases/.upload.XXXXXXXX")
rsync -rt --chmod=D755,F644 -e 'ssh -F /home/queen/.ssh/config' "$dist/" "tilda-sites:$stage/site/"
rsync -rt -e 'ssh -F /home/queen/.ssh/config' "$local_conf" "tilda-sites:$stage/candidate.conf"
ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" "$digest" "$previous" <<'REMOTE'
set -eu
root=/srv/www/site.elegso.ru
stage=$1
digest=$2
previous=$3
case "$stage" in "$root/releases/.upload."????????) ;; *) exit 1 ;; esac
exec 9>"$root/.publish.lock"
flock 9
test "$(readlink "$root/current")" = "$previous"
curl -fsS http://127.0.0.1:8785/health >/dev/null
conf=/etc/nginx/sites-available/site.elegso.ru.conf
test "$(readlink -f /etc/nginx/sites-enabled/site.elegso.ru.conf)" = "$conf"
remote_digest=$(cd "$stage/site" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum | sha256sum | cut -d' ' -f1)
test "$remote_digest" = "$digest"
python3 - "$stage/site" <<'PYTHON'
import re, sys
from pathlib import Path
root = Path(sys.argv[1])
projection = Path("/srv/www/elegso.ru/generated/current").resolve(strict=True)
hrefs = {href for page in (root / "cases").glob("*/index.html")
         for href in re.findall(r'href="(/cases/[^"]+/materials/[^"]+)"', page.read_text())}
for href in hrefs:
    assert re.fullmatch(r"/cases/[a-z0-9-]+/materials/[a-zA-Z0-9_-]+\.pdf", href), href
    with (projection / href[1:]).open("rb") as stream:
        assert stream.read(5) == b"%PDF-", href
images = {url for page in (root / "cases").glob("*/index.html")
          for url in re.findall(r'(?:href|src)="(/cases/[^"]+/illustration-[^"]+)"', page.read_text())}
for url in images:
    assert re.fullmatch(r"/cases/[a-z0-9-]+/illustration-[a-f0-9]{64}\.(?:webp|png|jpe?g)", url), url
    assert (projection / url[1:]).stat().st_size > 12, url
print(f"Verified {len(hrefs)} public documents and {len(images)} case images")
PYTHON
if [ ! -d "$root/releases/$digest" ]; then
    chmod 755 "$stage/site"
    mv -- "$stage/site" "$root/releases/$digest"
fi
expected=$(sha256sum "$root/releases/$digest/index.html" | cut -d' ' -f1)
changed_conf=0
switched=0
activate() {
    ln -s "$1" "$root/.current.$$"
    mv -Tf "$root/.current.$$" "$root/current"
}
install_conf() {
    install -m 644 "$1" "$conf.new"
    mv -f "$conf.new" "$conf"
}
rollback() {
    status=$?
    trap - EXIT
    if [ "$switched" = 1 ]; then activate "$previous"; fi
    if [ "$changed_conf" = 1 ]; then
        install_conf "$stage/previous.conf"
        nginx -t && systemctl reload nginx
    fi
    exit "$status"
}
trap rollback EXIT
if ! cmp -s "$stage/candidate.conf" "$conf"; then
    cp -p "$conf" "$stage/previous.conf"
    changed_conf=1
    install_conf "$stage/candidate.conf"
    nginx -t
fi
activate "releases/$digest"
switched=1
if [ "$changed_conf" = 1 ]; then systemctl reload nginx; fi
for attempt in 1 2 3 4 5 6 7 8; do
    if curl -fsS -H 'Host: site.elegso.ru' http://127.0.0.1/ -o "$stage/home" &&
       test "$(sha256sum "$stage/home" | cut -d' ' -f1)" = "$expected" &&
       curl -fsS -H 'Host: site.elegso.ru' http://127.0.0.1/calc_nst/service/health > /dev/null &&
       test "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Host: site.elegso.ru' -H 'Origin: https://site.elegso.ru' -H 'Content-Type: application/json' --data '{}' http://127.0.0.1/api/privacy/consent)" = 400; then
        trap - EXIT
        printf 'Preview release %s\n' "$digest"
        exit 0
    fi
    sleep 1
done
echo 'Preview health check failed, restoring its previous release and routing.' >&2
exit 1
REMOTE
