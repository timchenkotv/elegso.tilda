import sheet from '../../../../www/assets/rss.xsl?raw';
export const GET = () => new Response(sheet, {headers:{'Content-Type':'application/xml'}});
