#!/bin/sh
# WLAB preview build. Read one immutable release of the public projection.
set -eu
cd "$(dirname "$0")/.."
projection=$(ssh -o BatchMode=yes tilda-sites 'readlink -f /srv/www/elegso.ru/generated/current')
printf '%s\n' "$projection" | grep -Eq '^/srv/www/elegso\.ru/generated/releases/[[:alnum:]_-]+$'
snapshot=$(mktemp -d)
trap 'rm -rf -- "$snapshot"' EXIT
rsync -rt --include='/cases/' --include='/cases/carousel.json' --include='/cases/*/' \
    --include='/cases/*/index.html' --exclude='*' "tilda-sites:$projection/" "$snapshot/"
npm run refresh:cases -- "$snapshot"
npm run build
npm run verify
