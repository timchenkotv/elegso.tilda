import { isMoney, labels, request, rowsFor, sessionId } from './api.js';

function dateISO(value) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < '1900-01-01' || value > '2200-12-31') throw Error('Проверьте дату документа.');
  const parsed = new Date(value + 'T12:00:00Z');
  if (isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw Error('Некорректная дата документа.');
  return value;
}
export function initializeTransfer() {
  const root = document.querySelector('#transfer'), fileInput = root.querySelector('[data-file]');
  const controls = [...root.querySelectorAll('button, input[type=checkbox]')];
  const status = root.querySelector('[data-file-status]');
  const chosen = () => [...root.querySelectorAll(':checked')].map(e => e.value);
  const cutoff = window.ELEGSO_REPORT_CUTOFF, documentSettings = window.ELEGSO_PRINT_DOCUMENT;
  const date = document.querySelector('#print-repDate');
  const schema = 'elegso_import_export.v1';
  function refresh() { root.querySelectorAll('button').forEach(b => b.disabled = chosen().length === 0); }
  root.addEventListener('change', e => { if (e.target.type === 'checkbox') refresh(); });
  async function run(fn) {
    const keys = chosen();
    if (!keys.length) return;
    controls.forEach(el => el.disabled = true);
    status.textContent = ''; status.classList.remove('grid-error');
    try {
      await window.ELEGSO_CALC_GRID.flush();
      await Promise.all([cutoff.ready, documentSettings.ready]);
      await fn(keys);
    } catch (e) {
      status.textContent = e.message; status.classList.add('grid-error');
    } finally { controls.forEach(el => el.disabled = false); refresh(); }
  }
  const summarize = obj => Object.entries(obj).map(([k,n]) => labels[k] + ' — ' + n).join(', ');
  root.querySelector('[data-export]').onclick = () => run(async keys => {
    const reportDate = dateISO(date.value.split('.').reverse().join('-'));
    const limit = cutoff.getISO();
    if (limit && limit > reportDate) throw Error('Окончание начислений позже даты печатного отчёта.');
    const contents = {
      meta: { schema, exported_at: new Date().toISOString(), tables: keys.map(k => isMoney(k) ? k : 'indicators.' + k) },
      settings: { indicator_cutoff_date: limit, report_document_title: documentSettings.getTitle(), print_report_date: reportDate },
    };
    const sets = await Promise.all(keys.map(rowsFor));
    const counts = {};
    keys.forEach((key, i) => {
      const raw = sets[i]; counts[key] = raw.length;
      if (isMoney(key)) contents[key] = raw.map(({dt, amount, comment}) => ({dt, amount, comment}));
      else {
        contents.indicators ??= {};
        contents.indicators[key] = raw.map(({dt, value, unit_code, comment}) => ({dt, value, unit_code, comment}));
      }
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([JSON.stringify(contents, null, 2)], {type:'application/json;charset=utf-8'}));
    link.download = 'elegso-export_' + new Date().toISOString().replace(/[:.]/g, '-') + '.json';
    document.body.append(link); link.click(); setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 1000);
    status.textContent = 'Файл сохранён. ' + summarize(counts) + '.';
  });
  root.querySelector('[data-import]').onclick = () => { fileInput.value = ''; fileInput.click(); };
  fileInput.onchange = () => run(async keys => {
    const file = fileInput.files[0];
    if (!file) return;
    const data = JSON.parse(await file.text());
    if (data?.meta?.schema !== schema) throw Error('Выберите JSON-файл расчёта ЭЛЕГСО.');
    const datasets = {};
    for (const key of keys) {
      const rows = isMoney(key) ? data[key] : data.indicators?.[key];
      if (rows === undefined) continue;
      if (!Array.isArray(rows)) throw Error('В файле повреждена таблица «' + labels[key] + '».');
      datasets[key] = rows;
    }
    if (!Object.keys(datasets).length) throw Error('В файле нет выбранных таблиц.');
    const settings = data.settings;
    let reportDate;
    if ('settings' in data) {
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw Error('Некорректные настройки документа.');
      if (settings.print_report_date != null) reportDate = dateISO(settings.print_report_date);
      if (settings.indicator_cutoff_date) {
        const limit = dateISO(settings.indicator_cutoff_date);
        if (reportDate && limit > reportDate) throw Error('В файле дата окончания начисления позже даты отчёта.');
      }
    }
    const counts = Object.fromEntries(Object.entries(datasets).map(([key, rows]) => [key, rows.length]));
    if (!confirm('Заменить данные из файла? ' + summarize(counts))) return;
    await request('workspace/replace', 'POST', { session_id: sessionId(), datasets, ...(settings ? {settings} : {}) });
    if (settings) {
      await cutoff.setISO(settings.indicator_cutoff_date || null, {persist:true, source:'import'});
      await documentSettings.setTitle(settings.report_document_title || '', {persist:true, source:'import'});
      if (reportDate) {
        date.value = reportDate.split('-').reverse().join('.');
        date.dispatchEvent(new Event('change', {bubbles:true}));
      }
    }
    await window.ELEGSO_CALC_GRID.refresh(Object.keys(datasets));
    status.textContent = 'Файл загружен. ' + summarize(counts) + '.';
  });
  root.querySelector('[data-clear-selected]').onclick = () => run(async keys => {
    const sets = await Promise.all(keys.map(rowsFor));
    const counts = Object.fromEntries(keys.map((k,i) => [k,sets[i].length]));
    if (!confirm('Очистить выбранные таблицы? ' + summarize(counts))) return;
    await request('workspace/replace','POST',{session_id:sessionId(),datasets:Object.fromEntries(keys.map(k => [k,[]]))});
    await window.ELEGSO_CALC_GRID.refresh(keys);
    status.textContent = 'Таблицы очищены. ' + summarize(counts) + '.';
  });
}
