import { defineConfig } from 'astro/config';

export default defineConfig({
  site: 'https://site.elegso.ru',
  output: 'static',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'never' },
});
