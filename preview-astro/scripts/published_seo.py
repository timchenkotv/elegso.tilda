"""Read the SEO fields from the same static HTML editions as the public site."""
import json
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

PROJECT = Path(__file__).resolve().parents[1]
WWW = PROJECT.parent / "www"
OUTPUT = PROJECT / "src/data/published-seo.json"
SPECIALIZED = {"Article", "CollectionPage", "Service", "FAQPage", "HowTo"}


class SearchHead(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.title = ""
        self.h1 = ""
        self.meta = {}
        self.entities = []
        self.in_head = False
        self.capture = None
        self.parts = []
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "head":
            self.in_head = True
        if tag == "meta":
            key = attrs.get("property") or attrs.get("name")
            if key and "content" in attrs:
                self.meta[key] = attrs["content"]
        if tag == "h1" or (tag == "title" and self.in_head) or (tag == "script" and attrs.get("type") == "application/ld+json"):
            self.capture = tag
            self.parts = []
        if tag == "br" and self.capture:
            self.parts.append(" ")

    def handle_data(self, data):
        if self.capture:
            self.parts.append(data)

    def handle_endtag(self, tag):
        if tag == "head":
            self.in_head = False
        if self.capture != tag:
            return
        value = "".join(self.parts)
        if tag == "script":
            data = json.loads(value)
            nodes = data.get("@graph", [data])
            self.entities.extend(node for node in nodes if isinstance(node.get("@type"), str) and node["@type"] in SPECIALIZED)
        else:
            setattr(self, tag, " ".join(value.split()))
        self.capture = None

    def fields(self):
        image = urlsplit(self.meta["og:image"])
        if image.hostname != "elegso.ru" or not (WWW / image.path.lstrip("/")).is_file():
            raise ValueError(f"Missing share image {image.geturl()}")
        if not self.title or not self.h1 or not self.meta.get("description"):
            raise ValueError("Missing title, main heading or description")
        result = {"title": self.title, "description": self.meta["description"], "h1": self.h1,
                  "image": image.path, "type": self.meta.get("og:type", "website")}
        for field, fallback in [("title", self.title), ("description", result["description"])]:
            value = self.meta.get("og:" + field)
            if value and value != fallback:
                result["og" + field.title()] = value
        verification = {key: self.meta[key] for key in ("google-site-verification", "yandex-verification", "zen-verification") if self.meta.get(key)}
        if verification:
            result["verification"] = verification
        if self.entities:
            result["entities"] = self.entities
        return result


def collect(cases, legal):
    files = {}
    for loc in ElementTree.parse(WWW / "sitemap.xml").iterfind(".//{*}loc"):
        path = urlsplit(loc.text).path
        files[path] = WWW / path.strip("/") / "index.html"
    for base, scope in [(cases, cases / "cases"), (legal, legal)]:
        if not scope.is_dir():
            raise ValueError(f"Missing published directory {scope}")
        for file in scope.rglob("index.html"):
            route = "/" + file.parent.relative_to(base).as_posix().strip("/") + "/"
            files[route] = file
    if "/cases/" not in files or "/oferta/" not in files:
        raise ValueError("Missing published case catalog or legal document")
    output = {}
    for route, file in sorted(files.items()):
        try:
            output[route] = SearchHead(file.read_text()).fields()
        except (KeyError, ValueError) as exc:
            raise ValueError(f"{route}: {exc}") from exc
    return output


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit("Usage: published_seo.py DIRECTORY_CONTAINING_CASES LEGAL_DIRECTORY")
    metadata = collect(Path(sys.argv[1]), Path(sys.argv[2]))
    tmp = OUTPUT.with_suffix(".tmp")
    tmp.write_text(json.dumps(metadata, ensure_ascii=False, separators=(",", ":")) + "\n")
    tmp.replace(OUTPUT)
    print(f"Read original SEO metadata for {len(metadata)} public pages and document editions")
