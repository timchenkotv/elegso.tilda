"""Carry source-only editorial paragraphs and bookmarks into the rendered Astro pages."""
import json
import re
from collections import defaultdict
from html import escape
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from public_html import Node, Tree

ROOT = Path(__file__).resolve().parents[1]
WWW, DIST = ROOT.parent / "www", ROOT / "dist"
MOVES = json.loads((ROOT / "src/data/route-moves.json").read_text())
ORIGIN = "https://elegso.ru"
# Archived CMS documents and individual case narratives already have dedicated importers.
DOCUMENTS = {"oferta", "oferta-fiz", "documents", "consent", "cookies", "soglashenie", "offer_for_lawyer_20231103"}
# Replaced controls and decorative captions from the old theme carry no editorial content.
CHROME = {"ep-preview", "ep-related", "ep-contact", "contact-section", "footer-tiles-section",
          "experience-section", "recruitment-calculator", "ep-empty", "hero-caption", "expert-roles",
          "case-card", "ep-card", "eyebrow", "hero-kicker", "cases-eyebrow", "ep-breadcrumbs"}
LABELS = {"outcomes":"Что мы можем сделать", "experience":"Судебная практика", "services":"Услуги",
          "approach":"Наш подход", "process":"Этапы работы", "prices":"Стоимость", "expert":"Руководитель практики"}
TARGETS = {"outcomes": ["situations","practices","overview","specialisations"], "services":["situations","practices","overview","services-list"],
           "experience":["cases","practice","publications"], "approach":["steps","company","overview","service-content"], "process":["steps","approach"],
           "expert":["timchenko","company"], "asset-return":["izyatie-predmeta","situations"],
           "service-content":["overview","main"], "send_a_request":["contact"], "elegso-contact":["contact"],
           "submenu:second":["navigation"], "submenu:aboutus":["navigation"], "content":["main"], "questions":["overview","steps"],
           "legal-content":["offer-content"], "offer-content":["legal-content"]}
PROSE = {"p", "blockquote", "li", "dd", "figcaption", "td"}

def parse(source):
    tree = Tree()
    tree.feed(source)
    return tree.root

def normalized(value):
    return re.sub(r"[\W_]+", "", value.casefold().replace("ё", "е"))

def reader_text(node):
    if isinstance(node, str):
        return node
    if node.tag in {"script", "style", "svg", "template", "noscript"}:
        return ""
    return " ".join(reader_text(child) for child in node.children)

def public_href(route, href):
    url = urlsplit(urljoin(ORIGIN + route, href))
    if url.scheme not in {"https", "http", "tel", "mailto"}:
        return ""
    if url.hostname not in {"elegso.ru", "www.elegso.ru", "site.elegso.ru"}:
        return url.geturl()
    path = MOVES.get(url.path, url.path)
    return path + ("?" + url.query if url.query else "") + ("#" + url.fragment if url.fragment else "")

def inline(n, route, ids):
    if isinstance(n, str):
        return escape(n)
    if n.tag in {"svg","script","style","button","img"}:
        return ""
    if n.tag == "br": return "<br>"
    body = "".join(inline(child, route, ids) for child in n.children)
    if n.tag in {"strong","em","b","i"}: return f"<{n.tag}>{body}</{n.tag}>"
    if n.tag == "a" and n.attrs.get("href"):
        href = public_href(route, n.attrs["href"])
        if href and (not urlsplit(href).fragment or urlsplit(href).fragment in ids or urlsplit(href).netloc):
            return f'<a href="{escape(href, quote=True)}">{body}</a>'
    return body

def insert_bookmark(html, anchor, target):
    pattern = r'<(?!html\b|body\b)[\w:-]+\b[^<>]*?\bid="' + re.escape(target) + r'"[^<>]*?>'
    match = re.search(pattern, html)
    if not match: return html
    mark = f'<span class="source-bookmark" id="{escape(anchor, quote=True)}" aria-hidden="true"></span>'
    # Keep anchors on the right side of a closed disclosure so navigation can open it.
    return html[:match.start()] + mark + html[match.start():]

