import { engine, engineName } from '../../calculator/reports.mjs';
export const getStaticPaths = () => [{ params: { asset: engineName } }];
export const GET = () => new Response(engine, { headers: { 'Content-Type': 'text/javascript; charset=utf-8' } });
