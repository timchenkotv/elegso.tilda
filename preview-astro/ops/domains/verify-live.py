"""Check the activated domain pair over real HTTPS without writing visitor or calculator data."""
import hashlib
import json
import runpy
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote, urljoin, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener
from urllib.error import HTTPError
from xml.etree import ElementTree as ET

ROOT=Path(__file__).resolve().parents[2]
OUT=Path(sys.argv[1])
sys.path.insert(0,str(ROOT/'scripts'))
inventory=runpy.run_path(str(ROOT/'scripts/verify-public-routes.py'))
moves=json.loads((ROOT/'src/data/route-moves.json').read_text())
case_data=json.loads((ROOT/'src/data/published-practice.json').read_text())
aliases=json.loads((ROOT.parent/'ops/nginx/legacy-redirects.json').read_text())
domain='https://elegso.ru'
reference='https://site.elegso.ru'
class Direct(HTTPRedirectHandler):
    def redirect_request(self,*args):return None
def get(base,path,method='GET',headers=None,body=None):
    req=Request(quote(base+path,safe=':/?&=+%#'),method=method,data=body,
                headers={'Accept-Encoding':'identity','User-Agent':'ELEGSO-Public-Release-Check/1.0',**(headers or {})})
    try: res=build_opener(Direct).open(req,timeout=15)
    except HTTPError as err: res=err
    with res:return res.status,res.headers,res.read()
def urls(base):
    status,head,data=get(base,'/sitemap.xml');assert status==200
    locs=[el.text for el in ET.fromstring(data).iterfind('.//{*}loc')]
    assert all(urlsplit(loc).netloc==urlsplit(base).netloc for loc in locs)
    return {urlsplit(loc).path for loc in locs}
primary,old=urls(domain),urls(reference)
assert {moves.get(path,path) for path in old} <= primary
def document(job):
    name,base,page=job
    rel=page.relative_to(OUT/name).as_posix()
    if rel=='api/getfeed/index.html':return
    route='/'+rel.removesuffix('index.html')
    status,h,raw=get(base,route)
    if name=='legacy' and status==301:
        assert route not in old and 'noindex' in h.get('X-Robots-Tag',''),route
        follow=urlsplit(urljoin(reference,h['Location']))
        assert follow.netloc=='site.elegso.ru' and get(reference,follow.path,'HEAD')[0]==200,route
        return
    assert status==200 and hashlib.sha256(raw).digest()==hashlib.sha256(page.read_bytes()).digest(),(base,route,status)
    if name=='legacy': assert 'noindex' in h.get('X-Robots-Tag',''),route
    if name=='astro' and route in primary: assert 'noindex' not in h.get('X-Robots-Tag',''),route
def redirection(pair):
    old,target=pair
    suffix='?utm_source=qa&yclid=42'
    status,h,_=get(domain,old+suffix,'HEAD')
    assert status==301 and urljoin(domain,h['Location'])==domain+target+suffix,(old,status,h.get('Location'))
def resource(pair):
    base,path=pair
    status,h,_=get(base,path,'HEAD')
    assert status==200 and (h.get_content_type()=='application/pdf' if path.endswith('.pdf') else h.get_content_type().startswith('image/')),(base,path,status)
pages=[(name,base,f) for name,base in [('astro',domain),('legacy',reference)] for f in (OUT/name).rglob('*.html')]
files={doc['url'] for row in case_data for doc in row['materials']}
images={row['illustration'][k] for row in case_data if row['illustration'] for k in ('full','src')}
redirects=inventory['build_redirects'](moves,aliases)
with ThreadPoolExecutor(max_workers=5) as pool:
    for fn,items in ((document,pages),(redirection,redirects.items()),(resource,[(b,p) for b in (domain,reference) for p in files|images])):
        list(pool.map(fn,items))
for base in (domain,reference):
    for path in ('/api/calc/health','/calculator-data/health','/calc_nst/service/health'):
        assert get(base,path)[0]==200,(base,path)
    status,h,raw=get(base,'/api/privacy/consent','POST',{'Content-Type':'application/json','Origin':base},b'{}')
    assert status==400 and json.loads(raw)['error']=='invalid_consent',(base,status)
    for path in ('/api/getfeed/','/cases/search-index.json','/cases/carousel.json'):
        status,h,raw=get(base,path);assert status==200 and json.loads(raw),(base,path)
    assert get(base,'/elegso-release-missing-page-qa/')[0]==404
assert get(domain,'/admin/')[0]==401
assert get(reference,'/assets/site-privacy.js')[0]==404
assert get(reference,'/_external/mc.yandex.ru/metrika/tag.js')[0]==404
assert get('https://www.elegso.ru','/leasing_lawyer/?x=1','HEAD')[1]['Location']==domain+'/leasing_lawyer/?x=1'
for host in ('http://elegso.ru','http://www.elegso.ru'):
    path='/contacts/?utm_source=check&x=1'
    status, headers, _ = get(host, path, 'HEAD')
    assert status in (301, 308) and headers.get('Location') == domain+path, (host, status, headers.get('Location'))
assert b'Sitemap: https://elegso.ru/sitemap.xml' in get(domain,'/robots.txt')[2]
print(f'{len(primary)} indexed sitemap addresses; all {len(old)} previous addresses; {len(redirects)} permanent routes; {len(files)} PDFs and {len(images)} illustrations on both domains. HTTP checks passed.')
