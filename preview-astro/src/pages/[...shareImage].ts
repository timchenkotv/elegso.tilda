import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { APIRoute } from 'astro';
import { shareImages } from '../data/seo';

export function getStaticPaths() {
  return shareImages.filter(path => !path.startsWith('/assets/publications/'))
    .map(path => ({ params: { shareImage: path.slice(1) } }));
}

export const GET: APIRoute = ({params}) => new Response(
  readFileSync(resolve('../www', params.shareImage!))
);