def preserve(route, source, html):
    old, new = parse(source), parse(html)
    main = next((n for n in old.nodes() if n.tag == "main"), None)
    if not main: return html, 0
    new_main = next(n for n in new.nodes() if n.tag == "main")
    content = normalized(reader_text(new_main))
    rendered_fields = {n.attrs["data-source-key"] for n in new_main.nodes() if n.attrs.get("data-source-key")}
    ids = {n.attrs["id"] for n in new.nodes() if n.attrs.get("id")}
    source_nodes = {n.attrs["id"]:n for n in main.nodes() if n.attrs.get("id")}
    groups, seen, additions = defaultdict(list), set(), 0
    for node in main.nodes():
        if route == "/calc_nst/instruction/": break  # The Astro grid has different editing controls.
        if node.tag not in PROSE and not (node.classes() & {"t-descr","source-field"} and node.tag == "div"): continue
        if any(c is not node and c.tag in PROSE for c in node.nodes()): continue
        lineage = [node, *node.parents()]
        if any(n.attrs.get("data-source-key") in rendered_fields for n in lineage): continue
        if any(n.tag in {"footer","nav","header","button","form","template","script"} or n.classes() & CHROME for n in lineage): continue
        # The Astro templates supply these legacy contact cards. Other paragraphs,
        # including the calculator instructions and the article itself, still migrate.
        if route == "/contacts/" and any(n.attrs.get("data-source-key") in {"rec1162044776:0", "rec1162044776:1"} for n in lineage): continue
        if route == "/calc_nst/" and any(n.attrs.get("field") == "li_descr__1764228676090" for n in lineage): continue
        if route == "/calculator_of_the_balance_of_counter_obligations_in_leasing/" and (
            any(n.attrs.get("data-source-key") == "rec1164653251:12" for n in lineage)
            or node.plain().startswith("Свяжитесь напрямую: напишите нам на электронную почту или позвоните.")
        ): continue
        if route == "/articles/customer-refuses-to-sign-act/" and any(n.attrs.get("id") == "recover-payment" for n in lineage) and any("ep-takeaway" in n.classes() for n in lineage): continue
        # Preserve the editable current hero and tool instructions, including new approved wording.
        if any("hero" in n.classes() for n in lineage):
            scope = "hero-lead" in node.classes() and route not in {"/", "/leasing_lawyer/"}
            if not scope and "бесплатн" not in node.plain().lower(): continue
        value = node.plain()
        key = normalized(value)
        if len(key) < 24 or key in content or key in seen: continue
        section = next((n for n in lineage if n.tag == "section" and n is not node), main)
        anchor = section.attrs.get("id", "")
        heading = next((n.plain() for n in section.nodes() if n.tag == "h2"), "")
        if anchor == "expert" and route not in {"/our_team/","/"}: continue
        if not heading or len(heading)>140 or section is main or "hero" in section.classes():
            heading = LABELS.get(anchor, "Подробности")
        body = inline(node, route, ids)
        if not body.strip(): continue
        parent = node.parent
        topic = next((n.plain() for n in parent.nodes() if n.tag == "h3"), "") if parent and parent.tag == "article" else ""
        if topic and normalized(topic) not in content and normalized(topic) not in seen:
            body = "<strong>" + escape(topic) + "</strong><br>" + body
            seen.add(normalized(topic))
        groups[(anchor,heading)].append("<p>" + body + "</p>")
        seen.add(key)
        additions += 1
    details = []
    for (anchor, heading), rows in groups.items():
        unique = anchor and anchor not in ids
        if unique: ids.add(anchor)
        attribute = ' id="' + escape(anchor, quote=True) + '"' if unique else ''
        details.append(f'<details class="panel disclosure"{attribute}><summary>{escape(heading)}</summary><div class="body-copy">{"".join(rows)}</div></details>')
    if details:
        section = '<section class="area source-reading"><h2 class="panel-head">Подробнее по теме</h2>' + "".join(details) + "</section>"
        html = html.replace("</main>", section + "</main>", 1)
    # Historic bookmarks that already have an equivalent heading/record in this template.
    for anchor, node in source_nodes.items():
        if anchor in ids: continue
        candidates = [n.attrs.get("id") for n in node.nodes() if n is not node and n.attrs.get("id") in ids]
        if anchor.startswith("rec") and node.classes() & {"source-record","source-popup"}:
            candidates.extend(n.attrs.get("id") for n in node.parents() if n.attrs.get("id") in ids)
        if not candidates and anchor in LABELS:
            old_title = next((n.plain() for n in node.nodes() if n.tag == "h2"), "")
            if old_title:
                for heading in new_main.nodes():
                    if heading.tag == "h2" and normalized(heading.plain()) == normalized(old_title):
                        candidates = [n.attrs["id"] for n in heading.parents() if n.attrs.get("id") and n.tag != "main"]
                        if candidates: break
        if not candidates and anchor.startswith("rec"):
            hooks = [n.attrs.get("id") for n in node.nodes() if n.attrs.get("id")]
            candidates.extend(h for h in hooks if h in ids)
        if not candidates: candidates = TARGETS.get(anchor, [])
        target = next((a for a in candidates if a in ids), None)
        if target and (anchor in TARGETS or anchor in LABELS or anchor.startswith("rec")):
            html = insert_bookmark(html, anchor, target)
            ids.add(anchor)
    return html, additions

def main():
    count = pages = 0
    for route in json.loads((ROOT / "src/data/published-seo.json").read_text()):
        if route.strip("/").split("/")[0] in DOCUMENTS | {"cases"}: continue
        file = WWW / route.strip("/") / "index.html"
        target = DIST / MOVES.get(route, route).strip("/") / "index.html"
        if not file.is_file() or not target.is_file(): raise ValueError(f"Missing source or destination for {route}")
        old = target.read_text()
        updated, added = preserve(route, file.read_text(), old)
        if updated != old:
            target.write_text(updated)
            pages += 1
        count += added
    print(f"Preserved {count} source paragraphs and existing bookmarks across {pages} pages")

if __name__ == "__main__":
    main()
