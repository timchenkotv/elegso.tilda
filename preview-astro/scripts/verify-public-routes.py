"""Check the HTTPS preview against the live public sitemap and the archived URL inventory."""
import concurrent.futures
import hashlib
import json
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from xml.etree import ElementTree

from published_seo import SearchHead

PROJECT = Path(__file__).resolve().parents[1]
PREVIEW = "https://site.elegso.ru"
MAIN = "https://elegso.ru"
TRACKING = "?utm_source=qa&yclid=42"


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def request(url, method="GET", noindex=True):
    encoded = quote(url, safe=":/?&=+%")
    req = Request(encoded, method=method, headers={"User-Agent": "ELEGSO-Migration-Check/1.0", "Accept-Encoding": "identity"})
    try:
        response = build_opener(NoRedirect).open(req, timeout=15)
    except HTTPError as error:
        response = error
    with response:
        if noindex:
            assert "noindex" in response.headers.get("X-Robots-Tag", "").lower(), f"{url} missing HTTP noindex"
        return response.status, response.headers, response.read()


def sitemap(origin):
    status, _, raw = request(origin + "/sitemap.xml", noindex=origin == PREVIEW)
    assert status == 200, f"{origin} sitemap HTTP {status}"
    urls = [item.text for item in ElementTree.fromstring(raw).iterfind(".//{*}loc")]
    assert urls and len(set(urls)) == len(urls) and all(url.startswith(origin + "/") for url in urls)
    return {urlsplit(url).path for url in urls}


def build_redirects(moves, legacy):
    redirects = {}
    def add(old, destination):
        final = moves.get(destination, destination)
        assert old not in redirects or redirects[old] == final, old
        redirects[old] = final
    for old, new in moves.items():
        for path in (old, old[:-1], old+"index.html", old[:-1]+".html"):
            add(path, new)
    for row in legacy["aliases"]:
        old = row["source"].rstrip("/")
        for path in [old, old + "/"]:
            add(path, row["target"])
    for row in legacy["page_ids"]:
        for spelling in ("", "/", ".html", ".html/"):
            add("/page"+row["id"]+spelling, row["target"])
    for row in legacy["products"]:
        for prefix in ("1-", "714506532-"):
            for spelling in ("", "/", "-"+row["slug"], "-"+row["slug"]+"/"):
                add("/tproduct/"+prefix+row["id"]+spelling, row["target"])
    for alias in ("sitemap_index", "sitemap-index", "sitemap-feeds", "sitemap-feed-944414567261"):
        add("/"+alias+".xml", "/sitemap.xml")
    add("/rss.xml", "/articles/rss.xml")
    for path in ("leasing_lawyer", "cancellation_of_the_court_order"):
        add("/"+path+"&yclid=42", "/"+path+"/")
    add("/index.html", "/")
    return redirects


def main():
    moves = json.loads((PROJECT / "src/data/route-moves.json").read_text())
    legacy = json.loads((PROJECT.parent / "ops/nginx/legacy-redirects.json").read_text())
    originals = sitemap(MAIN)
    canonical = sitemap(PREVIEW)
    assert {moves.get(path, path) for path in originals} <= canonical
    redirects = build_redirects(moves, legacy)

    def redirect(pair):
        path, target = pair
        status, headers, _ = request(PREVIEW + path + TRACKING, "HEAD")
        location = urljoin(PREVIEW + "/", headers.get("Location", ""))
        assert status == 301 and location == PREVIEW + target + TRACKING, f"{path}: HTTP {status} -> {location}"

    def content(path):
        file = PROJECT / "dist" / path.strip("/")
        if file.is_dir():
            file = file / "index.html"
        status, _, raw = request(PREVIEW + path)
        assert status == 200 and hashlib.sha256(raw).digest() == hashlib.sha256(file.read_bytes()).digest(), path

    def metadata(path):
        status, _, raw = request(MAIN + path, noindex=False)
        assert status == 200, f"{path}: source HTTP {status}"
        source_head = SearchHead(raw.decode())
        final = moves.get(path, path)
        candidate = SearchHead((PROJECT / "dist" / final.strip("/") / "index.html").read_text())
        assert (source_head.title, source_head.meta["description"]) == (candidate.title, candidate.meta["description"]), path

    def pdf(path):
        status, headers, _ = request(PREVIEW + path, "HEAD")
        assert status == 200 and "application/pdf" in headers.get_content_type(), path

    cases = json.loads((PROJECT / "src/data/published-practice.json").read_text())
    materials = {m["url"] for item in cases for m in item["materials"]}
    pages = {"/"+f.relative_to(PROJECT / "dist").as_posix().removesuffix("index.html") for f in (PROJECT / "dist").rglob("*.html")}
    images = {url for c in cases if c.get("illustration") for url in (c["illustration"]["full"],c["illustration"]["src"])}
    def image(path):
        status, headers, _ = request(PREVIEW + path, "HEAD")
        assert status == 200 and headers.get_content_type().startswith("image/"), path

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
        for fn, items in [(redirect, redirects.items()), (content, (pages - {"/404.html"}) | set(redirects.values()) | {"/robots.txt", "/articles/announcements.xml"}), (metadata, originals), (pdf, materials), (image, images)]:
            list(pool.map(fn, items))
    status, _, missing = request(PREVIEW + "/elegso-route-check-missing/")
    assert status == 404 and missing == (PROJECT / "dist/404.html").read_bytes()
    assert request(PREVIEW + "/calc_nst/service/health")[0] == 200
    for path in ("/cases/carousel.json", "/cases/search-index.json", "/api/getfeed/"):
        status, headers, data = request(PREVIEW + path)
        assert status == 200 and headers.get_content_type() == "application/json", path
        assert json.loads(data) == json.loads(request(MAIN + path, noindex=False)[2]), path
    for path in ("/api/calc/health", "/calculator-data/health"):
        assert request(PREVIEW + path)[0] == 200, path
    assert request(PREVIEW + "/assets/legal-privacy-config.js")[2] == request(MAIN + "/assets/legal-privacy-config.js", noindex=False)[2]
    moved = len(originals.intersection(moves))
    print(f"{len(originals)} original URLs and search metadata matched: {len(originals)-moved} unchanged paths, {moved} permanent moves")
    print(f"{len(canonical)} canonical sitemap URLs, {len(redirects)} direct permanent redirects including tracking, {len(materials)} published PDFs, {len(images)} illustrations, feeds, privacy settings, HTTP 404 and preview calculator verified")


if __name__ == "__main__":
    main()
