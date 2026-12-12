import metadata from './published-seo.json';
import moves from './route-moves.json';

type Entity = Record<string, unknown>;
interface PublishedSeo {
  title: string;
  description: string;
  h1: string;
  image: string;
  type: string;
  ogTitle?: string;
  ogDescription?: string;
  entities?: Entity[];
  verification?: Record<string,string>;
}
const source: Record<string, PublishedSeo> = metadata;
const transferred = new Map(Object.entries(moves).map(([from, to]) => [to, from]));
// The historical /oferta-fiz/ is already an alias of the original /oferta/ edition.
export function publishedSeo(path: string) {
  return source[path] ?? source[transferred.get(path) ?? ''];
}

export const companyLogo = '/_external/static.tildacdn.com/tild6636-3836-4134-b236-373062316464/_v6_.png';
export const shareImages = [...new Set([companyLogo, ...Object.values(source).map(page => page.image)])];
