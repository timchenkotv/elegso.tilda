import publicFeed from '../../../../www/api/getfeed/index.html?raw';
export function GET() {
  return new Response(publicFeed, { headers: { 'Content-Type': 'application/json' } });
}
