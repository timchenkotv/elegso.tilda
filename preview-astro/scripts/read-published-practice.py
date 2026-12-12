"""Import public case text from an immutable static projection. Does not query ERP."""
import json
import re
import sys
from html import escape
from public_html import Node, Tree
from pathlib import Path
from urllib.parse import urljoin, urlparse

ROOT = Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit("Usage: read-published-practice.py DIRECTORY_CONTAINING_CASES")
FEED = Path(sys.argv[1]).resolve()
PUBLIC = "https://elegso.ru"
SAFE_TAGS = {"p", "article", "h3", "h4", "strong", "b", "em", "i", "ul", "ol", "li", "small", "time", "table", "thead", "tbody", "tr", "th", "td", "blockquote", "br", "div", "span", "dl", "dt", "dd"}
SECTIONS = {"overview": "Суть дела", "history": "Ход дела", "project-cost": "Стоимость работы", "economics": "Экономика спора"}

def rich(node, excerpt=""):
    if isinstance(node, str):
        return escape(node)
    classes = set((node.attrs.get("class") or "").split())
    if node.tag in {"script","style","svg","img","iframe","button","summary","h2"} or classes.intersection({"case-section__label","cases-eyebrow","case-stage__rail"}):
        return ""
    if "case-illustration" in classes: return ""
    if excerpt and node.tag == "p" and node.plain() == excerpt:
        return ""
    inside = "".join(rich(child, excerpt) for child in node.children).strip()
    if node.tag == "br": return "<br>"
    if not inside: return ""
    if node.tag == "a":
        href = node.attrs.get("href") or ""
        if href.startswith(("/", "#", "https://")) and not href.startswith("//"):
            return f'<a href="{escape(href, quote=True)}">{inside}</a>'
    if node.tag not in SAFE_TAGS or node.tag == "span": return inside
    return f"<{node.tag}>{inside}</{node.tag}>"

def read_detail(item):
    slug = item["slug"]
    if not re.fullmatch(r"[a-z0-9-]+",slug) or item["url"] != f"/cases/{slug}/":
        raise ValueError("Unexpected public case URL")
    tree = Tree()
    tree.feed((FEED / "cases" / slug / "index.html").read_text())
    sections, materials, seen = [], [], set()
    illustration, metrics, disclaimer = None, [], ""
    for node in tree.root.nodes():
        classes = (node.attrs.get("class") or "").split()
        if "case-illustration" in classes:
            link = next(n for n in node.nodes() if n.tag == "a")
            image = next(n for n in node.nodes() if n.tag == "img")
            illustration = {"full": link.attrs["href"], "src": image.attrs["src"], "alt": image.attrs["alt"],
                            "width": int(image.attrs["width"]), "height": int(image.attrs["height"])}
            for url in [illustration["full"], illustration["src"]]:
                if not re.fullmatch(re.escape(item["url"]) + r"illustration-[a-f0-9]{64}\.(?:webp|png|jpe?g)", url):
                    raise ValueError(f"Unexpected published case illustration {url}")
        if "case-metrics-strip" in classes:
            labels = [n.plain() for n in node.nodes() if n.tag == "small"]
            values = [n.plain() for n in node.nodes() if n.tag == "strong"]
            metrics = list(zip(labels, values, strict=True))
        if "case-disclaimer" in classes:
            disclaimer = next(n.plain() for n in node.nodes() if n.tag == "p")

        section_id = node.attrs.get("id")
        if node.tag != "section": continue
        if section_id in SECTIONS:
            # The excerpt is already shown in the visible result above the detailed story.
            excerpt = " ".join((item.get("excerpt") or "").split()) if section_id == "overview" else ""
            body = rich(node, excerpt)
            if body:
                heading = next(n.plain() for n in node.nodes() if n.tag == "h2")
                sections.append({"anchor": section_id, "title": SECTIONS[section_id], "heading": heading, "html": body})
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
    return {key:item.get(key) for key in ("slug","title","excerpt","outcome_label","document_date","formatted_date","case_number","category","protected_interest_label")} | {"sections": sections, "materials": materials, "illustration": illustration, "metrics": metrics, "disclaimer": disclaimer}

feed = json.loads((FEED / "cases/carousel.json").read_text())
if feed.get("version") != 1 or not feed.get("items"): raise ValueError("Missing public case feed")
cases = [read_detail(x) for x in feed["items"]]
if len({c["slug"] for c in cases}) != len(cases): raise ValueError("Duplicate case")
target = ROOT / "src/data/published-practice.json"
target.with_suffix(".tmp").write_text(json.dumps(cases,ensure_ascii=False,separators=(",",":"))+"\n")
target.with_suffix(".tmp").replace(target)
print(f"{len(cases)} public decisions; {sum(len(c['materials']) for c in cases)} linked materials")

# The catalog's author statement and editorial method belong to the public
# edition too. Keep their reader copy for offline and reproducible builds.
catalog = Tree()
catalog.feed((FEED / "cases/index.html").read_text())
editorial = []
for node in catalog.root.nodes():
    if not node.classes().intersection({"cases-author", "cases-method"}):
        continue
    paragraphs = [n.plain() for n in node.nodes() if n.tag in {"p", "li"} and len(n.plain()) > 35]
    if paragraphs:
        title = next((n.plain() for n in node.nodes() if n.tag in {"h2","h3"}), "О нашей практике")
        editorial.append({"title": title, "paragraphs": paragraphs})
(ROOT / "src/data/published-case-editorial.json").write_text(json.dumps(editorial, ensure_ascii=False, indent=2) + "\n")
