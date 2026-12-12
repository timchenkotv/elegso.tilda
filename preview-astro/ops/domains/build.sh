#!/bin/sh
# Build the indexed Astro site and the analytics-free reference site on WLAB.
set -eu
test "$(hostname -s)" = wlab
out=$(realpath -e "$1")
test ! -e "$out/astro"
repo=$(CDPATH='' cd "$(dirname "$0")/../../.." && pwd)
cd "$repo"
ssh -F /home/queen/.ssh/config tilda-sites 'readlink -f /srv/www/elegso.ru/generated/current; readlink -f /srv/www/elegso.ru/generated-legal/current' > "$out/projections"
cases=$(sed -n '1p' "$out/projections")
legal=$(sed -n '2p' "$out/projections")
printf '%s\n' "$cases" | grep -Eq '^/srv/www/elegso\.ru/generated/releases/[[:alnum:]_-]+$'
printf '%s\n' "$legal" | grep -Eq '^/srv/www/elegso\.ru/generated-legal/releases/[[:alnum:]_-]+$'
snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
rsync -rt -e 'ssh -F /home/queen/.ssh/config' --include='/sitemap.xml' --include='/cases/' --include='/cases/*.json' --include='/cases/index.html' --include='/cases/*/' --include='/cases/*/index.html' --exclude='*' "tilda-sites:$cases/" "$snapshot/"
rsync -rt -e 'ssh -F /home/queen/.ssh/config' --include='*/' --include=index.html --exclude='*' "tilda-sites:$legal/www/" "$snapshot/legal/"
# The immutable snapshot can contain a privacy edition different from the Git seed.
rsync -rt -e 'ssh -F /home/queen/.ssh/config' "tilda-sites:$legal/privacy-config.json" "$snapshot/privacy-config.json"
export ELEGSO_SITE_ORIGIN=https://elegso.ru ASTRO_TELEMETRY_DISABLED=1
export ELEGSO_PUBLISHED_PRIVACY_CONFIG="$snapshot/privacy-config.json"
python3 preview-astro/scripts/read-published-practice.py "$snapshot"
python3 preview-astro/scripts/read-published-documents.py "$snapshot/legal"
python3 preview-astro/scripts/published_seo.py "$snapshot" "$snapshot/legal"
npm --prefix preview-astro run build
python3 preview-astro/scripts/verify-preview.py
python3 preview-astro/scripts/preview-routing.py --locations > "$out/astro-redirects.conf"
cp -a preview-astro/dist "$out/astro"
python3 preview-astro/ops/domains/build-legacy.py www "$snapshot" "$out/legacy"
python3 preview-astro/ops/domains/verify.py "$out"
git rev-parse HEAD > "$out/revision"
