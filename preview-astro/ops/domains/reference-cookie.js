(() => {
  const element = document.querySelector('[data-elegso-privacy-config]');
  if (!element || document.querySelector('.esp-panel')) return;
  const {storageKey, consentVersion, maxAgeDays, receiptUrl} = JSON.parse(element.textContent);
  const panel = document.createElement('section');
  panel.className = 'esp-panel';
  panel.tabIndex = -1;
  panel.setAttribute('aria-labelledby', 'reference-cookie-title');
  panel.innerHTML = '<h2 id="reference-cookie-title">Зачем сайту файлы cookie</h2><p>Cookie помогают калькулятору восстановить ваш расчёт после обновления страницы. Нажмите «Понятно», чтобы закрыть уведомление. <a href="/cookies/#choice">Подробнее о cookie и кнопке</a></p><div class="esp-actions"><button type="button" class="esp-accept">Понятно</button></div>';
  document.body.append(panel);
  document.querySelectorAll('[data-elegso-cookie-settings][hidden]').forEach(button => { button.hidden = false; });
  let opener;
  function saved() {
    try {
      const previous = JSON.parse(localStorage.getItem(storageKey));
      return previous?.version === consentVersion && Date.parse(previous.expiresAt) > Date.now();
    } catch { return false; }
  }
  function readingGuide() {
    return location.pathname === '/cookies/' && location.hash === '#choice';
  }
  panel.hidden = saved() || readingGuide();
  panel.querySelector('a').addEventListener('click', () => {
    if (location.pathname === '/cookies/') {
      panel.hidden = true;
      document.getElementById('choice')?.focus();
    }
  });
  window.addEventListener('hashchange', () => { if (readingGuide()) panel.hidden = true; });
  panel.querySelector('button').addEventListener('click', () => {
    const now = Date.now(), id = crypto.randomUUID?.();
    try {
      localStorage.setItem(storageKey, JSON.stringify({version: consentVersion, necessary:true, analytics:false,
        choiceId:id, updatedAt:new Date(now).toISOString(), expiresAt:new Date(now + maxAgeDays*86400000).toISOString()}));
    } catch {}
    panel.hidden = true;
    opener?.focus({preventScroll:true});
    if (id) fetch(receiptUrl, {method:'POST', credentials:'omit', cache:'no-store', referrerPolicy:'no-referrer',
      headers:{'Content-Type':'application/json'}, body:JSON.stringify({choice_id:id, version:consentVersion, analytics:false})}).catch(()=>{});
  });
  document.addEventListener('click',e=>{
    const trigger=e.target.closest?.('[data-elegso-cookie-settings]');
    if (trigger) { e.preventDefault(); opener=trigger; panel.hidden=false; panel.focus({preventScroll:true}); }
  });
  window.addEventListener('storage',e=>{if(e.key===storageKey || e.key===null) panel.hidden=saved() || readingGuide();});
})();
