import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { applyPrivacyAnalytics, privacyInventory, validatePrivacyConfig, loadPrivacyBuild, publicHtmlFiles } from '../scripts/privacy-analytics.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(root, 'config/site-privacy.json'), 'utf8'));
const runtimeCode = fs.readFileSync(path.join(root, 'www/assets/site-privacy.js'), 'utf8');
const build = { config, assetVersion: 'test123' };

function node() {
  const events = new Map();
  return {
    events, attrs: {}, children: [], textContent: '', isConnected: true, hidden: false, checked: false,
    setAttribute(name, value) { this.attrs[name] = value; },
    getAttribute(name) { return this.attrs[name] ?? null; },
    hasAttribute(name) { return Object.hasOwn(this.attrs, name); },
    removeAttribute(name) { delete this.attrs[name]; },
    toggleAttribute(name, force) { if (force) this.attrs[name] = ''; else delete this.attrs[name]; },
    addEventListener(name, callback) { events.set(name, [...(events.get(name) || []), callback]); },
    emit(name, event = {}) { (events.get(name) || []).forEach(callback => callback(event)); },
    appendChild(child) { this.children.push(child); child.parentNode = this; },
    remove() { if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(item => item !== this); },
    focus() { this.focused = true; },
  };
}

function runtime({ inline = config, published = null, stored = null, storageBlocked = false, cookie = '', cookiesBlocked = false } = {}) {
  const calls = [];
  const requests = [];
  const storage = new Map(stored ? [[config.storageKey, JSON.stringify(stored)]] : []);
  const head = node();
  const body = node();
  const controls = new Map();
  const document = Object.assign(node(), {
    head, body, title: 'Калькулятор неустойки', referrer: 'https://yandex.ru/search/?text=private-query',
    querySelector(selector) {
      if (selector === '[data-elegso-privacy-config]') return { textContent: JSON.stringify(inline) };
      if (selector === 'script[data-elegso-always-on-metrika]') return head.children.find(item => item.attrs['data-elegso-always-on-metrika']) || null;
      return null;
    },
    createElement(tag) {
      const result = node(); result.tagName = tag;
      if (tag === 'section') {
        for (const key of ['analytics', 'settings', 'status', 'accept', 'reject', 'save', 'close', 'dismiss', 'notice', 'title', 'expand']) controls.set(`[data-esp-${key}]`, node());
        controls.get('[data-esp-expand]').hidden = true;
        controls.set('[id="esp-options"]', Object.assign(node(), { hidden: true }));
        result.querySelector = selector => controls.get(selector);
      }
      return result;
    },
  });
  Object.defineProperty(document, 'cookie', {
    get() { return cookiesBlocked ? '' : cookie; },
    set(value) { if (!cookiesBlocked) cookie = value.split(';')[0]; },
  });
  const window = Object.assign(node(), {
    scrollY: 0,
    location: {
      href: 'https://elegso.ru/calc_nst/?private=value#report', origin: 'https://elegso.ru', pathname: '/calc_nst/',
      assigned: '', assign(value) { this.assigned = value; },
    },
    localStorage: {
      getItem(key) { if (storageBlocked) throw new Error('blocked'); return storage.get(key) ?? null; },
      setItem(key, value) { if (storageBlocked) throw new Error('blocked'); storage.set(key, value); },
    },
    crypto: { randomUUID },
    fetch(url, options) { requests.push({ url, options, payload: JSON.parse(options.body) }); return Promise.resolve({ ok: true }); },
  });
  if (published) window.__elegsoPublishedPrivacyConfig = published;
  vm.runInNewContext(runtimeCode, { window, document, URL, Date, Uint8Array });
  return {
    window, document, calls, controls, storage, requests, panel: body.children[0],
    click(name) { controls.get(`[data-esp-${name}]`).emit('click'); },
    openSettings() {
      const trigger = node();
      document.emit('click', { target: { closest: () => trigger }, preventDefault() {} });
      return trigger;
    },
    loader() { return head.children.find(item => item.tagName === 'script'); },
    finishLoad() {
      const loader = this.loader();
      assert.ok(loader);
      window.ym = (...args) => calls.push(args);
      loader.emit('load');
    },
  };
}

test('every page view requests Yandex Metrika immediately while a new visitor sees the consent panel', () => {
  const state = runtime();
  const loader = state.loader();
  assert.ok(loader);
  assert.equal(loader.src, 'https://mc.yandex.ru/metrika/tag.js');
  assert.equal(loader.async, true);
  assert.equal(loader.attrs['data-elegso-always-on-metrika'], '87831358');
  assert.equal(state.window.__elegsoMetrikaMode, 'always-on');
  assert.equal(typeof state.window.ym, 'function');
  assert.equal(state.panel.hidden, false);
  assert.match(state.panel.innerHTML, /data-esp-accept>Принять все/);
  assert.match(state.panel.innerHTML, /data-esp-reject>Отклонить/);
  assert.equal(state.requests.length, 0);
});

