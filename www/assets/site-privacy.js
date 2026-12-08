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

  // Old generated footers may still contain the former settings button until
  // their next rebuild. It now opens the published cookie information instead
  // of presenting a choice that no longer controls the counter.
  document.addEventListener('click', event => {
    const trigger = event.target.closest?.('[data-elegso-cookie-settings]');
    if (!trigger) return;
    event.preventDefault();
    window.location.assign(config.cookiesUrl || '/cookies/');
  });
})();
