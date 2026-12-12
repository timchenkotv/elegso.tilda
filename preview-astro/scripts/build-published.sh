#!/bin/sh
# WLAB preview build. Read one immutable release of the public projection.
set -eu
cd "$(dirname "$0")/.."
projection=$(ssh -o BatchMode=yes tilda-sites 'readlink -f /srv/www/elegso.ru/generated/current')
printf '%s\n' "$projection" | grep -Eq '^/srv/www/elegso\.ru/generated/releases/[[:alnum:]_-]+$'
snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
rsync -rt --include='/cases/' --include='/cases/index.html' --include='/cases/carousel.json' --include='/cases/*/' \
    --include='/cases/*/index.html' --exclude='*' "tilda-sites:$projection/" "$snapshot/"
npm run refresh:cases -- "$snapshot"
legal=$(ssh -o BatchMode=yes tilda-sites 'readlink -f /srv/www/elegso.ru/generated-legal/current')
printf '%s\n' "$legal" | grep -Eq '^/srv/www/elegso\.ru/generated-legal/releases/[[:alnum:]_-]+$'
rsync -rt --include='*/' --include=index.html --exclude='*' "tilda-sites:$legal/www/" "$snapshot/legal/"
rsync -rt "tilda-sites:$legal/privacy-config.json" "$snapshot/privacy-config.json"
export ELEGSO_PUBLISHED_PRIVACY_CONFIG="$snapshot/privacy-config.json"
python3 scripts/read-published-documents.py "$snapshot/legal"
python3 scripts/published_seo.py "$snapshot" "$snapshot/legal"
npm run build
npm run verify
