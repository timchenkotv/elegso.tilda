import type { SiteLink } from './navigation';
import { siteHref } from './practice';
import { companyLogo } from './seo';

export const schemaText = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

function localize(value: unknown, origin: URL): unknown {
  if (typeof value === 'string' && /^https?:\/\/(?:www\.)?elegso\.ru(?:\/|$)/.test(value))
    return new URL(siteHref(value), origin).href;
  if (Array.isArray(value)) return value.map(item => localize(item, origin));
  if (value !== null && typeof value === 'object')
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localize(item, origin)]));
  return value;
}

export function pageSchema(url: URL, title: string, description: string, trail: SiteLink[], image: URL, original: Record<string, unknown>[] = []) {
  const absolute = (path: string) => new URL(path, url).href;
  const organization = absolute('/#organization');
  const graph: Record<string, unknown>[] = [
    {'@type': ['LegalService', 'Organization'], '@id': organization, name: 'Юридическая компания «ЭЛЕГСО»',
      legalName: 'ООО «ЮК ЭЛЕГСО»', url: absolute('/'), logo: absolute(companyLogo), image: image.href,
      telephone: '+7 (495) 822-19-20', email: 'mail@elegso.ru',
      address: {'@type': 'PostalAddress', addressCountry: 'RU', addressLocality: 'Москва', streetAddress: 'ул. Бутлерова, 17, БЦ Neo Geo, блок С, офис С01'}},
    {'@type': 'WebPage', '@id': url.href+'#page', url: url.href, name: title, description, inLanguage: 'ru-RU',
      isPartOf: {'@id': absolute('/#website')}, publisher: {'@id': organization}},
    {'@type': 'BreadcrumbList', itemListElement: trail.map((item, index) => ({
      '@type': 'ListItem', position: index+1, name: item.label, item: absolute(item.url),
    }))},
  ];
  if (url.pathname === '/') graph.push({'@type': 'WebSite', '@id': absolute('/#website'), url: url.href, name: 'ЭЛЕГСО', inLanguage: 'ru-RU', publisher: {'@id': organization}});
  for (const item of original) {
    const localized = localize(item, url) as Record<string, unknown>;
    if (item['@type'] === 'CollectionPage') {
      Object.assign(graph[1], localized, {'@id': url.href+'#page', url: url.href});
    } else {
      graph.push(localized);
    }
  }
  return {'@context': 'https://schema.org', '@graph': graph};
}
