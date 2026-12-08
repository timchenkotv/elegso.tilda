import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

// Only read the published, anonymous static projection. A verified mirror is also usable offline.
const source = process.argv[2];
const project = fileURLToPath(new URL('../', import.meta.url));
const media = resolve(project, 'public/case-media');
async function load(path) {
  if (source) return readFile(resolve(source, '.' + path));
  const response = await fetch('https://elegso.ru' + path, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  return Buffer.from(await response.arrayBuffer());
}

await mkdir(media, { recursive: true });
const feed = JSON.parse(await load('/cases/carousel.json'));
if (feed.version !== 1 || !Array.isArray(feed.items) || !feed.items.length) throw new Error('Invalid public case feed');
const cases = [];
for (const item of feed.items) {
  const { slug, title, category, outcome_label: outcome, case_number: number, formatted_date: date,
    protected_interest_label: amount, document_date: isoDate } = item;
  if (!/^[a-z0-9-]+$/.test(slug) || item.url !== '/cases/' + slug + '/' || !title || !outcome) throw new Error('Incomplete public case: ' + slug);
  const topics = [];
  const subject = [category, title].join(' ');
  if (/лизинг|leasing/i.test(subject)) topics.push('leasing');
  if (/банкрот|несостоятельн|конкурсн|арбитражн.{0,12}управляющ/i.test(subject)) topics.push('bankruptcy');
  if (/международ|иностран|трансгран|экзекватур|international|exequatur/i.test(subject)) topics.push('international');

  let thumb = null;
  if (item.illustration) {
    const path = item.illustration.url;
    const valid = path.startsWith(item.url) && /^illustration-([a-f0-9]{64})\.(?:jpe?g|webp|png)$/.exec(path.slice(item.url.length));
    if (!valid) throw new Error('Invalid public illustration: ' + slug);
    const original = await load(path);
    if (createHash('sha256').update(original).digest('hex') !== valid[1]) throw new Error('Illustration checksum: ' + slug);
    const filename = valid[1].slice(0, 24) + '.webp';
    await sharp(original).rotate().resize({ width: 560, height: 320, fit: 'cover', position: 'attention' })
      .webp({ quality: 72, effort: 5 }).toFile(resolve(media, filename));
    thumb = '/case-media/' + filename;
  }
  cases.push({ slug, title, outcome, number, date, isoDate, amount, topics, thumb });
}

const output = resolve(project, 'src/data/cases.json');
await writeFile(output + '.tmp', JSON.stringify(cases, null, 2) + '\n');
await rename(output + '.tmp', output);
console.log(`Saved ${cases.length} published cases, including ${cases.filter(c => c.topics.includes('leasing')).length} leasing cases.`);
