import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIRoute } from 'astro';
import { siteHref } from '../../data/practice';

export const getStaticPaths = () => ['rss','announcements'].map(feed=>({params:{feed}}));
export const GET: APIRoute = ({params,site}) => {
  const xml = readFileSync(resolve('../www/articles', params.feed + '.xml'), 'utf8');
  // Feed item GUIDs identify the existing articles across host and frontend changes.
  const adjusted = xml.split(/(<guid\b[^>]*>.*?<\/guid>)/g).map((part,i)=>i%2 ? part :
    part.replace(/https:\/\/elegso\.ru(\/[^<"\s]*)/g, (_,path)=>site!.origin + siteHref(path))).join('');
  return new Response(adjusted, {headers:{'Content-Type':'application/rss+xml; charset=utf-8'}});
};
