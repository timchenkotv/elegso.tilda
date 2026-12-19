"""Check the static preview as a crawler would, including every in-page link."""
import os
import json
import re
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlparse

from published_seo import SearchHead
from public_html import Tree

CONTACT_TEXT = re.compile(r"[\w.%+-]+@[\w.-]+\.[^\W\d_]{2,}|(?<![\w])(?:\+7|8)(?:[\s().–—‑-]*\d){10}(?!\d)", re.I)


def verify_contacts(html):
    tree = Tree()
    tree.feed(html)
    body = next(node for node in tree.root.nodes() if node.tag == "body")
    contacts = {}
    triggers = {}
    for node in body.nodes():
        attrs = node.attrs
        if "data-contact-trigger" in attrs:
            target = attrs["aria-controls"]
            assert attrs.get("href") == "#" + target and target not in triggers, "Invalid contact disclosure target"
            triggers[target] = attrs["data-contact-trigger"]
            masks = [item for item in node.nodes() if "contact-mask" in item.classes()]
            assert masks, "Contact disclosure lacks a visible mask"
            for mask in masks:
                dots = [item for item in mask.nodes() if "contact-mask-dots" in item.classes()]
                assert len(dots) == 1 and re.fullmatch(r"[•@-]+", dots[0].plain()), "Mask contains real contact characters"
                # Only the public fragment may sit outside the obscured span.
                public_part = "".join(child for child in mask.children if isinstance(child, str)).strip()
                if public_part and triggers[target] == "phone":
                    assert re.fullmatch(r"\+7 \(\d{3}\)", public_part), "Mask exposes subscriber digits"
                elif public_part:
                    assert re.fullmatch(r"[\w-]+(?:\.[\w-]+)+", public_part), "Mask exposes a mailbox name"
        if "data-contact-link" in attrs:
            assert "hidden" in attrs and attrs.get("href"), "Contact link visible on first paint"
            contacts[attrs["id"]] = attrs["data-contact-link"]
        if "data-contact-direct" in attrs:
            assert attrs.get("href") == "#contact" and attrs["data-contact-direct"].lower().startswith(("tel:", "mailto:")), "Invalid direct contact action"
        if any(n.tag in {"script", "style", "noscript", "svg", "template", "textarea", "input", "pre", "code", "option"}
               or "hidden" in n.attrs for n in (node, *node.parents())):
            continue
        text = "".join(child for child in node.children if isinstance(child, str))
        assert not CONTACT_TEXT.search(text), "Contact is readable before disclosure"
        for key in ("href", "title", "aria-label", "alt", "placeholder"):
            assert not CONTACT_TEXT.search(attrs.get(key) or ""), f"Contact visible in {key}"
    assert triggers == contacts and {"phone", "email"} <= set(contacts.values()), "Missing paired phone or email disclosure"
    return body


def verify_team_contacts(body):
    profiles = [node for node in body.nodes() if node.tag == "details" and "team-member" in node.classes()]
    assert profiles, "Missing team profiles"
    for profile in profiles:
        groups = [node for node in profile.nodes() if "data-contact-department" in node.attrs]
        assert len(groups) == 1 and groups[0].attrs["data-contact-department"], profile.attrs["id"]
        links = [node for node in groups[0].nodes() if "data-contact-link" in node.attrs]
        assert sorted(node.attrs["data-contact-link"] for node in links) == ["email", "phone"], profile.attrs["id"]
        for node in links:
            href = node.attrs["href"]
            if node.attrs["data-contact-link"] == "phone":
                match = re.fullmatch(r"tel:\+[1-9]\d{6,14};ext=(\d+)", href)
                assert match and re.findall(r"\d+", node.plain()) == [match[1]], "Profile must show only its dialable extension"
            else:
                assert re.fullmatch(r"mailto:[\w.%+-]+@elegso\.ru", href) and href[7:] in node.plain(), "Invalid work mailbox"
        for node in groups[0].nodes():
            if any("hidden" in parent.attrs for parent in (node, *node.parents())):
                continue
            text = "".join(c for c in node.children if isinstance(c, str))
            assert not re.search(r"\d", text), "Profile exposes phone digits before activation"


