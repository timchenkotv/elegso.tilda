import publishedConfig from '../../../../www/assets/legal-privacy-config.js?raw';

export function GET() {
  return new Response(publishedConfig, { headers: { 'Content-Type': 'application/javascript; charset=utf-8' } });
}
