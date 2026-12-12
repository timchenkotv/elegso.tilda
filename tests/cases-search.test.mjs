import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

const runtime = readFileSync(new URL('../www/assets/cases.js', import.meta.url), 'utf8');

function catalogue(fetchResult) {
  const listeners = {};
  const input = { value: '', addEventListener(name, handler) { listeners['input:' + name] = handler; } };
  const category = { value: '', addEventListener(name, handler) { listeners['category:' + name] = handler; } };
  const cards = [
    { id: 'case-first', textContent: 'Первое дело о лизинге', hidden: false,
      getAttribute(name) { return name === 'data-category' ? 'Лизинг' : null; } },
    { id: 'case-second', textContent: 'Второе дело о банкротстве', hidden: false,
      getAttribute(name) { return name === 'data-category' ? 'Банкротство' : null; } },
  ];
  const grid = { busy: false, setAttribute() { this.busy = true; }, removeAttribute() { this.busy = false; } };
  const found = { textContent: '2' };
  const noResults = { hidden: true };
  const elements = {
    '[data-cases-search]': input, '[data-cases-category]': category,
    '[data-cases-grid]': grid, '[data-cases-found]': found,
    '[data-cases-no-results]': noResults, '[data-case-strip]': null,
  };
  const root = {
    querySelector(selector) { return elements[selector] ?? null; },
    querySelectorAll(selector) { return selector === '[data-case-card]' ? cards : []; },
    addEventListener() {},
  };
  let fetches = 0;
  const window = {
    fetch() { fetches += 1; return fetchResult(); },
    addEventListener() {},
  };
  const document = {
    readyState: 'complete',
    querySelector(selector) { return selector === '[data-cases-index]' ? root : null; },
    querySelectorAll() { return []; },
    addEventListener() {},
  };
  runInNewContext(runtime, { window, document, URL, Map, Set });
  return { input, category, cards, grid, found, noResults, listeners, get fetches() { return fetches; } };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

test('catalogue loads full-text index only after search, retaining category filter', async () => {
  const index = { version: 1, items: [
    { slug: 'first', search: 'первое дело редкая стратегия лизинг' },
    { slug: 'second', search: 'второе дело банкротство' },
  ] };
  const page = catalogue(() => Promise.resolve({
    ok: true, url: 'https://elegso.ru/cases/search-index.json',
    text: () => Promise.resolve(JSON.stringify(index)),
  }));
  assert.equal(page.fetches, 0);
  page.category.value = 'Банкротство';
  page.listeners['category:change']();
  assert.equal(page.fetches, 0);
  assert.deepEqual(page.cards.map(card => card.hidden), [true, false]);

  page.category.value = '';
  page.input.value = 'редкая стратегия';
  page.listeners['input:input']();
  assert.equal(page.fetches, 1);
  assert.equal(page.grid.busy, true);
  await flush();
  assert.equal(page.grid.busy, false);
  assert.deepEqual(page.cards.map(card => card.hidden), [false, true]);
  assert.equal(page.found.textContent, '1');

  page.input.value = 'неизвестный термин';
  page.listeners['input:input']();
  assert.equal(page.fetches, 1);
  assert.equal(page.found.textContent, '0');
  assert.equal(page.noResults.hidden, false);
});

test('catalogue keeps visible-text search usable if index request fails', async () => {
  const page = catalogue(() => Promise.reject(new Error('offline')));
  page.input.value = 'лизинге';
  page.listeners['input:input']();
  await flush();
  assert.equal(page.fetches, 1);
  assert.deepEqual(page.cards.map(card => card.hidden), [false, true]);
  assert.equal(page.grid.busy, false);
});
