import { dateISO, displayDate, decimalText, bindSheet } from './clipboard.js';
import { changed, isMoney, labels, request, rowsFor, sessionId, tablePath } from './api.js';

// A small arithmetic parser for the amount cell. Only numbers, signs and parentheses are accepted.
function arithmetic(source) {
  const text = source.replace(/[\s\u00a0]/g, '').replaceAll(',', '.').replaceAll('×', '*').replaceAll('÷', '/');
  let at = 0;
  function atom() {
    if (text[at] === '+') { at++; return atom(); }
    if (text[at] === '-') { at++; return -atom(); }
    if (text[at] === '(') {
      at++;
      const n = sum();
      if (text[at++] !== ')') throw Error();
      return n;
    }
    const match = /^(?:\d+(?:\.\d*)?|\.\d+)/.exec(text.slice(at));
    if (!match) throw Error();
    at += match[0].length;
    return Number(match[0]);
  }
  function product() {
    let n = atom();
    while (text[at] === '*' || text[at] === '/') {
      const op = text[at++];
      const value = atom();
      n = op === '*' ? n * value : n / value;
    }
    return n;
  }
  function sum() {
    let n = product();
    while (text[at] === '+' || text[at] === '-') {
      const op = text[at++];
      const value = product();
      n += op === '+' ? value : -value;
    }
    return n;
  }
  const n = sum();
  if (at !== text.length || !Number.isFinite(n)) throw Error();
  return n;
}
function nextMonth(date) {
  const d = new Date(date + 'T12:00:00Z');
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 2, 0));
  last.setUTCDate(Math.min(d.getUTCDate(), last.getUTCDate()));
  return last.toISOString().slice(0, 10);
}

