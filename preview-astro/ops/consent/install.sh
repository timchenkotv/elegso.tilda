#!/bin/sh
# Install just the preview receipt writer, independently of the main CMS.
set -eu
cd "$(dirname "$0")"
stage=$(ssh -F /home/queen/.ssh/config tilda-sites 'mktemp -d /tmp/elegso-preview-consent.XXXXXXXX')
case "$stage" in /tmp/elegso-preview-consent.????????) ;; *) exit 1 ;; esac
trap 'ssh -F /home/queen/.ssh/config tilda-sites "rm -rf -- $stage"' EXIT
rsync -rt -e 'ssh -F /home/queen/.ssh/config' serve.py elegso-preview-consent.service ../../../ops/seo-admin/privacy_consent.py "tilda-sites:$stage/"
ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" <<'REMOTE'
set -eu
stage=$1
cd "$stage"
exec 9>/run/lock/elegso-preview-consent.lock
flock 9
app=/opt/elegso-preview-consent
unit=/etc/systemd/system/elegso-preview-consent.service
name=elegso-preview-consent.service
version=$(sha256sum serve.py privacy_consent.py elegso-preview-consent.service | sha256sum | cut -d' ' -f1)
install -d -m 755 "$app/releases/$version"
for file in serve.py privacy_consent.py; do install -m 644 "$file" "$app/releases/$version/$file"; done
previous=$(readlink "$app/current" || true)
if [ "$previous" = "releases/$version" ] && cmp -s "$unit" "$name" && systemctl is-active --quiet "$name"; then exit 0; fi
if [ -f "$unit" ]; then cp -p "$unit" previous.service; fi
activate() { ln -s "$1" "$app/.current.$$"; mv -Tf "$app/.current.$$" "$app/current"; }
rollback() {
    status=$?
    trap - EXIT
    if [ -n "$previous" ]; then activate "$previous"; else rm -f "$app/current"; fi
    if [ -f previous.service ]; then
        install -m 644 previous.service "$unit"; systemctl daemon-reload; systemctl restart "$name"
    else
        systemctl disable --now "$name" || true; rm -f "$unit"; systemctl daemon-reload
    fi
    exit "$status"
}
trap rollback EXIT
activate "releases/$version"
install -m 644 "$name" "$unit"
systemctl daemon-reload
systemctl restart "$name"
curl --retry 6 --retry-connrefused --retry-delay 1 -fsS http://127.0.0.1:8785/health
systemctl enable "$name"
trap - EXIT
REMOTE
