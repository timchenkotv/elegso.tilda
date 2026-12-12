// Share the published calculator's two complete report renderers, including its standalone A4 document.
import { createHash } from 'node:crypto';
import source from '../../../www/calc_nst/index.html?raw';
import cutoff from '../../../www/assets/calc-report-cutoff.js?raw';
import printDocument from '../../../www/assets/calc-print-document.js?raw';
import cbrImport from '../../../www/assets/cbr-key-rate-import.js?raw';
import session from './session.js?raw';
import printRules from './paper.css?raw';

function section(id) {
  const begin = source.indexOf('<div id="' + id + '"');
  const style = source.indexOf('<style>', begin);
  const script = source.indexOf('<script>', style);
  const end = source.indexOf('</script>', script);
  if (begin < 0 || style < begin || script < style || end < script) throw new Error('Missing calculator section ' + id);
  return { html: source.slice(begin, style).trim(), js: source.slice(script + 8, end) };
}

function replaceOnce(source, before, after) {
  if (source.split(before).length !== 2) throw new Error('Calculator integration changed at ' + before);
  return source.replace(before, () => after);
}
const report = section('elegso-saldo-ab');
const print = section('elegso-saldo-print');
function printIds(source) {
  return source.replace(/(id="|#)(repDate|btnCal|calMonth|calYear|calGrid|cal)\b/g, '$1print-$2');
}
function flushBeforeReport(js) {
  const start = 'async function fetchAllBalance(reportISO, sessionId, cutoffISO){';
  return replaceOnce(js, start, start + '\n    await window.ELEGSO_CALC_GRID.flush();');
}
export const reportHtml = report.html
  .replace('class="table-wrap"', 'class="table-wrap" role="region" tabindex="0" aria-label="Результат расчёта, прокрутка по строкам и столбцам"')
  .replace('<h3 class="title">Расчет сальдо исполнения обязательств</h3>', '<h2 class="title">Отчёт по периодам</h2>');
export const printHtml = printIds(print.html);
const reportJs = flushBeforeReport(report.js)
  .replace("qs('#reportModal').hidden = false;", "ROOT.querySelector('.table-wrap').focus({preventScroll:true}); document.querySelector('[data-report-status]').textContent = 'Отчёт сформирован. Строк: ' + rows.length;")
  .replace("${(err && err.message)||'неизвестная ошибка'}", "${escapeHTML((err && err.message)||'неизвестная ошибка')}");
// All original print fields are retained; express physical column widths as proportions on A4.
const columnPercentages = `
    const widths = cols.map(col => Number(col.match(/width:(\\d+)mm/)[1]));
    const totalWidth = widths.reduce((sum, width) => sum + width, 0);
    const colsHTML = widths.map(width =>
      '<col style="width:' + (100 * width / totalWidth) + '%">'
    ).join('');
`;
const printBody = '</head> <body> <div class="wrap">';
const printControls = '<button type="button" class="print-action" onclick="window.print()">Печать / сохранить PDF</button>';
const printWithSizing = replaceOnce(flushBeforeReport(printIds(print.js)), "const colsHTML = cols.join('');", columnPercentages);
const printJs = replaceOnce(printWithSizing, printBody,
  '<style>' + printRules + '</style></head> <body>' + printControls + '<div class="wrap">');
const cbrJs = replaceOnce(cbrImport, 'const response = await fetch(API_URL, {', 'await window.ELEGSO_CALC_GRID.flush();\n        const response = await fetch(API_URL, {');
export const engine = [session, reportJs, printJs,
  cutoff.replace("printRow.querySelector('#repDate')", "printRow.querySelector('#print-repDate')"),
  printIds(printDocument), cbrJs].join('\n;\n');
export const engineName = 'report-' + createHash('sha256').update(engine).digest('hex').slice(0, 16) + '.js';
