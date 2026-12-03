import { columnLetter } from './sheetLayout';
import { splitHeaderNote } from './headerNote';

// How one saved sheet of a file is read — for the Formula column of
// Template Settings › All Marketplaces (and its Excel download). `sheet` is
// a fileSlot.sheets[] entry as "Save All Sheets" stores it ({ name,
// include, orientation, headerIndexes, headerIndexAuto, valueSpec,
// valueFrom, valueTo, headers, dataCount, formulas, formulaRows, cells }).
// → { name, include, unit ('row' | 'column'), header, formula, data, auto: { header, data },
//     headerAt, formulaAt, dataAt, sampleAt, headerCount, formulaCount,
//     span, dataCount, inCell, summary } — `header` / `formula` / `data`
// short labels ("Header rows 2 + 3", "Formula row 3", "Data row 4 → end");
// `headerAt` / `formulaAt` / `dataAt` the same without words ("2 + 3",
// "3", "4 → end") for a table; `sampleAt` the value lines the sample file
// really had ("4–2677"); `span` where the headers sit ("columns A–AQ");
// `summary` one plain sentence. Pure.

const plural = (n, word) => `${n.toLocaleString('en-IN')} ${word}${n === 1 ? '' : 's'}`;

export function sheetReadInfo(sheet = {}) {
  const isCol = sheet.orientation === 'column';
  const unit = isCol ? 'column' : 'row';
  const line = (n) => (isCol ? columnLetter(n) : String(n));
  const lines = (list) => list.map(line).join(' + ');
  const headers = Array.isArray(sheet.headers) ? sheet.headers : [];
  const name = sheet.name ?? null;

  if (sheet.include === false) {
    return {
      name, include: false, unit, header: '', formula: '', data: '', auto: {}, headerAt: '', formulaAt: '', dataAt: '', sampleAt: '',
      headerCount: 0, formulaCount: 0, span: '', dataCount: 0, inCell: 0, summary: 'Skipped — not read.',
    };
  }

  // Header line(s)
  const headerLines = (Array.isArray(sheet.headerIndexes) && sheet.headerIndexes.length ? sheet.headerIndexes : [sheet.headerIndex])
    .map(Number).filter((n) => n > 0);
  const headerAuto = sheet.headerIndexAuto !== false;
  const header = headerLines.length ? `Header ${unit}${headerLines.length > 1 ? 's' : ''} ${lines(headerLines)}` : '';

  // Formula / legend line(s) — saved since formulas were read; for an older
  // save, the lines between the headers and the first value line.
  const hasFormulas = sheet.formulas && Object.keys(sheet.formulas).length > 0;
  let formulaLines = Array.isArray(sheet.formulaRows) ? sheet.formulaRows.map(Number).filter((n) => n > 0) : [];
  if (!formulaLines.length && hasFormulas && headerLines.length && sheet.valueFrom) {
    for (let n = Math.max(...headerLines) + 1; n < sheet.valueFrom; n++) formulaLines.push(n);
  }
  if (!hasFormulas) formulaLines = [];
  const formula = formulaLines.length ? `Formula ${unit}${formulaLines.length > 1 ? 's' : ''} ${lines(formulaLines)}` : '';

  // Value lines
  const spec = String(sheet.valueSpec || '').trim();
  let data = '';
  let dataAt = '';
  let dataWords = '';
  let dataAuto = false;
  const toEnd = /^([a-z]+|\d+)\s*-\s*(end)?$/i.exec(spec);
  const range = /^([a-z]+|\d+)\s*-\s*([a-z]+|\d+)$/i.exec(spec);
  if (toEnd) {
    dataAt = `${toEnd[1].toUpperCase()} → end`;
    data = `Data ${unit} ${dataAt}`;
    dataWords = `data from ${unit} ${toEnd[1].toUpperCase()} to the end`;
  } else if (range) {
    dataAt = `${range[1].toUpperCase()}–${range[2].toUpperCase()}`;
    data = `Data ${unit}s ${dataAt}`;
    dataWords = `data on ${unit}s ${range[1].toUpperCase()}–${range[2].toUpperCase()} only`;
  } else if (spec) {
    dataAt = spec;
    data = `Data ${unit}s ${spec}`;
    dataWords = `data on ${unit}s ${spec} only`;
  } else if (sheet.valueFrom) {
    dataAuto = true;
    dataAt = `${line(sheet.valueFrom)} → end`;
    data = `Data ${unit} ${dataAt}`;
    dataWords = `data from ${unit} ${line(sheet.valueFrom)} to the end`;
  } else {
    dataAuto = true;
    data = 'No data in sample';
    dataWords = 'data starts on the first filled line after the headers (the sample had none)';
  }

  // Where the headers sit: first and last column (row on a column sheet).
  const cells = sheet.cells || {};
  const first = cells[headers[0]];
  const last = cells[headers[headers.length - 1]];
  const span = first && last ? `${isCol ? 'rows' : 'columns'} ${first === last ? first : `${first}–${last}`}` : '';

  const inCell = headers.filter((h) => splitHeaderNote(h).note).length;

  // Top to bottom: skipped lines, headers, formula line, data.
  const parts = [];
  const top = headerLines.length ? Math.min(...headerLines) : 1;
  if (top === 2) parts.push(`${unit} ${line(1)} is skipped`);
  else if (top > 2) parts.push(`${unit}s ${line(1)}–${line(top - 1)} are skipped`);
  if (headerLines.length) {
    parts.push(`headers ${headerAuto ? 'found automatically on' : 'on'} ${unit}${headerLines.length > 1 ? 's' : ''} ${lines(headerLines)}${headerLines.length > 1 ? ', joined as “Group › Header”' : ''}`);
  } else {
    parts.push('headers found automatically');
  }
  if (formulaLines.length) parts.push(`${unit} ${lines(formulaLines)} gives each header’s formula or letter`);
  if (inCell) parts.push(`${plural(inCell, 'header')} ${inCell === 1 ? 'has' : 'have'} the formula written inside the header`);
  parts.push(dataWords);
  const sentence = parts.join('; ');
  const summary = `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;

  const dataCount = Number(sheet.dataCount) || 0;
  return {
    name,
    include: true,
    unit,
    header,
    formula,
    data,
    auto: { header: headerAuto && headerLines.length > 0, data: dataAuto },
    headerAt: headerLines.length ? lines(headerLines) : '',
    formulaAt: formulaLines.length ? lines(formulaLines) : '',
    dataAt,
    sampleAt: dataCount && sheet.valueFrom && sheet.valueTo ? `${line(sheet.valueFrom)}–${line(sheet.valueTo)}` : '',
    headerCount: headers.length,
    formulaCount: hasFormulas ? Object.keys(sheet.formulas).length : 0,
    span,
    dataCount,
    inCell,
    summary,
  };
}

// The value lines a sample really had: "rows 4–2677 (2,674)", or that it had none.
export function sampleText(info) {
  if (!info.include) return '';
  return info.sampleAt ? `${info.unit}s ${info.sampleAt} (${info.dataCount.toLocaleString('en-IN')})` : 'empty this time (still read)';
}

// One line per sheet for plain text (the Excel download):
// "Order Payments — Header row 2 · Formula row 3 · Data row 4 → end ·
// 43 headers, columns A–AQ · 28 formulas · in the sample: rows 4–2677
// (2,674). Row 1 is skipped; headers on row 2; …"
export function sheetReadLine(info) {
  if (!info.include) return `${info.name ?? 'Sheet'} — skipped, not read.`;
  const labels = [
    info.header, info.formula, info.data,
    `${plural(info.headerCount, 'header')}${info.span ? `, ${info.span}` : ''}`,
    info.formulaCount ? plural(info.formulaCount, 'formula') : '',
    info.dataAt ? `in the sample: ${sampleText(info)}` : '', // no dataAt: the label already says "No data in sample"
  ].filter(Boolean);
  return `${info.name ?? 'Sheet'} — ${labels.join(' · ')}. ${info.summary}`;
}