class Ledger {
  constructor(root, catalog) {
    this.root = root;
    this.catalog = catalog;
    this.key = root.dataset.ledger;
    this.rate = !isMoney(this.key);
    this.body = root.querySelector('tbody');
    this.tabs = [...root.querySelectorAll('[data-tab]')];
    this.status = root.querySelector('[data-grid-status]');
    this.models = new Map();
    this.direction = 1;
    this.loading = false;
    this.version = 0;
    this.inserts = Promise.resolve();
    this.bind();
    bindSheet(this);
  }
  show(message, error = false) {
    this.status.textContent = message;
    this.status.classList.toggle('grid-error', error);
  }
  summary() {
    const count = [...this.models.values()].filter(m => m.id != null).length;
    this.show('Сохранено строк: ' + count);
  }
  row(tr) { return this.models.get(tr); }
  renumber() {
    Array.from(this.body.rows).forEach((tr, i) => tr.querySelector('[data-index]').textContent = String(i + 1));
  }
  makeRow(record = {}, before = null) {
    const tr = this.root.querySelector('template').content.firstElementChild.cloneNode(true);
    const fields = Object.fromEntries([...tr.querySelectorAll('[data-field]')].map(el => [el.dataset.field, el]));
    fields.dt.value = displayDate(record.dt);
    tr.querySelector('[data-date-picker]').value = record.dt || '';
    fields.value.value = String(record.value ?? record.amount ?? '').replace('.', ',');
    fields.comment.value = record.comment || '';
    if (this.rate) {
      for (const unit of this.catalog.units) {
        if (this.key !== 'penalty' && unit.code.startsWith('rub_')) continue;
        fields.unit_code.add(new Option(unit.title_short, unit.code));
      }
      fields.unit_code.value = record.unit_code || this.catalog.kinds.find(k => k.code === this.key)?.default_unit_code;
    }
    this.models.set(tr, { tr, fields, id: record.id, dirty: false, timer: null, pending: null });
    this.body.insertBefore(tr, before);
    tr.dataset.saved = record.id == null ? 'false' : 'true';
    if (fields.comment.value.includes('\n')) this.sizeComment(fields.comment);
    return tr;
  }
  sizeComment(field) {
    field.style.height = 'auto';
    field.style.height = Math.min(175, Math.max(39, field.scrollHeight)) + 'px';
  }
  addSaved(records) {
    const draft = this.body.lastElementChild;
    for (const record of records) this.makeRow(record, draft);
    this.sort(); this.summary(); this.notify();
  }
  ensureDraft() {
    const last = this.body.lastElementChild;
    if (!last || !this.empty(this.row(last)) || this.row(last).id != null) this.makeRow();
    this.renumber();
  }
  empty(m) {
    return !m.fields.dt.value && !m.fields.value.value.trim() && !m.fields.comment.value.trim();
  }
  payload(m) {
    const dt = dateISO(m.fields.dt.value);
    if (!dt) throw Error('Укажите дату в формате ДД.ММ.ГГГГ.');
    const val = decimalText(m.fields.value.value);
    if (val === null) throw Error('Введите числовое значение строки.');
    return { dt, comment: m.fields.comment.value || null,
      ...(this.rate ? { value: val, unit_code: m.fields.unit_code.value } : { amount: val }) };
  }
  mark(tr) {
    const m = this.row(tr);
    if (!m) return;
    m.dirty = true;
    tr.removeAttribute('data-error');
    this.ensureDraft();
    clearTimeout(m.timer);
    this.show('Изменения в строке ' + tr.rowIndex);
    m.timer = setTimeout(() => this.save(m).catch(() => {}), 600);
  }
  async save(m) {
    clearTimeout(m.timer);
    if (m.pending) { await m.pending; return this.save(m); }
    if (!m.dirty || m.removing) return;
    if (m.id == null && this.empty(m)) { m.dirty = false; return; }
    let data;
    try { data = this.payload(m); }
    catch (e) {
      m.tr.dataset.error = 'true';
      this.show('Строка ' + m.tr.rowIndex + '. ' + e.message, true);
      throw e;
    }
    m.dirty = false;
    const key = this.key;
    const path = tablePath(key, m.id);
    m.pending = (async () => {
      try {
        const inserting = m.id == null;
        const body = inserting ? { ...data, session_id: sessionId(), ...(this.rate ? { kind: key } : {}) } : data;
        let result;
        if (inserting) {
          const insert = this.inserts.then(() => request(path, 'POST', body));
          this.inserts = insert.catch(() => {});
          result = await insert;
        } else {
          result = await request(path, 'PATCH', body);
        }
        const [record] = result;
        if (!record) throw Error('Строка изменилась в другом окне. Обновите таблицу.');
        m.id = record.id;
        m.tr.dataset.saved = 'true';
        m.tr.removeAttribute('data-error');
        this.summary();
        this.notify();
      } catch (e) {
        m.dirty = true;
        m.tr.dataset.error = 'true';
        this.show('Строка ' + m.tr.rowIndex + '. ' + e.message, true);
        throw e;
      } finally { m.pending = null; }
    })();
    await m.pending;
    if (m.dirty) await this.save(m);
  }
  notify() {
    changed(this.key, [...this.models.values()].filter(m => m.id != null).map(m => ({ value: m.fields.value.value })));
  }
  async flush() { await Promise.all([...this.models.values()].map(m => this.save(m))); }
  // Commit the row that is being left; keep a half-filled row visibly editable.
  async leave(m) {
    if (!m || !m.dirty || this.empty(m)) return;
    try { this.payload(m); } catch { return; }
    await this.save(m);
  }
  sort() {
    const rows = [...this.body.rows];
    rows.sort((a, b) => {
      const x = dateISO(this.row(a).fields.dt.value), y = dateISO(this.row(b).fields.dt.value);
      if (!x || !y) return Number(!x) - Number(!y);
      return x.localeCompare(y) * this.direction;
    });
    this.body.append(...rows);
    this.renumber();
  }
  async load(key = this.key) {
    const generation = ++this.version;
    this.loading = true;
    this.root.querySelector('[role="tabpanel"]').inert = true;
    try {
      await this.flush();
      const rows = await rowsFor(key);
      if (generation !== this.version) return;
      this.key = key;
      this.root.querySelector('[data-retry]').hidden = true;
      this.models.clear();
      this.body.replaceChildren();
      for (const row of rows) this.makeRow(row);
      this.ensureDraft();
      this.sort();
      this.tabs.forEach(tab => {
        tab.setAttribute('aria-selected', String(tab.dataset.tab === key));
        tab.tabIndex = tab.dataset.tab === key ? 0 : -1;
      });
      this.root.querySelector('[role="tabpanel"]').setAttribute('aria-labelledby', 'tabbtn-' + key);
      this.root.querySelector('.elegso-cbr-import-button')?.toggleAttribute('hidden', key !== 'cb_rate');
      this.summary();
      this.notify();
    } catch (e) {
      if (generation === this.version) {
        this.show(e.message, true);
        this.root.querySelector('[data-retry]').hidden = false;
      }
      throw e;
    } finally {
      if (generation === this.version) {
        this.loading = false;
        this.root.querySelector('[role="tabpanel"]').inert = false;
      }
    }
  }
  async action(tr, action) {
    const m = this.row(tr);
    if (!m) return;
    if (action === 'delete') {
      if (!this.empty(m) && !confirm('Удалить эту строку?')) return;
      clearTimeout(m.timer);
      m.removing = true;
      try {
        if (m.pending) await m.pending;
        if (m.id != null) await request(tablePath(this.key, m.id), 'DELETE');
        tr.remove(); this.models.delete(tr);
      } finally { m.removing = false; }
      this.ensureDraft(); this.summary(); this.notify();
      return;
    }
    let record;
    if (action === 'clone') {
      const original = this.payload(m);
      record = { ...original, dt: nextMonth(original.dt) };
    }
    const row = this.makeRow(record, action === 'above' ? tr : tr.nextElementSibling);
    if (record) this.mark(row);
    this.ensureDraft();
    this.row(row).fields.dt.focus();
  }
  async clear() {
    if (!confirm('Очистить таблицу «' + labels[this.key] + '»?')) return;
    for (const m of this.models.values()) clearTimeout(m.timer);
    await Promise.all([...this.models.values()].map(m => m.pending));
    await request('workspace/replace', 'POST', { session_id: sessionId(), datasets: { [this.key]: [] } });
    this.models.clear(); this.body.replaceChildren();
    await this.load();
  }
  bind() {
    const root = this.root;
    const run = promise => promise.catch(error => this.show(error.message, true));
    const menu = root.querySelector('[data-row-dialog]'), math = root.querySelector('[data-expr-dialog]');
    let target;
    root.addEventListener('input', e => {
      const field = e.target;
      if (!field.matches('[data-field]')) return;
      if (field.dataset.field === 'comment') this.sizeComment(field);
      if (field.dataset.field === 'dt' && e.inputType === 'insertText' && /^\d$/.test(e.data || '') && field.selectionStart === field.value.length && !field.value.includes('-')) {
        const raw = field.value.replace(/\D/g,'').slice(0,8);
        field.value = [raw.slice(0,2),raw.slice(2,4),raw.slice(4)].filter(Boolean).join('.');
      }
      this.mark(field.closest('tr'));
    });
    root.addEventListener('focusout', e => {
      const tr = e.target.closest('tr');
      if (tr && e.target.matches('[data-field=dt]')) {
        const iso = dateISO(e.target.value);
        if (iso) { e.target.value=displayDate(iso); tr.querySelector('[data-date-picker]').value=iso; }
      }
      if (tr && !tr.contains(e.relatedTarget)) run(this.leave(this.row(tr)));
    });
    root.addEventListener('change', e => {
      const tr = e.target.closest('tr');
      if (e.target.matches('[data-date-picker]')) {
        this.row(tr).fields.dt.value = displayDate(e.target.value);
        this.mark(tr);
      }
      if (e.target.matches('select[data-field]')) this.mark(tr);
    });
    root.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-tab')) { run(this.load(b.dataset.tab)); return; }
      if (b.hasAttribute('data-sort')) {
        this.direction *= -1; this.sort();
        b.querySelector('span').textContent = this.direction > 0 ? '↑' : '↓';
        b.closest('th').setAttribute('aria-sort', this.direction > 0 ? 'ascending' : 'descending');
      }
      if (b.hasAttribute('data-clear')) run(this.clear());
      if (b.hasAttribute('data-retry')) run(this.load());
      if (b.hasAttribute('data-row-menu') || b.hasAttribute('data-expr')) {
        target = b.closest('tr');
        if (b.hasAttribute('data-row-menu')) { menu.returnValue = ''; menu.showModal(); }
        else {
          math.querySelector('[data-expression]').value = this.row(target).fields.value.value;
          math.querySelector('[data-math-error]').textContent = '';
          math.showModal(); math.querySelector('input').select();
        }
      }
    });
    menu.querySelector('form').addEventListener('submit', event => {
      event.preventDefault();
      const action = event.submitter?.value;
      menu.close();
      if (['above', 'below', 'clone', 'delete'].includes(action)) run(this.action(target, action));
    });
    math.querySelector('form').addEventListener('submit', e => {
      if (e.submitter?.value === 'cancel') return;
      try {
        const n = arithmetic(math.querySelector('input').value);
        this.row(target).fields.value.value = String(Number(n.toFixed(this.rate ? 8 : 2))).replace('.', ',');
        this.mark(target);
      } catch { e.preventDefault(); math.querySelector('[data-math-error]').textContent = 'Проверьте числа, скобки и знаки действий.'; }
    });
    root.addEventListener('keydown', e => {
      const tab = e.target.closest('[data-tab]');
      if (tab && ['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) {
        e.preventDefault();
        const i = this.tabs.indexOf(tab), n = this.tabs.length;
        const next = this.tabs[e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + n) % n];
        next.focus(); next.click(); return;
      }
      if (e.altKey && /^[1-4]$/.test(e.key) && this.tabs[Number(e.key)-1]) {
        e.preventDefault(); this.tabs[Number(e.key)-1].click(); return;
      }
      const tr = e.target.closest('tbody tr');
      if (!tr || !e.target.matches('[data-field]')) return;
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Enter') {
        if (e.target.dataset.field === 'comment' && !mod) return;
        e.preventDefault();
        if (e.shiftKey || mod) run(this.action(tr, e.shiftKey ? 'above' : 'below'));
        else { this.ensureDraft(); const next = tr.nextElementSibling || tr; this.row(next).fields[e.target.dataset.field].focus(); }
      }
      if (mod && e.code === 'KeyD') { e.preventDefault(); run(this.action(tr, 'clone')); }
      if (mod && ['Backspace','Delete'].includes(e.key)) { e.preventDefault(); run(this.clear()); }
    });
  }
}

export function initialize() {
  const ledgers = [];
  const start = Promise.all([request('rest/v1/indicator_kinds'), request('rest/v1/indicator_units')]).then(async ([kinds, units]) => {
    for (const root of document.querySelectorAll('[data-ledger]')) ledgers.push(new Ledger(root, { kinds, units }));
    await Promise.all(ledgers.map(grid => grid.load()));
  });
  start.catch(e => document.querySelectorAll('[data-grid-status]').forEach(el => {
    el.textContent = 'Не удалось открыть таблицы. ' + e.message + ' Обновите страницу для повтора.';
  }));
  window.ELEGSO_CALC_GRID = {
    flush: async () => { await start; await Promise.all(ledgers.map(grid => grid.flush())); },
    refresh: async keys => {
      await start;
      await Promise.all(ledgers.filter(grid => keys.includes(grid.key)).map(grid => grid.load()));
      for (const key of keys.filter(key => !isMoney(key) && !ledgers.some(grid => grid.key === key))) changed(key, await rowsFor(key));
    },
  };
  window.addEventListener('beforeunload', e => {
    if (ledgers.some(g => [...g.models.values()].some(m => m.dirty || m.pending))) { e.preventDefault(); e.returnValue = ''; }
  });
}
