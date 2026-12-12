import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { APIRoute } from 'astro';

const directory = resolve('../www/assets/publications');
export function getStaticPaths() {
  return readdirSync(directory).filter(name => name.endsWith('.webp')).map(image => ({params:{image}}));
}
export const GET: APIRoute = ({params}) => new Response(readFileSync(join(directory, params.image!)), {
  headers:{'Content-Type':'image/webp'},
});
