import { isMoney, sessionId, request } from './api.js';

export function dateISO(raw) {
  const value = raw.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const ru = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(value);
  const compact = /^(\d{2})(\d{2})(\d{4})$/.exec(value);
  const parts = ru || compact;
  const date = iso ? value : parts && [parts[3], parts[2].padStart(2,'0'), parts[1].padStart(2,'0')].join('-');
  if (!date || date < '1900-01-01' || date > '2200-12-31') return null;
  const time = new Date(date + 'T12:00:00Z');
  return Number.isFinite(time.getTime()) && time.toISOString().startsWith(date + 'T') ? date : null;
}
export const displayDate = iso => iso ? iso.split('-').reverse().join('.') : '';
export function decimalText(raw) {
  const value = raw.trim().replace(/[\s\u00a0]/g,'').replace('−','-').replace(',','.');
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value) ? value : null;
}
// Tab-separated spreadsheet clipboard format. Quoted cells may contain tabs, newlines and escaped quotes.
function cells(text) {
  const rows = [];
  let row = [], value = '', quoted = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i+1] === '"') { value += '"'; i++; }
      else if (quoted || !value) quoted = !quoted;
      else value += c;
    } else if (!quoted && (c === '\t' || c === '\n')) {
      row.push(value); value = '';
      if (c === '\n') { if (row.some(c=>c.trim())) rows.push(row); row = []; }
    } else value += c;
  }
  if (quoted) throw Error('Проверьте кавычки в скопированных ячейках.');
  row.push(value); if (row.some(c=>c.trim())) rows.push(row);
  if (rows.length && /^(дата|дата операции|дата начала действия)$/i.test(rows[0][0].trim())) rows.shift();
  return rows;
}

export function readSheet(text, key, catalog) {
  const source = cells(text);
  if (!source.length) throw Error('Вставьте строки с датами и значениями.');
  const rate = !isMoney(key);
  const defaultUnit = catalog.kinds.find(k=>k.code===key)?.default_unit_code;
  const normalize = value => value.toLowerCase().replace(/[\s.]/g,'').replaceAll('₽','руб');
  const available = catalog.units.filter(u=>key==='penalty' || !u.code.startsWith('rub_'));
  return source.map((line,i) => {
    const fail = message => { throw Error('Строка ' + (i+1) + '. ' + message); };
    if (line.length < 2 || line.length > (rate ? 4 : 3)) fail('Проверьте порядок столбцов.');
    const dt = dateISO(line[0]), number = decimalText(line[1]);
    if (!dt) fail('Введите дату в формате ДД.ММ.ГГГГ.');
    if (number === null) fail('Введите число во втором столбце.');
    if (!rate) return {dt, amount:number, comment:line[2] || null};
    const unitText = (line[2] || '').trim();
    const unit = unitText ? available.find(u=>[u.code,u.title,u.title_short].some(s=>normalize(s)===normalize(unitText)))?.code : defaultUnit;
    if (!unit) fail('Единица измерения отсутствует в справочнике этой ставки.');
    return {dt, value:number, unit_code:unit, comment:line[3] || null};
  });
}

export function bindSheet(grid) {
  const root = grid.root, dialog = root.querySelector('[data-paste-dialog]');
  const input = dialog.querySelector('textarea'), status = dialog.querySelector('[role=status]');
  const submit = dialog.querySelector('[value=append]'), count = dialog.querySelector('[data-paste-count]');
  const preview = dialog.querySelector('[data-paste-preview]');
  const head = dialog.querySelector('[data-paste-caption]');
  let parsed = [], busy = false;
  function inspect() {
    parsed = [];
    preview.replaceChildren();
    status.textContent = ''; status.classList.remove('grid-error');
    if (input.value.trim()) {
      try { parsed = readSheet(input.value, grid.key, grid.catalog); }
      catch (error) { status.textContent = error.message; status.classList.add('grid-error'); }
    }
    for (const item of parsed.slice(0,3)) {
      const tr = preview.insertRow();
      const values = [displayDate(item.dt), item.amount ?? item.value];
      if (grid.rate) values.push(grid.catalog.units.find(u=>u.code===item.unit_code)?.title_short);
      values.push(item.comment);
      for (const val of values) tr.insertCell().textContent = val || '—';
    }
    dialog.querySelector('.paste-preview-scroll').hidden = !parsed.length;
    count.textContent = parsed.length ? 'Строк для добавления: ' + parsed.length : '';
    submit.disabled = !parsed.length || busy;
  }
  function open(text = '') {
    if (grid.loading) return;
    head.textContent = root.querySelector('[aria-selected=true]').textContent;
    input.value = text; inspect(); dialog.showModal(); input.focus();
  }
  root.querySelector('[data-paste-open]').addEventListener('click',()=>open());
  root.addEventListener('paste', e => {
    if (!e.target.closest('tbody') || !e.clipboardData) return;
    const text = e.clipboardData.getData('text/plain');
    if (!text.includes('\t')) return;
    e.preventDefault(); open(text);
  });
  dialog.querySelector('[data-paste-close]').onclick=()=>{if(!busy)dialog.close()};
  input.addEventListener('input',inspect);
  dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault()});
  dialog.querySelector('form').addEventListener('submit',async e=>{
    e.preventDefault();
    if (e.submitter?.value === 'cancel') { if (!busy) dialog.close(); return; }
    if (!parsed.length || busy) return;
    const sid = sessionId(), key = grid.key;
    const data = {session_id:sid, datasets:{[key]:parsed}};
    busy=true; input.readOnly=true; submit.disabled=true;
    status.textContent = 'Сохраняем строки…';
    try {
      await grid.flush();
      // The calculator API commits the entire array in one PostgreSQL transaction.
      const inserted = await request('workspace/append', 'POST', data);
      const rows = inserted[key];
      grid.addSaved(rows);
      dialog.close();
      grid.show('Добавлено строк: ' + rows.length + '. Все изменения сохранены.');
    } catch(error) {
      status.textContent = error.message; status.classList.add('grid-error');
    } finally { busy=false; input.readOnly=false; submit.disabled=!parsed.length; }
  });
}
