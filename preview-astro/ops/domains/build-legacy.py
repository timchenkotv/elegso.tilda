"""Build the retired public HTML snapshot with local links and no analytics."""
import json
import re
import shutil
import sys
from pathlib import Path

source, snapshot, output = map(Path, sys.argv[1:])
output.mkdir(parents=True, exist_ok=False)
tracked_hosts = ("mc.yandex", "one2click", "googletagmanager", "google-analytics", "top-fwz1", "top.mail.ru")
external = re.compile(r'https?://(?:www\.)?elegso\.ru(?=/|["\'<> ]|$)', re.I)
attribute = re.compile(r'''(?P<key>\b(?:href|src|action))=(?P<q>["'])(?P<url>https?://(?:www\.)?elegso\.ru(?P<path>/[^"']*)?)(?P=q)''',re.I)
script = re.compile(r'<script\b(?P<attrs>[^>]*)>(?P<body>.*?)</script\s*>',re.I|re.S)
robots = re.compile(r'<meta\b[^>]*\bname=["\'](?:robots|yandex|googlebot)["\'][^>]*>',re.I)
marker = re.compile(r'<script\b[^>]*\bdata-elegso-privacy-config\b[^>]*>(.*?)</script>',re.I|re.S)

edition = json.loads((snapshot/"privacy-config.json").read_text())
def page(text):
    config = marker.search(text)
    def replace_script(match):
        attrs, body = match['attrs'], match['body']
        if 'data-elegso-privacy-config' in attrs:
            settings = dict(edition)
            settings.pop("analytics", None)
            return '<script type="application/json" data-elegso-privacy-config>'+json.dumps(settings,ensure_ascii=False).replace('<',r'\u003c')+'</script>'
        lowered = (attrs + body).lower()
        if any(host in lowered for host in tracked_hosts) and not ('application/ld+json' in attrs):
            return ''
        if '/assets/site-privacy.js' in attrs:
            return '<script defer src="/assets/cookie-notice.js"></script>'
        if '/assets/legal-privacy-config.js' in attrs:
            return ''
        return match[0]
    text = script.sub(replace_script, text)
    text = re.sub(r'<(?:link|img|iframe)\b[^>]*(?:one2click\.ru|mc\.yandex\.|googletagmanager\.com|top-fwz1\.mail\.ru)[^>]*>(?:</iframe>)?', '', text, flags=re.I)
    text = robots.sub('',text)
    text = text.replace('</head>','<meta name="robots" content="noindex, nofollow, noarchive"></head>',1)
    # Hypermedia links use the current host. Crawlers and structured metadata get absolute URLs.
    text = attribute.sub(lambda m:m['key']+'='+m['q']+(m['path'] or '/')+m['q'], text)
    text = external.sub('https://site.elegso.ru',text)
    text = re.sub(r'(<link\b(?=[^>]*\brel="canonical")[^>]*\bhref=")(/[^"]*)',r'\g<1>https://site.elegso.ru\2',text, flags=re.I)
    if config and 'src="/assets/cookie-notice.js"' not in text:
        raise ValueError("Cookie notice missing from legacy document")
    return text

def add_cookie_guide(html):
    actions = '<div class="eo-actions el-actions">'
    if html.count(actions) != 1:
        raise ValueError("Expected the actions of one published cookie document")
    # Keep in-document navigation separate from the public help bookmark.
    html = html.replace('id="choice"', 'id="document-choice"').replace('href="#choice"', 'href="#document-choice"')
    guide = """<section id="choice" class="eo-notice cookie-guide" tabindex="-1" aria-labelledby="cookie-guide-title">
      <h2 id="cookie-guide-title">О файлах cookie</h2>
      <p>Cookie — небольшие записи в вашем браузере. Например, по такой записи калькулятор задолженности находит ваш расчёт после обновления страницы.</p>
      <p>Нажмите «Принять», чтобы закрыть уведомление. Браузер запомнит ваш выбор. Если очистить данные сайта или зайти с другого устройства, уведомление появится снова.</p>
      <button type="button" class="eo-button" data-elegso-cookie-settings hidden>Открыть уведомление о cookie</button>
    </section>"""
    return html.replace(actions, guide + actions)

for base in (source,snapshot/'legal',snapshot):
    for path in base.rglob('*'):
        rel=path.relative_to(base)
        if base == snapshot and not (rel.parts[0]=='cases' or rel.as_posix()=='sitemap.xml'): continue
        if not path.is_file() or path.is_symlink(): continue
        if any(host in str(rel).lower() for host in tracked_hosts): continue
        if rel.as_posix() in {'assets/site-privacy.js','assets/legal-privacy-config.js','robots.production.txt'}: continue
        dest=output/rel
        dest.parent.mkdir(parents=True,exist_ok=True)
        if rel.as_posix()=='api/getfeed/index.html' or path.suffix in {'.json','.xml','.xsl'}:
            dest.write_text(external.sub('https://site.elegso.ru',path.read_text()))
        elif path.suffix.lower()=='.html':
            html = page(path.read_text())
            if rel.as_posix() == 'cookies/index.html':
                html = add_cookie_guide(html)
            dest.write_text(html)
        else:
            shutil.copyfile(path,dest)

# Include the same warning as the Astro catalog in the reference site's existing case stylesheet.
notice_css = Path(__file__).resolve().parents[2] / "src/styles/case-notice.css"
with (output / "assets/cases.css").open("a") as case_styles:
    case_styles.write("\n" + notice_css.read_text())

# The retired host only needs local preferences and the calculator session notice.
shutil.copyfile(Path(__file__).with_name("reference-cookie.js"), output/"assets/cookie-notice.js")
contact=output/'assets/contact-reveal.js'
text=contact.read_text()
text=text[:text.index('  const reported = new Set();')]+text[text.index('  function reveal('):]
text=re.sub(r'^.*\breport\(.*?;\s*$', '', text, flags=re.M)
contact.write_text(text)
theme=output/'assets/redesign/runtime.js'
theme.write_text(re.sub(r'^\s*//[^\n]*(?:contact tracker|elegsoTrackContactInterest)[^\n]*','',theme.read_text(),flags=re.M))
(output/'robots.txt').write_text('User-agent: *\nAllow: /\n')
print(f"Reference copy prepared with {sum(1 for p in output.rglob('*.html') if p.relative_to(output).as_posix()!='api/getfeed/index.html')} HTML files")
