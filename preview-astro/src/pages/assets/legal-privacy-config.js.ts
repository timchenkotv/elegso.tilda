import { policy } from '../../data/privacy';

export function GET() {
  const json = JSON.stringify(policy).replaceAll('<', '\\u003c');
  return new Response(`window.__elegsoPublishedPrivacyConfig=${json};\n`, { headers: { 'Content-Type': 'application/javascript; charset=utf-8' } });
}