test('loaded counter sends one sanitized page view with approved features disabled', () => {
  const state = runtime();
  state.finishLoad();
  assert.equal(state.calls.length, 2);
  const [init, hit] = state.calls;
  assert.equal(init[0], 87831358);
  assert.equal(init[1], 'init');
  assert.equal(init[2].defer, true);
  for (const key of ['webvisor', 'clickmap', 'trackLinks', 'accurateTrackBounce', 'ecommerce', 'trackHash', 'childIframe', 'triggerEvent', 'sendTitle']) assert.equal(init[2][key], false, key);
  assert.deepEqual(JSON.parse(JSON.stringify(hit)), [87831358, 'hit', 'https://elegso.ru/calc_nst/', { title: 'Калькулятор неустойки', referer: 'https://yandex.ru/search/' }]);
  assert.ok(!JSON.stringify(state.calls).includes('private'));
});

test('stale published opt-in setting cannot gate the always-on runtime', () => {
  const stale = { ...config, analytics: { ...config.analytics, defaultEnabled: false } };
  const state = runtime({ published: stale });
  assert.ok(state.loader());
  state.finishLoad();
  assert.equal(state.calls[0][1], 'init');
  assert.equal(state.calls[1][1], 'hit');
});

test('contact-interest goals are available after load and never accept contact values', () => {
  const state = runtime();
  assert.equal(state.window.elegsoTrackContactInterest('phone', 'click'), false);
  state.finishLoad();
  assert.equal(state.window.elegsoTrackContactInterest('phone', 'movement'), true);
  assert.equal(state.window.elegsoTrackContactInterest('email', 'tap'), true);
  assert.equal(state.window.elegsoTrackContactInterest('mail@elegso.ru', 'click'), false);
  assert.deepEqual(state.calls.slice(-2).map(call => [call[1], call[2], call[3].contact_type, call[3].interaction]), [
    ['reachGoal', 'contact_interest', 'phone', 'movement'],
    ['reachGoal', 'contact_interest', 'email', 'tap'],
  ]);
});

test('acceptance and rejection persist the panel choice but never gate analytics', () => {
  const state = runtime();
  assert.ok(state.loader());
  state.click('reject');
  assert.equal(state.panel.hidden, true);
  assert.equal(JSON.parse(state.storage.get(config.storageKey)).analytics, false);
  assert.equal(state.requests.length, 1);
  assert.equal(state.requests[0].url, '/api/privacy/consent');
  state.finishLoad();
  assert.equal(state.calls[0][1], 'init');
  assert.equal(state.calls[1][1], 'hit');
  assert.equal(state.window.elegsoTrackContactInterest('phone', 'click'), true);
  const second = runtime();
  second.click('accept');
  assert.equal(JSON.parse(second.storage.get(config.storageKey)).analytics, true);
  assert.ok(second.loader());
});

test('unanswered cookie notice shrinks on scroll and remains reopenable', () => {
  const state = runtime();
  assert.equal(state.panel.hidden, false);
  state.window.scrollY = 400;
  state.window.emit('scroll');
  assert.ok(Object.hasOwn(state.panel.attrs, 'data-collapsed'));
  assert.equal(state.controls.get('[data-esp-expand]').hidden, false);
  state.click('expand');
  assert.equal(Object.hasOwn(state.panel.attrs, 'data-collapsed'), false);
  state.click('reject');
  assert.equal(state.panel.hidden, true);
  assert.ok(state.loader());
});

test('either durable store keeps acceptance and refusal across pages; blocked storage is reported', () => {
  for (const action of ['accept', 'reject']) {
    const first = runtime({ storageBlocked: true });
    first.click(action);
    assert.equal(first.panel.hidden, true);
    assert.match(first.document.cookie, /^__Host-elegso-cookie-choice=/);
    assert.ok(!first.document.cookie.includes(first.requests[0].payload.choice_id));
    const next = runtime({ cookie: first.document.cookie, storageBlocked: true });
    assert.equal(next.panel.hidden, true);
    next.openSettings();
    assert.equal(next.controls.get('[data-esp-analytics]').checked, action === 'accept');
    assert.equal(next.requests.length, 0);

    const localOnly = runtime({ cookiesBlocked: true });
    localOnly.click(action);
    const stored = JSON.parse(localOnly.storage.get(config.storageKey));
    assert.equal(runtime({ stored, cookiesBlocked: true }).panel.hidden, true);
  }
  const blocked = runtime({ storageBlocked: true, cookiesBlocked: true });
  blocked.click('accept');
  blocked.window.emit('focus');
  assert.equal(blocked.panel.hidden, false);
  assert.match(blocked.controls.get('[data-esp-status]').textContent, /не разрешил сохранить/);
});

