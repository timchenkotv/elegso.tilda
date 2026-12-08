import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { designHead, designVersion } from '../scripts/site-shell.mjs';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url));
const manifest = JSON.parse(read('config/architecture-themis-v1.json'));
const sha256 = data => createHash('sha256').update(data).digest('hex');

test('Themis artwork and optimized derivatives match the saved generation manifest', () => {
  for (const asset of [manifest.original, ...manifest.derivatives]) {
    const bytes = read(asset.path);
    assert.equal(bytes.length, asset.bytes, asset.path);
    assert.equal(sha256(bytes), asset.sha256, asset.path);
  }
  assert.ok(manifest.derivatives[0].bytes < 120000);
  assert.ok(manifest.derivatives[1].bytes < 32000);
  assert.equal(sha256(read(manifest.editTarget.path)), manifest.editTarget.sha256);
  assert.ok(manifest.prompt.length > 2000);
});

test('shared backgrounds use Themis with separate mobile artwork and tablet focal point', () => {
  const reference = read('www/assets/redesign/reference.css').toString();
  const editorial = read('www/assets/redesign/editorial-theme.css').toString();
  assert.match(reference, /architecture-themis-v1\.webp/);
  assert.match(reference, /architecture-themis-v1-720\.webp/);
  assert.match(reference, /--themis-focus-y:14%/);
  assert.match(reference, /\.hero-scene__image\{[^}]*background-position:center var\(--themis-focus-y\)/);
  assert.match(reference, /min-width:768px\) and \(max-width:1023px\).*background-position:80% center/);
  assert.match(reference, /background-position:80% bottom/);
  for (const hero of ['cases-hero', 'case-hero', 'ep-hero', 'ep-article-head', 'eo-hero']) {
    const rule = editorial.match(new RegExp('\\.' + hero + ' \\{[^}]*architecture-themis-v1[^}]*\\}'))?.[0];
    assert.ok(rule?.includes('80% var(--themis-focus-y) / cover'), hero);
  }
  assert.doesNotMatch(editorial, /architecture-hero\.webp/);
});

test('shared assets are cache-busted and social previews use the new scene', () => {
  assert.match(designVersion, /^\d{8}-emerald-\d+$/);
  const head = designHead({ title: 'ЭЛЕГСО', description: '', route: '/' });
  assert.match(head, /architecture-themis-v1\.webp/);
  assert.ok(head.includes('motion.js?v=' + designVersion));
  for (const route of ['leasing_lawyer/index.html', 'calc_nst/index.html', 'oferta/index.html']) {
    assert.ok(read(`www/${route}`).toString().includes('reference.css?v=' + designVersion), route);
  }
});
