"""Check the static preview as a crawler would, including every in-page link."""
import json
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
ORIGIN = "https://site.elegso.ru"
HUB = "/leasing_lawyer/"


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.ids, self.links, self.images, self.sources = set(), [], [], []
        self.strong_text, self.in_strong = [], False
        self.robots, self.h1 = "", 0
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if attrs.get("id"):
            assert attrs["id"] not in self.ids, f"Duplicate id {attrs['id']}"
            self.ids.add(attrs["id"])
        if tag == "meta" and attrs.get("name") == "robots":
            self.robots = attrs.get("content", "")
        if tag == "strong":
            self.in_strong = True
        if tag == "h1":
            self.h1 += 1
        if tag in ("a", "link") and attrs.get("href"):
            self.links.append(attrs["href"])
        if tag in ("script", "img", "source") and attrs.get("src"):
            self.sources.append(attrs["src"])
        if tag == "img":
            assert "alt" in attrs, "Image requires alt"
            self.images.append(attrs)
        if tag in ("img", "source") and attrs.get("srcset"):
            self.sources.extend(item.strip().split()[0] for item in attrs["srcset"].split(",") if item.strip())


    def handle_endtag(self, tag):
        if tag == "strong":
            self.in_strong = False

    def handle_data(self, data):
        if self.in_strong:
            self.strong_text.append(data.strip())


def check():
    pages = {}
    for file in sorted(DIST.rglob("*.html")):
        route = "/" + file.relative_to(DIST).as_posix().removesuffix("index.html")
        try:
            page = Page(file.read_text())
            assert "noindex" in page.robots and "nofollow" in page.robots, "Missing robots directive"
            if route != "/":
                assert page.h1 == 1, "Page must have one main heading"
                assert "/team/#timchenko" in page.links, "Team profile is missing"
                assert "tel:+74958221920" in page.links and "mailto:mail@elegso.ru" in page.links
            pages[route] = page
        except AssertionError as exc:
            raise ValueError(f"{route} {exc}") from exc
    cases = json.loads((ROOT / "src/data/published-practice.json").read_text())
    materials = {doc["url"] for case in cases for doc in case["materials"]}
    links = 0
    for route, page in pages.items():
        for value in page.links + page.sources:
            assert urlparse(value).hostname not in {"elegso.ru","www.elegso.ru","site.elegso.ru"}, f"Absolute internal URL: {route} -> {value}"
            link = urlparse(urljoin(ORIGIN + route, value))
            if link.netloc != "site.elegso.ru":
                continue
            dest = unquote(link.path)
            if dest.endswith("/"):
                assert dest in pages, f"{route} -> {value} is missing"
                if link.fragment:
                    assert unquote(link.fragment) in pages[dest].ids, f"{route} -> {value} fragment is missing"
            else:
                assert dest in materials or (DIST / dest.lstrip("/")).is_file(), f"{route} -> {value} file is missing"
            links += 1
    for case in cases:
        assert case["title"] in pages[HUB + "praktika/"].strong_text, f"Missing catalog title {case['slug']}"
        page = pages[f"/cases/{case['slug']}/"]
        assert case["sections"] and "part-0" in page.ids
        for material in case["materials"]:
            assert material["url"] in page.links
    for path in ("praktika/", "materialy/", "stoimost/", "calculator-neustoyki/", "izyatie-predmeta/"):
        assert HUB + path in pages
    print(f"{len(pages)} pages, {links} local links and assets, {len(cases)} published cases verified")


if __name__ == "__main__":
    try:
        check()
    except (ValueError, AssertionError) as error:
        sys.exit(str(error))
