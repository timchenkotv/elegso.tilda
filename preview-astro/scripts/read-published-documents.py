"""Extract reader content and immutable editions from the CMS public HTML projection."""
import json
import re
import sys
from html import unescape
from pathlib import Path

site = Path(sys.argv[1])
routes = {'documents', 'oferta', 'oferta-fiz', 'cookies', 'soglashenie', 'consent', 'offer_for_lawyer_20231103'}
pages = []
for file in sorted(site.rglob('index.html')):
    route = file.relative_to(site).parent
    if route.parts[0] not in routes:
        continue
    source = file.read_text()
    title = unescape(re.sub('<[^>]+>', '', re.search(r'<h1\b[^>]*>(.*?)</h1>', source, re.S)[1])).strip()
    if route.as_posix() == 'offer_for_lawyer_20231103':
        links = re.findall(r'<a\s+class="[^"]*t993__btn[^"]*"\s+href="(https://disk\.yandex\.ru/[^"]+)"[^>]*>(.*?)</a>', source, re.S)
        if not links:
            raise ValueError('Missing published contractor offer')
        body = ''.join('<article><a href="' + url + '">' + re.sub(r'<div class="t993__btn-text-(title|descr)">', '<div>', text) + '</a></article>' for url, text in links)
        partner = re.findall(r'<button\s+class="[^"]*t993__btn[^"]*"[^>]*>(.*?)</button>',source,re.S)
        body += ''.join('<article>' + text + '</article>' for text in partner)
    else:
        body = re.search(r'<main\b[^>]*>([\s\S]+?)</main>', source)[1]
        body = re.sub(r'<nav class="eo-crumbs"[^>]*>.*?</nav>|<h1\b[^>]*>.*?</h1>|<div class="eo-print-identity">.*?</div>','',body,flags=re.S)
        body = re.sub(r'<(?:svg|script|style)\b[^>]*>[\s\S]*?</(?:svg|script|style)>|<img\b[^>]*>', '', body)
        body = re.sub(r'\s+style="[^"]*"', '', body)
        body = re.sub(r'href="https?://(?:www\.|site\.)?elegso\.ru/', 'href="/', body)
    pages.append({'route': route.as_posix(), 'title': title, 'body': body.strip()})
if not routes.issubset({page['route'] for page in pages}):
    raise ValueError('Incomplete public legal projection')
out = Path(__file__).resolve().parents[1] / 'src/data/published-documents.json'
out.write_text(json.dumps(pages, ensure_ascii=False, separators=(',', ':')) + '\n')