def verify_workflow(body, route):
    figures = [node for node in body.nodes() if node.tag == "figure" and "workflow" in node.classes()]
    assert len(figures) == 1, f"{route} needs one workflow diagram"
    figure = figures[0]
    diagrams = [node for node in figure.nodes() if node.tag == "svg" and "process-map" in node.classes()]
    assert len(diagrams) == 1, f"{route} needs the full workflow SVG"
    wrappers = [node for node in figure.parents() if node.tag == "details"]
    if route in ("/team/", "/legal-technology/"):
        assert not wrappers, "The approved full diagram must be open on the team and technology pages"
    else:
        assert len(wrappers) == 1 and "workflow-switch" in wrappers[0].classes() and "open" not in wrappers[0].attrs, "Full diagram must start collapsed behind the visible preview"
        section = wrappers[0].parent
        compact = [node for node in section.nodes() if "workflow-mini" in node.classes()]
        assert len(compact) == 1 and compact[0].parent is section, "Missing compact overview alongside the disclosure"
        buttons = [node for node in compact[0].nodes() if node.tag == "button" and "workflow-open" in node.classes()]
        assert len(buttons) == 6 and all(button.attrs["aria-controls"] == wrappers[0].attrs["id"] for button in buttons), "Every summary card must open the same diagram"
        labels = [node.plain() for node in compact[0].nodes() if node.tag == "strong" and "flow-stage" in node.parent.classes()]
        stages = [node for node in diagrams[0].nodes() if "stage" in node.classes()]
        assert labels == [" ".join(line.plain() for line in stage.nodes() if "block-action" in line.classes()) for stage in stages], "Overview and full diagram stages differ"
        assert any(node.tag == "a" and node.attrs.get("href") == "/legal-technology/" for node in section.nodes()), "Missing link to the technology page"
    prefix = "" if route == "/legal-technology/" else "/legal-technology/"
    expected = [prefix + "#" + stage for stage in ("coordination", "analysis", "strategy", "litigation")]
    links = [node.attrs.get("href") for node in diagrams[0].nodes() if node.tag == "a" and "func" in node.classes()]
    assert links == expected, f"{route} has incorrect workflow stage links"
    assert sum(node.tag == "a" and node.attrs.get("href") in expected for node in figure.nodes()) == len(expected), "Duplicate workflow stages"


ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist"
ORIGIN = os.environ.get("ELEGSO_SITE_ORIGIN", "https://site.elegso.ru")
if ORIGIN not in {"https://site.elegso.ru", "https://elegso.ru"}: raise ValueError("Unexpected build origin")
HUB = "/leasing_lawyer/"


class Page(HTMLParser):
    def __init__(self, source):
        super().__init__()
        self.tracking_tags, self.privacy_configs, self.cms_configs, self.runtimes = [], 0, 0, 0
        self.ids, self.links, self.images, self.sources = set(), [], [], []
        self.card_titles, self.in_heading = [], False
        self.robots, self.h1, self.canonical = "", 0, ""
        self.in_trail = False
        self.ancestors, self.current = [], 0
        self.feed(source)

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        if tag == "script":
            src = attrs.get("src") or ""
            if "one2click.ru" in src:
                self.tracking_tags.append((src, attrs.get("data-site"), "async" in attrs))
            if "data-elegso-privacy-config" in attrs: self.privacy_configs += 1
            if src == "/assets/legal-privacy-config.js" and "defer" in attrs: self.cms_configs += 1
            if src.startswith("/_astro/site-privacy.") and "defer" in attrs: self.runtimes += 1
        if attrs.get("id"):
            assert attrs["id"] not in self.ids, f"Duplicate id {attrs['id']}"
            self.ids.add(attrs["id"])
        if tag == "meta" and attrs.get("name") == "robots":
            self.robots = attrs.get("content", "")
        if tag in ("h2", "h3"):
            self.in_heading = True
        if tag == "h1":
            self.h1 += 1
        if tag == "nav" and attrs.get("aria-label") == "Навигационная цепочка":
            self.in_trail = True
        if self.in_trail and tag == "a":
            self.ancestors.append(attrs["href"])
        if self.in_trail and attrs.get("aria-current") == "page":
            self.current += 1
        if tag == "link" and attrs.get("rel") == "canonical":
            self.canonical = attrs["href"]
        elif tag in ("a", "link") and attrs.get("href"):
            self.links.append(attrs["href"])
        if tag in ("script", "img", "source") and attrs.get("src"):
            self.sources.append(attrs["src"])
        if tag == "img":
            assert "alt" in attrs, "Image requires alt"
            self.images.append(attrs)
        if tag in ("img", "source") and attrs.get("srcset"):
            self.sources.extend(item.strip().split()[0] for item in attrs["srcset"].split(",") if item.strip())


    def handle_endtag(self, tag):
        if tag == "nav":
            self.in_trail = False
        if tag in ("h2", "h3"):
            self.in_heading = False

    def handle_data(self, data):
        if self.in_heading:
            self.card_titles.append(data.strip())


