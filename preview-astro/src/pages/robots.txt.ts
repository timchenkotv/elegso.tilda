import production from '../../../www/robots.production.txt?raw';
import type { APIRoute } from 'astro';

export const GET: APIRoute = ({site}) => new Response(site?.hostname === 'elegso.ru' ? production :
  'User-agent: *\nAllow: /\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
