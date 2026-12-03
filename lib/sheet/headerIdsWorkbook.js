import { formulasBySheet, headerPath } from '@/lib/profitLoss/headerIds';
import { saveWorkbook } from './headersWorkbook';
import { sheetReadLine } from './sheetSummary';

// Template Settings › All Marketplaces → "Download Excel": the same table
// the page shows — Marketplace name | File Name | Formula | Header Id — one
// row per header, the marketplace / file / formula cells merged down over
// their rows, plus the header's path, column and own formula. `table` =
// lib/profitLoss/headerIds.js headerIdTable (already filtered or not).

// A file's Formula cell — the same details the page shows: how many sheets the file has / reads / skips, headers and formulas; each
// sheet's Header / Formula / Value rows, what the sample had and how many
// headers (sheetSummary.js); then every formula, sheet by sheet, with its
// Header Id ("ms-14 Meesho Commission (Incl. GST): G = - (B + C) * F").
export function fileFormulaText(file) {
  if (!file) return '';
  const reading = file.reading || [];
  const groups = formulasBySheet(file);
  const formulaCount = groups.reduce((n, g) => n + g.list.length, 0);
  const readCount = reading.filter((r) => r.include).length;
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  const totals = reading.length
    ? `${count(reading.length, 'sheet')} in the file · ${readCount} read · ${reading.length - readCount} skipped · ${count(file.headers.length, 'header')} · ${count(formulaCount, 'formula')}`
    : '';
  const formulas = groups.map((g) => [
    `${g.sheet ?? 'Sheet'} (${g.list.length}):`,
    ...g.list.map((h) => `${h.hid ? `${h.hid} ` : ''}${h.label}: ${[h.formula, h.note].filter(Boolean).join(' · ')}`),
  ].join('\n'));
  return [
    reading.length ? `How this file is read — ${totals}\n${reading.map(sheetReadLine).join('\n')}` : '',
    formulas.length ? `Formulas from the sheets:\n${formulas.join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

export async function buildHeaderIdsWorkbook(table = []) {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Header Ids');
  ws.columns = [
    { header: 'Marketplace name', key: 'mp', width: 18 },
    { header: 'File Name', key: 'file', width: 22 },
    { header: 'Formula', key: 'formula', width: 60 },
    { header: 'Header Id', key: 'hid', width: 48 },
    { header: 'Header Path (Marketplace > File > Sheet > Header)', key: 'path', width: 70 },
    { header: 'Column', key: 'cell', width: 9 },
    { header: 'Header formula', key: 'hformula', width: 44 },
  ];
  ws.getRow(1).font = { bold: true };
  ws.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
  ws.views = [{ state: 'frozen', ySplit: 1 }];

  const middle = { vertical: 'middle', horizontal: 'center', wrapText: true };
  for (const m of table) {
    const mStart = ws.rowCount + 1;
    for (const f of m.files.length ? m.files : [null]) {
      const fStart = ws.rowCount + 1;
      const headers = f?.headers.length ? f.headers : [null];
      headers.forEach((h, i) => {
        ws.addRow({
          mp: ws.rowCount + 1 === mStart ? m.name : '',
          file: i === 0 ? f?.label ?? '' : '',
          formula: i === 0 ? fileFormulaText(f) : '',
          hid: h?.hid ?? '',
          path: h ? headerPath(h, ' > ') : '',
          cell: h?.cell ?? '',
          hformula: h ? [h.formula, h.note].filter(Boolean).join(' · ') : '',
        });
      });
      const fEnd = ws.rowCount;
      if (fEnd > fStart) {
        ws.mergeCells(fStart, 2, fEnd, 2);
        ws.mergeCells(fStart, 3, fEnd, 3);
      }
      ws.getCell(fStart, 2).alignment = middle;
      ws.getCell(fStart, 3).alignment = { vertical: 'top', wrapText: true };
    }
    const mEnd = ws.rowCount;
    if (mEnd > mStart) ws.mergeCells(mStart, 1, mEnd, 1);
    ws.getCell(mStart, 1).alignment = middle;
    ws.getCell(mStart, 1).font = { bold: true };
  }
  return wb;
}

export async function downloadHeaderIdsWorkbook(table) {
  await saveWorkbook(await buildHeaderIdsWorkbook(table), 'marketplace-header-ids');
}