test('an existing choice keeps its expiry; stale and expired editions prompt for a new choice', () => {
  const day = 86400000, now = Date.now();
  const stored = { version: config.consentVersion, necessary: true, analytics: true, choiceId: randomUUID(),
    updatedAt: new Date(now - day).toISOString(), expiresAt: new Date(now + 3 * day).toISOString() };
  const old = runtime({ stored });
  const cookie = old.document.cookie;
  const restored = runtime({ cookie });
  const copy = JSON.parse(restored.storage.get(config.storageKey));
  assert.equal(copy.updatedAt, stored.updatedAt);
  assert.equal(copy.expiresAt, stored.expiresAt);
  assert.equal(restored.requests.length, 0);
  const revised = runtime({ stored, cookie, published: { ...config, consentVersion: 'new-edition' } });
  assert.equal(revised.panel.hidden, false);
  const expired = { ...stored, expiresAt: new Date(now - 1000).toISOString() };
  const expiredCookie = '__Host-elegso-cookie-choice=' + encodeURIComponent(JSON.stringify(
    [config.consentVersion, true, Date.parse(expired.updatedAt), Date.parse(expired.expiresAt)]));
  assert.equal(runtime({ stored: expired, cookie: expiredCookie }).panel.hidden, false);

  const newer = runtime({ storageBlocked: true });
  newer.click('reject');
  const revisedTab = runtime({ stored, cookie: newer.document.cookie });
  assert.equal(JSON.parse(revisedTab.storage.get(config.storageKey)).analytics, false);
  old.document.cookie = newer.document.cookie;
  old.window.emit('pageshow', { persisted: true });
  old.openSettings();
  assert.equal(old.controls.get('[data-esp-analytics]').checked, false);
});

test('stored choice hides the automatic panel while footer settings can reopen it', () => {
  const now = Date.now();
  const stored = { version: config.consentVersion, necessary: true, analytics: false, choiceId: randomUUID(),
    updatedAt: new Date(now).toISOString(), expiresAt: new Date(now + 86400000).toISOString() };
  const state = runtime({ stored });
  assert.equal(state.panel.hidden, true);
  const trigger = state.openSettings();
  assert.equal(state.panel.hidden, false);
  assert.equal(state.controls.get('[id="esp-options"]').hidden, false);
  state.click('dismiss');
  assert.equal(state.panel.hidden, true);
  assert.equal(trigger.focused, true);
  assert.ok(state.loader());
});

test('runtime is idempotent and rejects unknown counters or behavioral options', () => {
  const state = runtime();
  vm.runInNewContext(runtimeCode, { window: state.window, document: state.document, URL, Date, Uint8Array });
  assert.equal(state.document.head.children.length, 1);
  for (const analytics of [
    { ...config.analytics, counterId: 1 },
    { ...config.analytics, provider: 'google' },
    { ...config.analytics, webvisor: true },
  ]) {
    const invalid = runtime({ inline: { ...config, analytics } });
    assert.equal(invalid.document.head.children.length, 0);
    assert.equal(invalid.window.__elegsoPrivacyInitialized, undefined);
  }
});

test('configuration accepts the legacy CMS flag but rejects unknown modes and behavioral tracking', () => {
  assert.equal(validatePrivacyConfig(config), config);
  for (const analytics of [
    { ...config.analytics, provider: 'google' },
    { ...config.analytics, webvisor: true },
    { ...config.analytics, defaultEnabled: 'false' },
  ]) assert.throws(() => validatePrivacyConfig({ ...config, analytics }));
  assert.doesNotThrow(() => validatePrivacyConfig({ ...config, analytics: { ...config.analytics, defaultEnabled: false } }));
});

test('Tilda UTM autosave is disabled idempotently without removing UI helpers', () => {
  const original = '<html><head></head><body><div id="allrecords" data-tilda-cookie="yes"><p>Text</p></div><script src="/_external/static.tildacdn.com/js/tilda-events-1.0.min.js"></script></body></html>';
  const result = applyPrivacyAnalytics(original, build);
  assert.match(result, /id="allrecords" data-tilda-cookie="no"/);
  assert.ok(result.includes('tilda-events-1.0.min.js'));
  assert.equal(applyPrivacyAnalytics(result, build), result);
});

