import { defineConfig } from 'astro/config';

export default defineConfig({
  site: process.env.ELEGSO_SITE_ORIGIN || 'https://site.elegso.ru',
  output: 'static',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'never' },
});
