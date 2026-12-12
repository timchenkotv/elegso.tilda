(() => {
  'use strict';
  if (window.__elegsoPrivacyInitialized) return;

  const source = document.querySelector('[data-elegso-privacy-config]');
  if (!source) return;

  let config;
  try { config = JSON.parse(source.textContent); } catch { return; }
  // Legal pages can publish their configuration independently from the main
  // release. Use it when available, but never make analytics availability
  // depend on that auxiliary request succeeding.
  if (window.__elegsoPublishedPrivacyConfig) config = window.__elegsoPublishedPrivacyConfig;

  const analytics = config?.analytics;
  if (config?.schemaVersion !== 1 || analytics?.provider !== 'yandex-metrika' || analytics.counterId !== 87831358
    || ['webvisor', 'clickmap', 'trackLinks', 'accurateTrackBounce', 'ecommerce', 'trackHash'].some(key => analytics[key] !== false)) return;

  window.__elegsoPrivacyInitialized = true;
  window.__elegsoMetrikaMode = 'always-on';
  const counter = analytics.counterId;
  let active = false;

  function cleanUrl(value) {
    try {
      const url = new URL(value, window.location.origin);
      return /^https?:$/.test(url.protocol) ? `${url.origin}${url.pathname}` : '';
    } catch { return ''; }
  }

  // Contact values are never sent: only the channel and interaction type.
  window.elegsoTrackContactInterest = (kind, action) => {
    if (!active || typeof window.ym !== 'function'
      || !['phone', 'email'].includes(kind) || !['movement', 'click', 'tap', 'focus'].includes(action)) return false;
    try {
      window.ym(counter, 'reachGoal', 'contact_interest', { contact_type: kind, interaction: action });
      return true;
    } catch { return false; }
  };

  function initialize() {
    if (active || typeof window.ym !== 'function') return;
    active = true;
    // Keep the previously approved data minimisation. The only behavioural
    // change is that the counter now starts for every JavaScript page view.
    window.ym(counter, 'init', {
      defer: true,
      webvisor: false,
      clickmap: false,
      trackLinks: false,
      accurateTrackBounce: false,
      ecommerce: false,
      trackHash: false,
      childIframe: false,
      triggerEvent: false,
      sendTitle: false,
    });
    window.ym(counter, 'hit', cleanUrl(window.location.href), {
      title: document.title,
      referer: document.referrer ? cleanUrl(document.referrer) : '',
    });
  }

  if (typeof window.ym !== 'function') {
    window.ym = function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
  }

  const existing = document.querySelector('script[data-elegso-always-on-metrika]');
  if (existing) {
    existing.addEventListener('load', initialize, { once: true });
  } else {
    const loader = document.createElement('script');
    loader.async = true;
    loader.src = 'https://mc.yandex.ru/metrika/tag.js';
    loader.setAttribute('data-elegso-always-on-metrika', String(counter));
    loader.referrerPolicy = 'strict-origin-when-cross-origin';
    loader.addEventListener('load', initialize, { once: true });
    document.head.appendChild(loader);
  }

  const maxAge = Math.min(365, Math.max(1, config.maxAgeDays || 180)) * 86400000;
  const preferenceCookie = '__Host-elegso-cookie-choice=';
  let preferences = readPreferences();
  let returnFocus = null;

  function validated(value) {
    const updated = Date.parse(value?.updatedAt);
    const expires = Date.parse(value?.expiresAt);
    const now = Date.now();
    return value?.version === config.consentVersion && value.necessary === true && typeof value.analytics === 'boolean'
      && Number.isFinite(updated) && updated <= now + 60000
      && Number.isFinite(expires) && expires > now && expires > updated && expires <= updated + maxAge + 60000 ? value : null;
  }

  function cookieValue() {
    return document.cookie.split(';').map(part => part.trim()).find(part => part.startsWith(preferenceCookie))?.slice(preferenceCookie.length);
  }

  function writePreferenceCookie(choice) {
    try {
      const updated = Date.parse(choice.updatedAt);
      const expires = Date.parse(choice.expiresAt);
      // No receipt UUID in the cookie. Restoring a previous decision keeps its original expiry.
      const value = encodeURIComponent(JSON.stringify([choice.version, choice.analytics, updated, expires]));
      const seconds = Math.ceil((expires - Date.now()) / 1000);
      document.cookie = preferenceCookie + value + '; Path=/; Max-Age=' + seconds + '; Secure; SameSite=Lax';
      return cookieValue() === value;
    } catch { return false; }
  }

  function writeLocalChoice(choice) {
    try {
      const value = JSON.stringify(choice);
      window.localStorage.setItem(config.storageKey, value);
      return window.localStorage.getItem(config.storageKey) === value;
    } catch { return false; }
  }

  function readPreferences() {
    let local = null;
    let cookie = null;
    try {
      local = validated(JSON.parse(window.localStorage.getItem(config.storageKey)));
    } catch {}
    try {
      const raw = cookieValue();
      if (raw) {
        const [version, analytics, updated, expires] = JSON.parse(decodeURIComponent(raw));
        cookie = validated({ version, necessary: true, analytics, updatedAt: new Date(updated).toISOString(), expiresAt: new Date(expires).toISOString() });
      }
    } catch {}
    // A browser can allow one store to be read while refusing writes to it.
    // Honor the latest choice and retain the original deadline of that choice.
    if (!local && !cookie) return null;
    const localTime = local ? Date.parse(local.updatedAt) : 0;
    const cookieTime = cookie ? Date.parse(cookie.updatedAt) : 0;
    if (localTime > cookieTime || (localTime === cookieTime && !local.analytics && cookie.analytics)) {
      writePreferenceCookie(local);
      return local;
    }
    if (cookieTime > localTime || (cookieTime === localTime && local.analytics && !cookie.analytics)) {
      writeLocalChoice(cookie);
      return cookie;
    }
    return local;
  }

  function persistChoice(choice) {
    const saved = writeLocalChoice(choice);
    return writePreferenceCookie(choice) || saved;
  }

  function newChoiceId() {
    if (typeof window.crypto?.randomUUID === 'function') return window.crypto.randomUUID();
    if (!window.crypto?.getRandomValues) return null;
    const bytes = window.crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 15) | 64;
    bytes[8] = (bytes[8] & 63) | 128;
    const hex = [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  function recordChoice(allowed) {
    const now = Date.now();
    const choiceId = newChoiceId();
    const choice = {
      version: config.consentVersion,
      necessary: true,
      analytics: allowed === true,
      choiceId,
      updatedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + maxAge).toISOString(),
    };
    if (persistChoice(choice)) {
      preferences = choice;
      status.textContent = '';
      hidePanel();
    } else {
      status.textContent = 'Браузер не разрешил сохранить выбор. При следующем посещении уведомление появится снова.';
      panel.hidden = false;
    }
    // The receipt records the visitor's choice for the notice. It never gates,
    // starts or stops the always-on Metrika counter.
    if (choiceId && typeof window.fetch === 'function') {
      window.fetch(config.receiptUrl, {
        method: 'POST', credentials: 'omit', keepalive: true, cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice_id: choiceId, version: config.consentVersion, analytics: allowed === true }),
      }).catch(() => {});
    }
  }

  const panel = document.createElement('section');
  const noticeTitle = 'Зачем сайту файлы cookie';
  panel.className = 'esp-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-labelledby', 'esp-title');
  panel.setAttribute('tabindex', '-1');
  panel.innerHTML = `<h2 id="esp-title" data-esp-title>${noticeTitle}</h2><button type="button" class="esp-close" data-esp-close aria-label="Закрыть уведомление без изменения выбора">×</button>
    <div data-esp-notice><p class="esp-intro">Cookie помогают калькулятору восстановить ваш расчёт после обновления страницы. Нажмите «Принять все» или «Отклонить», чтобы сохранить свой выбор. <a href="/cookies/#choice">Подробнее о cookie и кнопках</a></p>
    <div class="esp-actions"><button type="button" class="esp-settings-button" data-esp-settings aria-expanded="false" aria-controls="esp-options"><span aria-hidden="true">⚙</span> Настроить</button><button type="button" data-esp-reject>Отклонить</button><button type="button" class="esp-accept" data-esp-accept>Принять все</button></div></div>
    <div class="esp-options" id="esp-options" hidden>
      <div class="esp-choice esp-necessary"><div><strong>Технические cookie</strong><span>Помогают калькулятору найти ваш расчёт. Доступны при любом выборе.</span></div><span class="esp-switch esp-locked" role="img" aria-label="Технические cookie всегда включены"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2M4 7h8v7H4z"/></svg></span></div>
      <label class="esp-choice"><span><strong>Согласие на аналитические cookie</strong><span>Укажите свой выбор и нажмите «Сохранить выбор».</span></span><input type="checkbox" role="switch" aria-label="Согласие на аналитические cookie" data-esp-analytics><span class="esp-switch" aria-hidden="true"></span></label>
      <div class="esp-settings-actions"><button type="button" class="esp-save" data-esp-save>Сохранить выбор</button><button type="button" class="esp-dismiss" data-esp-dismiss>Закрыть</button></div>
      <div class="esp-links"><a href="/cookies/#choice">Подробнее о cookie и кнопках</a><a href="/consent/">Условия согласия</a></div></div>
    <p class="esp-status" data-esp-status role="status" aria-live="polite"></p><button type="button" class="esp-expand" data-esp-expand hidden>Настроить cookie</button>`;
  document.body.appendChild(panel);

  const checkbox = panel.querySelector('[data-esp-analytics]');
  const options = panel.querySelector('[id="esp-options"]');
  const notice = panel.querySelector('[data-esp-notice]');
  const title = panel.querySelector('[data-esp-title]');
  const settingsButton = panel.querySelector('[data-esp-settings]');
  const status = panel.querySelector('[data-esp-status]');
  const expandButton = panel.querySelector('[data-esp-expand]');

  function setCollapsed(collapsed) {
    if (panel.hasAttribute('data-collapsed') === collapsed) return;
    panel.toggleAttribute('data-collapsed', collapsed);
    expandButton.hidden = !collapsed;
    if (collapsed) panel.setAttribute('aria-label', 'Настройки cookie');
    else panel.removeAttribute('aria-label');
  }

  function setSettings(settings) {
    options.hidden = !settings;
    notice.hidden = settings;
    panel.setAttribute('data-mode', settings ? 'settings' : 'notice');
    title.textContent = settings ? 'Настройки файлов cookie' : noticeTitle;
    settingsButton.setAttribute('aria-expanded', String(settings));
  }

  function hidePanel() {
    panel.hidden = true;
    setCollapsed(false);
    if (returnFocus?.isConnected && typeof returnFocus.focus === 'function') returnFocus.focus({ preventScroll: true });
    returnFocus = null;
  }

  function showPanel(settings = false, trigger = null) {
    returnFocus = trigger;
    status.textContent = '';
    checkbox.checked = preferences?.analytics === true;
    setSettings(settings);
    setCollapsed(false);
    panel.hidden = false;
    if (trigger) panel.focus({ preventScroll: true });
  }

  panel.querySelector('[data-esp-accept]').addEventListener('click', () => recordChoice(true));
  panel.querySelector('[data-esp-reject]').addEventListener('click', () => recordChoice(false));
  panel.querySelector('[data-esp-save]').addEventListener('click', () => recordChoice(checkbox.checked));
  panel.querySelector('[data-esp-close]').addEventListener('click', hidePanel);
  panel.querySelector('[data-esp-dismiss]').addEventListener('click', hidePanel);
  expandButton.addEventListener('click', () => { setCollapsed(false); panel.focus({ preventScroll: true }); });
  settingsButton.addEventListener('click', () => {
    setSettings(true);
    checkbox.focus({ preventScroll: true });
  });
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-elegso-cookie-settings]');
    if (!trigger) return;
    event.preventDefault();
    showPanel(true, trigger);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) hidePanel();
  });
  function refreshPreferences() {
    const previous = preferences;
    preferences = readPreferences();
    if (preferences?.updatedAt === previous?.updatedAt && preferences?.analytics === previous?.analytics) return;
    if (preferences || readingCookieGuide()) hidePanel(); else showPanel();
  }
  window.addEventListener('storage', event => {
    if (event.key === config.storageKey || event.key === null) refreshPreferences();
  });
  window.addEventListener('pageshow', event => { if (event.persisted) refreshPreferences(); });
  window.addEventListener('focus', refreshPreferences);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshPreferences();
  });

  // Keep the notice available while leaving forms and contact controls clear
  // once a visitor starts reading lower parts of the page.
  window.addEventListener('scroll', () => {
    if (!preferences && !panel.hidden && panel.getAttribute('data-mode') === 'notice') {
      if (window.scrollY > 120) setCollapsed(true);
      else if (window.scrollY < 40) setCollapsed(false);
    }
  }, { passive: true });

  function readingCookieGuide() {
    return window.location.pathname === '/cookies/' && window.location.hash === '#choice';
  }

  // Let the visitor read the guide without treating navigation as a decision.
  panel.addEventListener('click', event => {
    if (window.location.pathname === '/cookies/' && event.target.closest?.('a[href="/cookies/#choice"]')) {
      returnFocus = null;
      hidePanel();
      document.getElementById('choice')?.focus();
    }
  });
  window.addEventListener('hashchange', () => {
    if (readingCookieGuide()) { returnFocus = null; hidePanel(); }
  });

  if (!preferences && !readingCookieGuide()) {
    showPanel();
    if (window.scrollY > 120) setCollapsed(true);
  }
})();