test('cleanup removes legacy executable trackers and pixels while preserving documents and local assets', () => {
  const html = `<html><head><link rel="preconnect" href="https://fonts.gstatic.com"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Ubuntu"><script src="https://www.googletagmanager.com/gtag/js?id=G-123"></script><script>gtag('config','G-123');</script><script>var _tmr=[];_tmr.push({id:3662487});</script><script>ym(87831358,'init',{webvisor:true});</script><script>setTimeout(()=>load('/_external/static.tildacdn.com/js/tilda-stat-1.0.min.js'),2000)</script><script type="application/ld+json">{"citation":"https://www.google.com/legal"}</script></head><body><p>Текст договора</p><a href="https://www.google.com/legal">Источник статьи</a><img src="/_external/example/google-shaped-logo.png"><script>const API=location.origin+'/calc_nst/service';</script><noscript><div><img src="https://mc.yandex.ru/watch/87831358"></div></noscript><noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-PBV2TC8"></iframe></noscript></body></html>`;
  const result = applyPrivacyAnalytics(html, build);
  assert.equal(privacyInventory(result).resources.length, 0);
  assert.equal(privacyInventory(result).inlineTrackers.length, 0);
  assert.ok(result.includes('<p>Текст договора</p>'));
  assert.ok(result.includes('<a href="https://www.google.com/legal">Источник статьи</a>'));
  assert.ok(result.includes('/_external/example/google-shaped-logo.png'));
  assert.ok(result.includes("const API=location.origin+'/calc_nst/service'"));
  assert.equal((result.match(/data-elegso-privacy-config/g) || []).length, 1);
  assert.equal(applyPrivacyAnalytics(result, build), result);
});

test('all current pages can be cleaned idempotently in memory with no article text mutation', async () => {
  const bundle = await loadPrivacyBuild(root);
  for (const filename of await publicHtmlFiles(path.join(root, 'www'))) {
    const original = fs.readFileSync(filename, 'utf8');
    const cleaned = applyPrivacyAnalytics(original, bundle);
    assert.equal(applyPrivacyAnalytics(cleaned, bundle), cleaned, filename);
    assert.equal(privacyInventory(cleaned).inlineTrackers.length, 0, filename);
    assert.equal(privacyInventory(cleaned).resources.length, 0, filename);
    const article = original.match(/<article class="(?:eo-document|ep-article)[^>]*>[\s\S]*?<\/article>/)?.[0];
    if (article) assert.ok(cleaned.includes(article), filename);
  }
});

test('local fonts and future case/finalize generators cannot reintroduce Google Fonts', () => {
  const fonts = fs.readFileSync(path.join(root, 'www/assets/site-fonts.css'), 'utf8');
  assert.ok(!/https?:|@import/.test(fonts));
  for (const match of fonts.matchAll(/url\('([^']+)'\)/g)) assert.ok(fs.existsSync(path.join(root, 'www', match[1])));
  for (const face of ['Ubuntu-Light', 'Ubuntu-Regular', 'Ubuntu-Medium', 'Ubuntu-Bold', 'Ubuntu-LightItalic', 'Ubuntu-Italic', 'Ubuntu-MediumItalic', 'Ubuntu-BoldItalic', 'Prata-Regular']) {
    const woff = `/assets/fonts/${face}-derivative-ELEGSO.woff2`;
    const ttf = `/assets/fonts/${face}.ttf`;
    assert.ok(fonts.includes(`src:url('${woff}') format('woff2'),url('${ttf}') format('truetype')`), `${face}: WOFF2 before legacy TTF`);
    assert.equal(fs.readFileSync(path.join(root, 'www', woff)).toString('ascii', 0, 4), 'wOF2', `${face}: valid WOFF2 signature`);
  }
  assert.doesNotMatch(fonts, /unicode-range/i, 'each weight uses one complete WOFF2 face');
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'www/assets/redesign/ui.css'), 'utf8'), /@font-face/i, 'the redesign must not duplicate full font-face declarations');
  const leasingPage = applyPrivacyAnalytics('<html><head></head><body data-page="leasing_lawyer"></body></html>', build);
  assert.equal((leasingPage.match(/href="\/assets\/site-fonts\.css/g) || []).length, 1);
  assert.doesNotMatch(leasingPage, /leasing-fonts\.css/, 'the leasing page must use the shared font sheet only');
  assert.ok(fs.existsSync(path.join(root, 'www/assets/fonts/Ubuntu-LICENCE.txt')));
  assert.ok(fs.existsSync(path.join(root, 'www/assets/fonts/Prata-OFL.txt')));
  const cases = fs.readFileSync(path.join(root, 'ops/case-publisher/publish.py'), 'utf8');
  assert.ok(!cases.includes('https://fonts.googleapis.com'));
  assert.ok(cases.includes('/assets/site-fonts.css'));
  const finalizer = fs.readFileSync(path.join(root, 'scripts/finalize-site.mjs'), 'utf8');
  assert.ok(finalizer.includes('html = applyPrivacyAnalytics(html, privacyBuild)'));
});