TAX_ROOT = "/nalogovye-spory/"
VAT = TAX_ROOT + "nds/"
VAT_CASE = VAT + "a40-32793-2017/"


def verify_tax_page(body, head, page, route):
    assert "full-workflow" in page.ids, route
    if route != TAX_ROOT:
        assert TAX_ROOT in page.ancestors
    if route.startswith(VAT) and route != VAT:
        assert VAT in page.ancestors
    main = next(node for node in body.nodes() if node.tag == "main")
    links = {node.attrs.get("href") for node in main.nodes() if node.tag == "a"}
    assert "#contact" in links, "Missing primary contact action"
    if route == VAT_CASE:
        article, = [entity for entity in head.entities if entity["@type"] == "Article"]
        assert article["url"] == page.canonical and len(article["citation"]) >= 3
        assert set(article["citation"]) <= links and VAT in links and "evidence" in page.ids
        return
    assert "documents" in page.ids, route
    steps = next(node for node in main.nodes() if "analysis-list" in node.classes())
    stages = [node.plain() for node in steps.nodes() if node.tag == "h3"]
    assert len(stages) == 4 and "арбитражном суде" in stages[-1], "Missing court representation stage"
    finding = next(node for node in main.nodes() if "court-finding" in node.classes())
    assert any(n.tag == "a" and n.attrs["href"].startswith("https://") for n in finding.nodes()), "Missing court source"
    if route == VAT:
        assert {VAT_CASE, *(VAT + p + "/" for p in ("trebovanie", "donachislenie", "vychet", "vozmeshchenie"))} <= links
    service, = [entity for entity in head.entities if entity["@type"] == "Service"]
    assert service["url"] == page.canonical
    faq, = [entity for entity in head.entities if entity["@type"] == "FAQPage"]
    questions = next(node for node in main.nodes() if node.attrs.get("id") == "questions")
    visible = [node.plain() for node in questions.nodes() if node.tag == "details"]
    assert len(visible) >= 3 and visible == [
        item["name"] + " " + item["acceptedAnswer"]["text"] for item in faq["mainEntity"]
    ], "Visible questions and FAQ data differ"


