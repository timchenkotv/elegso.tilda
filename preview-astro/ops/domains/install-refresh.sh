#!/bin/sh
# Install the WLAB-only source checkout and existing trusted Node distribution.
set -eu
test "$(hostname -s)" = wlab
project=$(CDPATH='' cd "$(dirname "$0")/../../.." && pwd)
runtime=/srv/wlab/runtimes/elegso-public
node_binary=$(command -v node)
test "$("$node_binary" -p 'Number(process.versions.node.split(".")[0]) >= 22')" = true
sudo -n install -d -o queen -g queen -m 750 "$runtime"
install -d -m 750 "$runtime/node/bin"
install -m 755 "$node_binary" "$runtime/node/bin/node"
export PATH=$runtime/node/bin:$PATH
if [ ! -d "$runtime/source/.git" ]; then
    git clone --no-hardlinks --no-checkout "$project" "$runtime/source"
    git -C "$runtime/source" remote set-url origin "$(git -C "$project" remote get-url origin)"
fi
git -C "$runtime/source" fetch -q origin main
git -C "$runtime/source" checkout -q --detach origin/main
if [ ! -d "$runtime/source/preview-astro/node_modules" ]; then
    cp -a "$project/preview-astro/node_modules" "$runtime/source/preview-astro/node_modules"
    sha256sum "$runtime/source/preview-astro/package-lock.json" | cut -d' ' -f1 > "$runtime/deps"
fi
units="$HOME/.config/systemd/user"
install -d -m 755 "$units"
for name in elegso-public-refresh.service elegso-public-refresh.timer; do
    install -m 644 "$project/preview-astro/ops/domains/$name" "$units/$name"
done
systemctl --user daemon-reload
systemctl --user enable --now elegso-public-refresh.timer
systemctl --user start elegso-public-refresh.service
