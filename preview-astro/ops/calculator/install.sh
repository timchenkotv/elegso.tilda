#!/bin/sh
# Install the isolated calculator beside the preview. Static publication is a separate step.
set -eu
if ssh -F /home/queen/.ssh/config tilda-sites 'test -e /srv/www/elegso-public/current/revision'; then
    echo 'This historical installer includes the retired preview vhost. The active calculator service is independent of the public domain pair.' >&2
    exit 1
fi
cd "$(dirname "$0")/../../.."
conf_file=$(mktemp)
trap 'rm -f "$conf_file"' EXIT
python3 preview-astro/scripts/preview-routing.py > "$conf_file"
stage=$(ssh -F /home/queen/.ssh/config tilda-sites 'umask 077; mktemp -d /tmp/elegso-calc-preview.XXXXXXXX')
rsync -rt -e 'ssh -F /home/queen/.ssh/config' ops/calc-api/server.py \
    preview-astro/ops/calculator/serve.py preview-astro/ops/calculator/schema.sql preview-astro/ops/calculator/comment-order.sql \
    preview-astro/ops/calculator/elegso-calc-preview.service "tilda-sites:$stage/"
rsync -rt -e 'ssh -F /home/queen/.ssh/config' "$conf_file" "tilda-sites:$stage/site.elegso.ru.conf"
ssh -F /home/queen/.ssh/config tilda-sites sh -s -- "$stage" <<'REMOTE'
set -eu
stage=$1
case "$stage" in /tmp/elegso-calc-preview.????????) ;; *) exit 1 ;; esac
trap 'rm -rf -- "$stage"' EXIT
exec 9>/run/lock/elegso-calc-preview.lock
flock 9
role=elegso_calc_preview
db=elegso_calc_preview
app=/opt/elegso-calc-preview
unit=/etc/systemd/system/elegso-calc-preview.service
conf=/etc/nginx/sites-available/site.elegso.ru.conf
test "$(readlink -f /etc/nginx/sites-enabled/site.elegso.ru.conf)" = "$conf"
test -e "$conf"
# Refuse to install against a different version of the working calculator.
cmp -s "$stage/server.py" /opt/elegso-calc-api/server.py
getent passwd "$role" >/dev/null || useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "$role"
exists=$(runuser -u postgres -- psql -XAtqd postgres -c "SELECT 1 FROM pg_roles WHERE rolname='elegso_calc_preview'")
if [ "$exists" != 1 ]; then runuser -u postgres -- createuser --no-superuser --no-createdb --no-createrole "$role"; fi
exists=$(runuser -u postgres -- psql -XAtqd postgres -c "SELECT 1 FROM pg_database WHERE datname='elegso_calc_preview'")
if [ "$exists" != 1 ]; then runuser -u postgres -- createdb --owner="$role" "$db"; fi
test "$(runuser -u postgres -- psql -XAtqd postgres -c "SELECT pg_get_userbyid(datdba) FROM pg_database WHERE datname='elegso_calc_preview'")" = "$role"
psqlpreview() { runuser -u "$role" -- psql -Xq --set ON_ERROR_STOP=1 --dbname="$db" "$@"; }
test "$(psqlpreview -Atc 'SELECT current_database()')" = "$db"
if [ "$(psqlpreview -Atc "SELECT to_regclass('public.all_balance') IS NULL")" = t ]; then
    psqlpreview --single-transaction -f - < "$stage/schema.sql" >/dev/null
fi
test "$(psqlpreview -Atc 'SELECT (SELECT count(*) FROM indicator_kinds) || chr(47) || (SELECT count(*) FROM indicator_units)')" = 4/5
digest=$(cd "$stage" && sha256sum server.py serve.py schema.sql comment-order.sql | sha256sum | cut -d' ' -f1)
install -d -m 755 "$app/releases/$digest"
if [ -e "$app/installed-schema.sha256" ]; then
    test "$(cut -d' ' -f1 "$app/installed-schema.sha256")" = "$(sha256sum "$stage/schema.sql" | cut -d' ' -f1)"
fi
if ! cmp -s "$stage/comment-order.sql" "$app/current/comment-order.sql"; then
    psqlpreview --single-transaction -f - < "$stage/comment-order.sql"
fi
install -m 644 "$stage/server.py" "$stage/serve.py" "$stage/schema.sql" "$stage/comment-order.sql" "$app/releases/$digest/"
sha256sum "$stage/schema.sql" | cut -d' ' -f1 > "$app/installed-schema.sha256"
previous=$(readlink "$app/current" || true)
changed=no
if [ "$previous" != "releases/$digest" ]; then
    ln -s "releases/$digest" "$app/.current.$$"
    mv -Tf "$app/.current.$$" "$app/current"
    changed=yes
fi
if ! cmp -s "$stage/elegso-calc-preview.service" "$unit"; then
    install -m 644 "$stage/elegso-calc-preview.service" "$unit"
    systemctl daemon-reload
    changed=yes
fi
systemctl enable --quiet elegso-calc-preview.service
if [ "$changed" = yes ]; then systemctl restart elegso-calc-preview.service; else systemctl start elegso-calc-preview.service; fi
if ! curl -fsS --retry 6 --retry-connrefused --retry-delay 1 http://127.0.0.1:8784/health >/dev/null; then
    if [ -n "$previous" ]; then ln -s "$previous" "$app/.rollback.$$"; mv -Tf "$app/.rollback.$$" "$app/current"; systemctl restart elegso-calc-preview.service; fi
    exit 1
fi
if ! cmp -s "$stage/site.elegso.ru.conf" "$conf"; then
    cp -p "$conf" "$stage/previous.conf"
    install -m 644 "$stage/site.elegso.ru.conf" "$conf.new"
    mv "$conf.new" "$conf"
    if ! nginx -t || ! systemctl reload nginx; then
        install -m 644 "$stage/previous.conf" "$conf"
        nginx -t && systemctl reload nginx
        exit 1
    fi
fi
attempt=0
until curl -fsS -H 'Host: site.elegso.ru' http://127.0.0.1/calc_nst/service/health; do
    attempt=$((attempt + 1))
    [ "$attempt" -lt 8 ] || exit 1
    sleep 1
done
printf '\nCalculator preview release %s\n' "$digest"
REMOTE
