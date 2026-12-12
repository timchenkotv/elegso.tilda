"""Import public case text from an immutable static projection. Does not query ERP."""
import json
import re
import sys
from html import escape
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit("Usage: read-published-practice.py DIRECTORY_CONTAINING_CASES")
FEED = Path(sys.argv[1]).resolve()
PUBLIC = "https://elegso.ru"
VOID = {"br", "img", "meta", "link", "input", "hr", "source", "path", "wbr", "area", "base", "col", "embed", "param", "track"}
SAFE_TAGS = {"p", "article", "h3", "h4", "strong", "b", "em", "i", "ul", "ol", "li", "small", "time", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "br", "div", "span", "dl", "dt", "dd"}
SECTIONS = {"overview": "Суть дела", "history": "Ход дела", "project-cost": "Стоимость работы", "economics": "Экономика спора"}

class Node:
    def __init__(self, tag="", attrs=()):
        self.tag, self.attrs, self.children = tag, dict(attrs), []
    def nodes(self):
        yield self
        for child in self.children:
            if isinstance(child, Node):
                yield from child.nodes()
    def plain(self):
        return " ".join(" ".join(x.plain() if isinstance(x, Node) else x for x in self.children).split())

class Tree(HTMLParser):
    def __init__(self):
        super().__init__()
        self.root = Node()
        self.stack = [self.root]
    def handle_starttag(self, tag, attrs):
        node = Node(tag, attrs)
        self.stack[-1].children.append(node)
        if tag not in VOID:
            self.stack.append(node)
    def handle_endtag(self, tag):
        for i in range(len(self.stack) - 1, 0, -1):
            if self.stack[i].tag == tag:
                del self.stack[i:]
                return
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        self.handle_endtag(tag)
    def handle_data(self, text):
        self.stack[-1].children.append(text)

def rich(node, excerpt=""):
    if isinstance(node, str):
        return escape(node)
    classes = set((node.attrs.get("class") or "").split())
    if node.tag in {"script","style","svg","img","iframe","button","summary","h2"} or classes.intersection({"case-section__label","cases-eyebrow","case-stage__rail"}):
        return ""
    if excerpt and node.tag == "p" and node.plain() == excerpt:
        return ""
    inside = "".join(rich(child, excerpt) for child in node.children).strip()
    if node.tag == "br": return "<br>"
    if not inside: return ""
    if node.tag not in SAFE_TAGS or node.tag == "span": return inside
    return f"<{node.tag}>{inside}</{node.tag}>"

def read_detail(item):
    slug = item["slug"]
    if not re.fullmatch(r"[a-z0-9-]+",slug) or item["url"] != f"/cases/{slug}/":
        raise ValueError("Unexpected public case URL")
    tree = Tree()
    tree.feed((FEED / "cases" / slug / "index.html").read_text())
    sections, materials, seen = [], [], set()
    for node in tree.root.nodes():
        section_id = node.attrs.get("id")
        if node.tag != "section": continue
        if section_id in SECTIONS:
            # The excerpt is already shown in the visible result above the detailed story.
            excerpt = " ".join((item.get("excerpt") or "").split()) if section_id == "overview" else ""
            body = rich(node, excerpt)
            if body:
                heading = next(n.plain() for n in node.nodes() if n.tag == "h2")
                sections.append({"title": SECTIONS[section_id], "heading": heading, "html": body})
        if section_id == "materials":
            for link in node.nodes():
                if link.tag != "a": continue
                url = urljoin(PUBLIC + item["url"], link.attrs.get("href",""))
                path = urlparse(url)
                if path.netloc != "elegso.ru" or not path.path.startswith(item["url"]+"materials/") or url in seen: continue
                # The public tree gives every file a descriptive name before its preview slide.
                label = next((n.plain() for n in link.nodes() if n.tag == "b" and n.plain()), None)
                name = label or link.attrs.get("download") or Path(path.path).name
                materials.append({"url": path.path,"name": name})
                seen.add(url)
    if not sections: raise ValueError(f"Missing public text for {slug}")
    return {key:item.get(key) for key in ("slug","title","excerpt","outcome_label","document_date","formatted_date","case_number","category","protected_interest_label")} | {"sections": sections, "materials": materials}

feed = json.loads((FEED / "cases/carousel.json").read_text())
if feed.get("version") != 1 or not feed.get("items"): raise ValueError("Missing public case feed")
cases = [read_detail(x) for x in feed["items"]]
if len({c["slug"] for c in cases}) != len(cases): raise ValueError("Duplicate case")
target = ROOT / "src/data/published-practice.json"
target.with_suffix(".tmp").write_text(json.dumps(cases,ensure_ascii=False,separators=(",",":"))+"\n")
target.with_suffix(".tmp").replace(target)
print(f"{len(cases)} public decisions; {sum(len(c['materials']) for c in cases)} linked materials")
