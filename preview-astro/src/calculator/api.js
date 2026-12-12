export const labels = {
  accruals: 'Начисления', payments: 'Оплаты', penalty: 'Неустойка', cb_rate: 'Ключевая ставка ЦБ РФ',
  avg_loan_rate: 'Средняя ставка по кредитам', yield_rate: 'Процент доходности',
};
export const isMoney = key => key === 'accruals' || key === 'payments';
export const sessionId = () => window.ELEGSO.getSessionId();
export async function request(path, method = 'GET', body) {
  const response = await fetch('/calc_nst/service/' + path, {
    method, cache: 'no-store', headers: { Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok || data === null) throw new Error(data?.error || 'Связь с калькулятором прервана. Повторите операцию.');
  return data;
}
export function tablePath(key, id) {
  const rate = !isMoney(key);
  const q = new URLSearchParams({ session_id: 'eq.' + sessionId(), ...(rate ? { kind: 'eq.' + key } : {}) });
  if (id != null) q.set('id', 'eq.' + id);
  else q.set('order', 'dt.asc');
  return 'rest/v1/' + (rate ? 'indicators' : key) + '?' + q;
}
export const rowsFor = key => request(tablePath(key));
export function changed(key, rows) {
  document.dispatchEvent(new CustomEvent('elegso:table:changed', { detail: { tab: key, kind: key, rows } }));
}
