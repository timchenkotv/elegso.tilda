#!/bin/sh
# Stage both WLAB-built sites and switch one shared pointer on the origin.
set -eu
dir=$(realpath "$1")
project=$(CDPATH='' cd "$(dirname "$0")/../../.." && pwd)
revision=$(cat "$dir/revision")
test "$(git -C "$project" rev-parse HEAD)" = "$revision"
# This release changes public files and virtual hosts only. The VM Git hook,
# backend version, databases and both publication services remain independent.
backend=$(ssh -F /home/queen/.ssh/config tilda-sites 'git --git-dir=/srv/git/elegso.tilda.git rev-parse refs/heads/main')
git -C "$project" cat-file -e "$backend^{commit}"
# Astro bundles this shared browser asset with a content hash. The reference
# build substitutes its own local notice. Its browser tests are not deployed to the VM.
git -C "$project" diff --quiet "$backend" "$revision" -- . ':(exclude)preview-astro/**' ':(exclude)ops/nginx/elegso.conf' ':(exclude)www/assets/site-privacy.js' ':(exclude)tests/privacy-analytics.test.mjs' || {
    echo 'The selected frontend requires separate backend changes.' >&2; exit 1;
}
python3 "$project/preview-astro/ops/domains/verify.py" "$dir"
root=/srv/www/elegso-public
stage=$(ssh -F /home/queen/.ssh/config tilda-sites "install -d -m 755 $root/releases; mktemp -d $root/releases/.incoming.XXXXXXXX")
case "$stage" in "$root/releases/.incoming."????????) ;; *) exit 1 ;; esac
trap 'ssh -F /home/queen/.ssh/config tilda-sites "rm -rf -- $stage"' EXIT
previous=$(ssh -F /home/queen/.ssh/config tilda-sites "readlink $root/current || :")
rsync -rpt --chmod=D755,F644 -e 'ssh -F /home/queen/.ssh/config' "$dir/" "tilda-sites:$stage/site/"
rsync -rt -e 'ssh -F /home/queen/.ssh/config' "$project/ops/nginx/elegso.conf" "$project/preview-astro/ops/domains/legacy-routing.conf" "tilda-sites:$stage/"
digest=$(cd "$dir" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" "$digest" "${previous:-none}" "$backend" <<'REMOTE'
set -eu
root=/srv/www/elegso-public
stage=$1
digest=$2
previous=$3
if [ "$previous" = none ]; then previous=; fi
backend=$4
main=/etc/nginx/sites-available/elegso.conf
ref=/etc/nginx/sites-available/site.elegso.ru.conf
exec 9>"$root/.publish.lock"
flock 9
exec 8>/srv/www/elegso.ru/.deploy.lock
flock 8
test "$(readlink "$root/current" || :)" = "$previous"
test "$(git --git-dir=/srv/git/elegso.tilda.git rev-parse refs/heads/main)" = "$backend"
test "$(readlink -f /etc/nginx/sites-enabled/elegso.conf)" = "$main"
test "$(readlink -f /etc/nginx/sites-enabled/site.elegso.ru.conf)" = "$ref"
test "$(cd "$stage/site" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)" = "$digest"
test "$(sed -n '1p' "$stage/site/projections")" = "$(readlink -f /srv/www/elegso.ru/generated/current)"
test "$(sed -n '2p' "$stage/site/projections")" = "$(readlink -f /srv/www/elegso.ru/generated-legal/current)"
# Hardlinks to public files survive the ERP publisher's retention schedule.
# Build the asset set outside of the upload manifest, without following symlinks.
python3 - "$stage/site" <<'PY'
import os,re,sys
from pathlib import Path
release=Path(sys.argv[1])
src=Path((release/'projections').read_text().splitlines()[0])
dst=release/'case-assets'
files={'cases/search-index.json','cases/carousel.json'}
for page in (release/'astro/cases').glob('*/index.html'):
    files.update(a[1:] for a in re.findall(r'(?:href|src)="(/cases/[a-z0-9-]+/(?:materials/[a-zA-Z0-9_-]+\.pdf|illustration-[a-f0-9]{64}\.(?:webp|png|jpe?g)))"',page.read_text()))
for name in files:
    f=src/name
    assert f.resolve().is_relative_to(src) and f.is_file() and f.stat().st_size > 0,name
    o=dst/name
    o.parent.mkdir(parents=True,exist_ok=True)
    os.link(f,o)
print(f'Pinned {len(files)} public ERP resources')
PY
if [ ! -d "$root/releases/$digest" ]; then
    chmod 755 "$stage/site"
    mv "$stage/site" "$root/releases/$digest"
fi
new=releases/$digest
cp -p "$main" "$stage/main.before"
cp -p "$ref" "$stage/reference.before"
older=$(readlink "$root/previous" || :)
changed=0
if ! cmp -s "$main" "$stage/elegso.conf" || ! cmp -s "$ref" "$stage/legacy-routing.conf"; then changed=1; fi
link_to() { ln -s "$2" "$1.tmp.$$"; mv -Tf "$1.tmp.$$" "$1"; }
install_conf() { install -m 644 "$1" "$2.tmp.$$"; mv -Tf "$2.tmp.$$" "$2"; }
restore_link() { if [ -n "$2" ]; then link_to "$1" "$2"; else rm -f "$1"; fi; }
rollback() {
    code=$?
    trap - EXIT
    restore_link "$root/current" "$previous"
    restore_link "$root/previous" "$older"
    if [ "$changed" = 1 ]; then
        install_conf "$stage/main.before" "$main"
        install_conf "$stage/reference.before" "$ref"
    fi
    nginx -t && systemctl reload nginx
    exit "$code"
}
trap rollback EXIT
if [ -n "$previous" ] && [ "$previous" != "$new" ]; then link_to "$root/previous" "$previous"; fi
link_to "$root/current" "$new"
if [ "$changed" = 1 ]; then
    install_conf "$stage/elegso.conf" "$main"
    install_conf "$stage/legacy-routing.conf" "$ref"
fi
# Routing includes the current inventory, so reload even if only the release changed.
nginx -t
systemctl reload nginx
check(){
    domain=$1; version=$2
    curl -fsS -H "Host: $domain" -H 'X-Forwarded-Proto: https' http://127.0.0.1/ -o "$stage/probe-$version"
    cmp -s "$stage/probe-$version" "$root/current/$version/index.html" || return 1
    curl -fsS -H "Host: $domain" -H 'X-Forwarded-Proto: https' http://127.0.0.1/calc_nst/service/health >/dev/null || return 1
    test "$(curl -sS -o /dev/null -w '%{http_code}' -H "Host: $domain" -H 'X-Forwarded-Proto: https' -H "Origin: https://$domain" -H 'Content-Type: application/json' --data '{}' http://127.0.0.1/api/privacy/consent)" = 400
}
ok=0
for n in 1 2 3 4 5; do
    if check elegso.ru astro && check site.elegso.ru legacy &&
       test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' -H 'Host: elegso.ru' 'http://127.0.0.1/contacts/?from=check')" = '308 https://elegso.ru/contacts/?from=check' &&
       test "$(curl -sS --max-time 8 -o /dev/null -w '%{http_code}' https://elegso.ru/contacts/)" = 200; then ok=1; break; fi
    sleep 1
done
test "$ok" = 1
test "$(curl -s -o /dev/null -w '%{http_code}' -H 'Host: elegso.ru' -H 'X-Forwarded-Proto: https' http://127.0.0.1/admin/)" = 401
trap - EXIT
# Retain the current and rollback release, plus the latest three other releases.
python3 - "$root" <<'PY'
import re,sys,shutil
from pathlib import Path
root=Path(sys.argv[1]);keep={(root/n).resolve() for n in ('current','previous')}
versions=sorted((p for p in (root/'releases').iterdir() if p.is_dir() and not p.is_symlink() and re.fullmatch('[a-f0-9]{64}',p.name)),key=lambda p:p.stat().st_mtime,reverse=True)
for v in versions[5:]:
    if v not in keep: shutil.rmtree(v)
PY
printf 'Active public pair %s\n' "$digest"
REMOTE
