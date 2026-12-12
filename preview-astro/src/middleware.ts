import { defineMiddleware } from 'astro:middleware';
import { maskContacts } from '../scripts/mask-contacts.mjs';

// Production runs the same transform after the editorial content has been merged.
export const onRequest = defineMiddleware(async (_, next) => {
  const response = await next();
  if (!import.meta.env.DEV || !response.headers.get('Content-Type')?.includes('text/html')) return response;
  return new Response(maskContacts(await response.text()), response);
});
