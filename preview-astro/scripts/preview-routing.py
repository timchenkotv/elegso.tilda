"""Build the preview vhost from the production URL inventory and the actual Astro release."""
import json
import re
import sys
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
routes = {"/" + p.parent.relative_to(DIST).as_posix().strip(".") + "/" for p in DIST.rglob("index.html")}
routes.discard("//")
routes.add("/")
moves = json.loads((ROOT / "src/data/route-moves.json").read_text())
legacy = json.loads((ROOT.parent / "ops/nginx/legacy-redirects.json").read_text())
template = (ROOT / "ops/site.elegso.ru.conf").read_text()
rules = {}


def add(pattern, url):
    target = moves.get(url, url)
    if target not in routes and not (DIST / target.lstrip("/")).is_file():
        raise ValueError(f"Redirect {pattern} has no final page {target}")
    if target in moves:
        raise ValueError(f"Redirect chain at {target}")
    if pattern in rules and rules[pattern] != target:
        raise ValueError(f"Ambiguous redirect {pattern}")
    rules[pattern] = target


def pattern(path):
    return re.escape(path).replace(r"\ ", r"\x20")


for old, new in moves.items():
    add(pattern(old.rstrip("/")) + r"(?:/index\.html/?|\.html/?|/?)", new)
for entry in legacy["aliases"]:
    add(pattern(entry["source"].rstrip("/")) + "/?", entry["target"])
for key, prefix, suffix in [
    ("page_ids", "/page", r"(?:\.html)?/?"),
    ("products", "/tproduct/(?:1-|714506532-)", "(?:-[^/]*)?/?"),
]:
    groups = defaultdict(list)
    for entry in legacy[key]:
        groups[moves.get(entry["target"], entry["target"])].append(str(int(entry["id"])))
    for target, ids in groups.items():
        add(prefix + "(?:" + "|".join(ids) + ")" + suffix, target)
for route in sorted(routes - set(moves) - {"/"}):
    # The exact known path without its slash and historic .html spelling both go to the directory.
    add(pattern(route.rstrip("/")) + r"(?:\.html/?)?", route)
add(r"/rss\.xml", "/articles/rss.xml")
add(r"/(?:sitemap_index|sitemap-index|sitemap-feeds|sitemap-feed-944414567261)\.xml", "/sitemap.xml")
for damaged in ("leasing_lawyer", "cancellation_of_the_court_order"):
    add("/" + damaged + "&[^/]*", "/" + damaged + "/")
marker = "    # GENERATED_PUBLIC_REDIRECTS"
if template.count(marker) != 1:
    raise ValueError("Missing redirect insertion point")
moved_indexes = [f'    if ($request_uri ~ "^{pattern(old)}index\\.html(?:\\?|$)") {{ return 301 {new}$is_args$args; }}'
                 for old, new in moves.items()]
clean_index = r'    if ($request_uri ~ "^(/.+)/index\.html(?:\?|$)") { return 301 $1/$is_args$args; }'
locations = moved_indexes + [clean_index] + [f'    location ~ "^{regex}$" {{ return 301 {target}$is_args$args; }}' for regex, target in rules.items()]
print(("\n".join(locations)+"\n") if "--locations" in sys.argv else template.replace(marker, "\n".join(locations)), end="")
