#!/bin/sh
# Runs unprivileged on WLAB. An unchanged revision and unchanged public symlinks
# require one read-only SSH request, without querying ERP or rebuilding.
set -eu
test "$(hostname -s)" = wlab
runtime=/srv/wlab/runtimes/elegso-public
repo=$runtime/source
export PATH=$runtime/node/bin:$PATH ASTRO_TELEMETRY_DISABLED=1
exec 9>"$runtime/refresh.lock"
flock -n 9 || exit 0
state=$(ssh -o BatchMode=yes -F /home/queen/.ssh/config tilda-sites 'set -eu
git --git-dir=/srv/git/elegso.tilda.git rev-parse refs/heads/main
readlink -f /srv/www/elegso.ru/generated/current
readlink -f /srv/www/elegso.ru/generated-legal/current
cat /srv/www/elegso-public/current/revision /srv/www/elegso-public/current/projections')
wanted=$(printf '%s\n' "$state" | sed -n '1,3p')
current=$(printf '%s\n' "$state" | sed -n '4,6p')
if [ "$wanted" = "$current" ]; then echo 'Public release and published revisions are current.'; exit 0; fi
revision=$(printf '%s\n' "$wanted" | head -1)
printf '%s\n' "$revision" | grep -Eq '^[a-f0-9]{40}$'
git -C "$repo" fetch -q origin main
test "$(git -C "$repo" rev-parse origin/main)" = "$revision" || { echo 'Waiting for matching main on both remotes'; exit 1; }
# Only the dedicated build checkout receives imports. The interactive WLAB
# checkout and the remote databases never receive writes from this service.
git -C "$repo" restore --source=HEAD --worktree -- preview-astro/src/data/published-documents.json preview-astro/src/data/published-practice.json preview-astro/src/data/published-seo.json preview-astro/src/data/published-case-editorial.json
git -C "$repo" checkout -q --detach "$revision"
cd "$repo"
lock=$(sha256sum preview-astro/package-lock.json | cut -d' ' -f1)
if [ ! -d preview-astro/node_modules ] || [ "$(cat "$runtime/deps" 2>/dev/null || :)" != "$lock" ]; then
    npm --prefix preview-astro ci --no-audit --no-fund
    printf '%s\n' "$lock" > "$runtime/deps"
fi
bundle=$(mktemp -d "$runtime/.pair.XXXXXXXX")
trap 'rm -rf -- "$bundle"' EXIT
sh preview-astro/ops/domains/build.sh "$bundle"
sh preview-astro/ops/domains/publish.sh "$bundle"
