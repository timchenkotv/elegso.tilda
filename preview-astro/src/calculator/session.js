(() => {
  const key = 'elegso_session_id';
  const valid = /^[a-f\d]{8}-[a-f\d]{4}-[1-5][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i;
  let session = document.cookie.split('; ').find(item => item.startsWith(key + '='))?.split('=')[1];
  if (!valid.test(session)) { try { session = localStorage.getItem(key); } catch {} }
  if (!valid.test(session)) session = crypto.randomUUID();
  try { localStorage.setItem(key, session); } catch {}
  if (location.hostname === 'elegso.ru') {
    document.cookie = key + '=; Path=/; Max-Age=0; SameSite=Lax; Secure; Domain=.elegso.ru';
  }
  document.cookie = key + '=' + session + '; Path=/; Max-Age=31536000; SameSite=Lax' + (location.protocol === 'https:' ? '; Secure' : '');
  window.ELEGSO = { ...window.ELEGSO, getSessionId: () => session };
})();
