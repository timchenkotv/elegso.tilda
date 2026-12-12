"""Audit each release before activation: both domains, outbound scripts, public navigation, search and relative URLs."""
import re
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse
from xml.etree import ElementTree as ET

BASE = Path(sys.argv[1])
TRACK = re.compile(r'one2click\.ru|mc\.yandex\.|googletagmanager\.com|top-fwz1\.mail\.ru|(?:ym|yaCounter)\s*\(\s*87831358',re.I)
class Page(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.scripts, self.links, self.resources, self.robots, self.canonical = [], [], [], [], []
        self.feed(text)
    def handle_starttag(self,t,aa):
        a = dict(aa)
        if t=='script': self.scripts.append(a)
        if t=='a' and a.get('href'): self.links.append(a['href'])
        if t in ('script','iframe','source','img') and a.get('src'): self.resources.append(a['src'])
        if t=='link' and a.get('href'):
            if a.get('rel')=='canonical': self.canonical.append(a['href'])
            else: self.resources.append(a['href'])
        if t=='meta' and a.get('name')=='robots': self.robots.append(a.get('content',''))
for tree, host in [('astro','elegso.ru'),('legacy','site.elegso.ru')]:
    root=BASE/tree
    xml=ET.parse(root/'sitemap.xml')
    urls=[n.text for n in xml.iterfind('.//{*}loc')]
    assert urls and all(urlparse(x).hostname==host for x in urls)
    paths={urlparse(x).path for x in urls}
    assert all((root/p.strip('/')/'index.html').is_file() for p in paths)
    count=0
    for f in root.rglob('*.html'):
        r=f.relative_to(root).as_posix()
        if r=='api/getfeed/index.html': continue
        text=f.read_text(); page=Page(text); count+=1
        if r == 'cookies/index.html':
            assert text.count('id="choice"') == text.count('id="cookie-guide-title"') == 1, (tree, r)
            assert 'aria-labelledby="cookie-guide-title"' in text and 'data-elegso-cookie-settings' in text.split('id="choice"', 1)[1].split('</section>', 1)[0], (tree, r)
            if '#document-choice' in page.links:
                assert 'id="document-choice"' in text, (tree, r)
        elif r.startswith('cookies/'):
            assert 'id="cookie-guide-title"' not in text, (tree, r)
        if tree=='legacy':
            assert not TRACK.search(text), r
            if '<head' in text.lower():
                assert page.robots and all('noindex' in s for s in page.robots), r
            assert all(urlparse(u).hostname==host for u in page.canonical if u.startswith('http')),r
        else:
            assert page.canonical and urlparse(page.canonical[0]).hostname==host,r
            assert sum(s.get('src')=='https://one2click.ru/t.js' and s.get('data-site')=='o2c1a8c3307ca' for s in page.scripts)==1,r
            assert '"counterId":87831358' in text and 'https://site.elegso.ru' not in text,r
            if urlparse(page.canonical[0]).path in paths: assert all('noindex' not in s for s in page.robots),r
        for url in page.links+page.resources:
            assert urlparse(url).hostname not in {'elegso.ru','www.elegso.ru','site.elegso.ru'}, (r,url)
    print(f'{host}: {count} HTML resources, {len(paths)} sitemap pages, host-specific search and telemetry verified')