def check():
    moves = json.loads((ROOT / "src/data/route-moves.json").read_text())
    originals = json.loads((ROOT / "src/data/published-seo.json").read_text())
    by_final_path = {moves.get(route, route): row for route, row in originals.items() if moves.get(route, route) not in originals}
    by_final_path.update(originals)
    # The owner approved these two expanded tool names; their original search titles remain exact.
    calculator_headings = {
        moves["/calc_nst/"]: "Калькулятор задолженности и реальной неустойки",
        "/calculator_of_the_balance_of_counter_obligations_in_leasing/": "Калькулятор сальдо встречных обязательств по договору лизинга",
    }
    metadata = {}
    pages = {}
    default_covers = set()
    article_covers = {entry["image"] for entry in json.loads((ROOT.parent / "config/publications.json").read_text())["publications"]}
    for file in sorted(DIST.rglob("*.html")):
        route = "/" + file.relative_to(DIST).as_posix().removesuffix("index.html")
        try:
            html = file.read_text()
            page = Page(html)
            body = verify_contacts(html)
            if route == "/team/":
                verify_team_contacts(body)
            if "full-workflow" in page.ids or route in ("/team/", "/legal-technology/"):
                verify_workflow(body, route)
            assert page.tracking_tags == [("https://one2click.ru/t.js", "o2c1a8c3307ca", True)], "One2Click installation missing or duplicated"
            assert page.privacy_configs == page.cms_configs == page.runtimes == 1, "Missing or duplicate privacy/analytics runtime"
            assert '"counterId":87831358' in html and 'id="demo-cookies"' not in html, "Incorrect counter or second banner"
            head = SearchHead(html)
            original = by_final_path.get(route)
            description = head.meta.get("description")
            assert head.title and description, "Missing search title or description"
            assert head.meta.get("og:url") == page.canonical, "Social URL differs from canonical"
            image = urlparse(head.meta["og:image"])
            assert image.netloc == urlparse(ORIGIN).netloc and (DIST / image.path[1:]).is_file(), "Missing share image"
            assert head.meta.get("twitter:image") == head.meta["og:image"], "Social cards disagree on the image"
            assert head.meta.get("og:image:alt") and head.meta.get("twitter:image:alt") == head.meta["og:image:alt"], "Missing social image description"
            previous_cover = original.get("image") if original else None
            if previous_cover in article_covers or previous_cover == "/assets/redesign/recruitment-hero-v3.webp":
                assert image.path == previous_cover and head.meta.get("og:image:type") == "image/webp", "Wrong editorial or recruitment cover"
            else:
                assert image.path.startswith("/_astro/themis.") and image.path.endswith((".jpg", ".jpeg")), "Generic cards need the current Themis"
                assert head.meta.get("og:image:type") == "image/jpeg", "Wrong Themis image type"
                width, height = int(head.meta.get("og:image:width", 0)), int(head.meta.get("og:image:height", 0))
                assert width >= 600 and height >= 300 and 1.85 < width / height < 2, "Wrong Themis card dimensions"
                default_covers.add(image.path)
            if original:
                assert head.title == original["title"] and description == original["description"], "Published SEO fields changed"
                assert head.h1 == calculator_headings.get(route, original["h1"]), "Published main heading changed"
                assert {n["@type"] for n in original.get("entities", [])} <= {n["@type"] for n in head.entities}, "Structured data missing"
            metadata[route] = (head.title, description)
            private = (ORIGIN.endswith("//site.elegso.ru") or route in {"/404.html","/search/"} or
                       "/versions/" in route or route in {"/oferta-fiz/history/","/soglashenie/history/","/consent/history/","/cookies/history/"})
            assert ("noindex" in page.robots) == private, "Incorrect robots directive"
            assert page.h1 == 1, "Page must have one main heading"
            assert page.canonical == ORIGIN + moves.get(route, route), "Incorrect canonical URL"
            assert page.current == 1, "Missing or repeated current breadcrumb"
            if route.startswith(TAX_ROOT):
                verify_tax_page(body, head, page, route)
            if route != "/":
                assert page.ancestors and page.ancestors[0] == "/", "Breadcrumb must begin at home"
            assert len(set(page.ancestors)) == len(page.ancestors) and route not in page.ancestors
            assert "/team/#timchenko" in page.links, "Team profile is missing"
            assert "tel:+74958221920" in page.links and "mailto:mail@elegso.ru" in page.links
            pages[route] = page
        except AssertionError as exc:
            raise ValueError(f"{route} {exc}") from exc
    assert len(default_covers) == 1, "Generic pages must share one versioned cover"
    cases = json.loads((ROOT / "src/data/published-practice.json").read_text())
    materials = {doc["url"] for case in cases for doc in case["materials"]}
    materials.update(url for case in cases if case.get("illustration") for url in
                     (case["illustration"]["src"], case["illustration"]["full"]))
    links = 0
    for route, page in pages.items():
        for value in page.links + page.sources:
            assert urlparse(value).hostname not in {"elegso.ru","www.elegso.ru","site.elegso.ru"}, f"Absolute internal URL: {route} -> {value}"
            link = urlparse(urljoin(ORIGIN + route, value))
            if link.netloc != urlparse(ORIGIN).netloc:
                continue
            dest = unquote(link.path)
            assert dest not in moves, f"{route} links through a redirect: {value}"
            if dest.endswith("/"):
                assert dest in pages, f"{route} -> {value} is missing"
                if link.fragment:
                    assert unquote(link.fragment) in pages[dest].ids, f"{route} -> {value} fragment is missing"
            else:
                assert dest in materials or (DIST / dest.lstrip("/")).is_file(), f"{route} -> {value} file is missing"
            links += 1
    for route in ("/cases/", HUB + "praktika/"):
        catalog = pages[route]
        illustrations = {img["src"] for img in catalog.images if img.get("loading") == "lazy"}
        for case in cases:
            slug = case["slug"]
            assert case["title"] in catalog.card_titles and f"/cases/{slug}/" in catalog.links, (route, slug)
            assert "case-" + slug in catalog.ids, (route, slug)
            if case["case_number"]:
                assert "#case-" + slug in catalog.links, f"Missing navigator link for {slug}"
            if case["illustration"]:
                assert case["illustration"]["src"] in illustrations, f"Missing published thumbnail for {slug}"
    for case in cases:
        page = pages[f"/cases/{case['slug']}/"]
        assert case["sections"] and "part-0" in page.ids
        assert "full-workflow" in page.ids, "Case stories must include the shared workflow"
        for material in case["materials"]:
            assert material["url"] in page.links
    for route in ("/", HUB, HUB + "izyatie-predmeta/", "/arbitration_lawyer/", "/bankruptcy/", "/subsidiary_liability/", "/cases/"):
        assert "full-workflow" in pages[route].ids, f"Missing court workflow on {route}"
    for route in ("/contract_drafting_service/", "/drafting_an_agreement/", "/international_contracts/", "/recruitment/"):
        assert "full-workflow" not in pages[route].ids, f"Unexpected court workflow on {route}"
    for path in ("praktika/", "materialy/", "stoimost/", "calculator-neustoyki/", "izyatie-predmeta/"):
        assert HUB + path in pages
    baseline = {urlparse(node.text).path for node in ET.parse(ROOT.parent / "www/sitemap.xml").iterfind(".//{*}loc")}
    urls = {node.text for node in ET.parse(DIST / "sitemap.xml").iterfind(".//{*}loc")}
    assert all(url.startswith(ORIGIN + "/") for url in urls), "Sitemap host mismatch"
    indexed = {urlparse(url).path for url in urls}
    tax_pages = {path for path in pages if path.startswith(TAX_ROOT)}
    assert {TAX_ROOT, VAT, TAX_ROOT + "vozrazheniya-na-akt/", TAX_ROOT + "obzhalovanie-resheniya-ifns/",
            TAX_ROOT + "vzyskanie/"} <= tax_pages <= indexed
    assert tax_pages <= set(pages["/search/"].links), "Missing tax search pages"
    technology = "/legal-technology/"
    research = technology + "research/"
    assert {technology, research} <= indexed, "Missing public technology pages"
    assert research in pages[technology].links and technology + "#workflow" in pages[research].links
    assert {moves.get(p,p) for p in baseline}.issubset(indexed), "Missing indexed public page"
    for field in (0, 1):
        seen = {}
        for path in sorted(indexed):
            value = metadata[path][field]
            assert value not in seen, f"Duplicate search metadata on {path} and {seen.get(value)}"
            seen[value] = path
    assert set(moves).isdisjoint(indexed) and indexed.issubset(pages), "Missing or redirected sitemap URL"
    print(f"{len(pages)} pages, {len(indexed)} sitemap addresses, {links} local links and assets, {len(cases)} published cases verified")


if __name__ == "__main__":
    try:
        check()
    except (ValueError, AssertionError) as error:
        sys.exit(str(error))
