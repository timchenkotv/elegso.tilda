import type { APIRoute } from 'astro';
import original from '../../../www/sitemap.xml?raw';
import { cases, caseUrl, libraryUrl } from '../data/catalog';
import { topics, pathFor, siteHref, hub } from '../data/practice';
import { technologyPage, researchPage } from '../data/navigation';
import { taxLinks, vatCase } from '../data/tax-links';

export const GET: APIRoute = ({site}) => {
  const paths = new Set([
    ...Array.from(original.matchAll(/<loc>([^<]+)<\/loc>/g), m=>siteHref(new URL(m[1]).pathname)),
    '/cases/', ...cases.map(c=>caseUrl(c.slug)), ...topics.map(pathFor),
    ...Object.values(taxLinks).map(page => page.url), vatCase.url,
    '/practices/', '/about/', '/team/', technologyPage.url, researchPage.url, hub+'praktika/', libraryUrl, hub+'stoimost/',
  ]);
  return new Response('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    [...paths].sort().map(path=>'<url><loc>'+new URL(path,site).href+'</loc></url>').join('') + '</urlset>',
    {headers:{'Content-Type':'application/xml; charset=utf-8'}});
};
