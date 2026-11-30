'use client';

import { AGGREGATE_BUILTIN_NAMES, HEADER_DESCRIPTION_MAX_WORDS, capWords, makeHeader } from '@/data/templateSchema';
import { headerNameProblem, withHeaderUpdate } from '@/lib/profitLoss/headerUsage';

// Template Settings › Header › Our Headers Sheet — the Our Headers as a
// sheet to edit in Excel and upload back:
//     _id | Header Name | Type | Description | Format
// Type and Format are dropdowns. Upload (readOurHeadersSheet) is compared
// row by row with the header of the same _id (diffOurHeadersSheet); the
// admin accepts or declines each change (HeaderImportModal) and only the
// accepted ones go into the draft (withAcceptedSheetChanges). A row with no
// _id — or one that isn't a header here — is a new header. A header missing
// from the sheet is left as it is: the sheet never deletes anything.
// The same rules as the Edit popup (HeaderEditModal): a required / built-in
// header's name and type are locked; a Date header has no Format; a header
// becomes a Formula only if it already has a formula (formulas are written
// in Template Settings, not here); a rename is written into every formula
// that used the old name (withHeaderUpdate).

export const TYPE_OPTIONS = [['number', 'Number'], ['text', 'Text'], ['alphanumeric', 'Alphanumeric'], ['date', 'Date'], ['formula', 'Formula']];
export const FORMAT_OPTIONS = [['money', '₹ Money'], ['int', 'Count'], ['pct', '%'], ['text', 'Text']];
const TYPE_LABEL = Object.fromEntries(TYPE_OPTIONS);
const FORMAT_LABEL = Object.fromEntries(FORMAT_OPTIONS);
export const typeLabel = (t) => TYPE_LABEL[t] || t || '';
export const formatLabel = (f) => FORMAT_LABEL[f] || f || '';

const SHEET_NAME = 'Our Headers';
const SPARE_ROWS = 300; // blank rows under the headers with the dropdowns ready — for new headers

const squash = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9%₹]+/g, '');
const norm = (s) => String(s ?? '').trim().toLowerCase();
// What a Type / Format cell may say → its value (the label, the stored key, a few plain words).
const TYPE_WORDS = { number: 'number', num: 'number', numeric: 'number', text: 'text', alphanumeric: 'alphanumeric', alphanum: 'alphanumeric', date: 'date', formula: 'formula' };
const FORMAT_WORDS = { '₹money': 'money', money: 'money', rupees: 'money', '₹': 'money', inr: 'money', currency: 'money', count: 'int', int: 'int', integer: 'int', number: 'int', '%': 'pct', pct: 'pct', percent: 'pct', percentage: 'pct', text: 'text' };
// The format a header of `type` starts with (the Edit popup's choice).
const defaultFormat = (type) => (type === 'text' || type === 'alphanumeric' || type === 'date' ? 'text' : 'money');

// ── download ────────────────────────────────────────────────────────────────

// The sheet as an exceljs workbook (downloadOurHeadersSheet saves it).
export async function buildOurHeadersWorkbook(headers = []) {
  // Loaded on the click — exceljs is far too large for the page's first load.
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Barmeto Profit & Loss';
  const ws = wb.addWorksheet(SHEET_NAME);
  ws.columns = [
    { header: '_id', key: 'id', width: 18 },
    { header: 'Header Name', key: 'name', width: 34 },
    { header: 'Type', key: 'type', width: 15 },
    { header: 'Description', key: 'description', width: 64 },
    { header: 'Format', key: 'format', width: 12 },
  ];
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1565C0' } };
  head.alignment = { vertical: 'middle' };
  ws.getCell('A1').note = 'Matches each row to its header — don’t change it. Leave it blank on a new row to add a new header.';
  ws.getCell('B1').note = 'The header’s name. A rename is written into every formula that uses it. Locked (grey) for required / built-in headers.';
  ws.getCell('C1').note = 'Pick from the list. A header can become a Formula only if it already has a formula — write formulas in Template Settings. Locked (grey) for required / built-in headers.';
  ws.getCell('D1').note = `Shown on the dashboard when hovering the ⓘ beside the column (up to ${HEADER_DESCRIPTION_MAX_WORDS} words).`;
  ws.getCell('E1').note = 'Pick from the list. A Date header has no format — leave it blank.';

  const grey = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEEF1F5' } };
  headers.forEach((h) => {
    const row = ws.addRow({
      id: h.id,
      name: h.name || '',
      type: typeLabel(h.type),
      description: h.description || '',
      format: h.type === 'date' ? '' : formatLabel(h.format || 'money'),
    });
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(1).font = { color: { argb: 'FF6B7280' } };
    row.getCell(1).fill = grey;
    if (h.reserved) {
      for (const c of [2, 3]) {
        row.getCell(c).fill = grey;
        row.getCell(c).note = 'Locked — a required / built-in header’s name and type can’t be changed.';
      }
    }
  });

  // The dropdowns — on every header row and the spare rows under them.
  const typeList = { type: 'list', allowBlank: true, formulae: [`"${TYPE_OPTIONS.map(([, l]) => l).join(',')}"`], showErrorMessage: true, errorTitle: 'Type', error: 'Pick a Type from the list.' };
  const formatList = { type: 'list', allowBlank: true, formulae: [`"${FORMAT_OPTIONS.map(([, l]) => l).join(',')}"`], showErrorMessage: true, errorTitle: 'Format', error: 'Pick a Format from the list.' };
  for (let r = 2; r <= headers.length + 1 + SPARE_ROWS; r += 1) {
    ws.getCell(r, 3).dataValidation = typeList;
    ws.getCell(r, 5).dataValidation = formatList;
  }
  ws.views = [{ state: 'frozen', xSplit: 2, ySplit: 1 }];
  if (headers.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: headers.length + 1, column: 5 } };
  return wb;
}

export async function downloadOurHeadersSheet(headers = []) {
  const wb = await buildOurHeadersWorkbook(headers);
  const buf = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `our-headers-${new Date().toISOString().slice(0, 10)}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ── upload ──────────────────────────────────────────────────────────────────

const COLUMN_WORDS = {
  id: ['id', 'headerid'],
  name: ['headername', 'name', 'header'],
  type: ['type', 'headertype'],
  description: ['description', 'desc', 'headerdescription'],
  format: ['format', 'headerformat'],
};
function columnsOf(line) {
  const cols = {};
  (line || []).forEach((cell, i) => {
    const key = squash(cell);
    for (const [field, words] of Object.entries(COLUMN_WORDS)) {
      if (cols[field] == null && words.includes(key)) cols[field] = i;
    }
  });
  return cols;
}

// An uploaded Our Headers sheet → { sheetName, rows: [{ id, name, type,
// description, format }] } — a field is undefined when the sheet has no
// such column (so it changes nothing) — or null when no tab of the file has
// the _id and Header Name columns. Reads .xlsx / .xls / .csv.
export async function readOurHeadersSheet(file) {
  const { readWorkbook, sheetBase } = await import('./sheetLayout');
  const wb = readWorkbook(await file.arrayBuffer(), file.name);
  for (const sheetName of wb.SheetNames) {
    const matrix = sheetBase(wb.Sheets[sheetName], wb).matrix || [];
    for (let r = 0; r < Math.min(matrix.length, 10); r += 1) {
      const cols = columnsOf(matrix[r]);
      if (cols.id == null || cols.name == null) continue;
      const cell = (line, field) => (cols[field] == null ? undefined : String(line?.[cols[field]] ?? ''));
      const rows = matrix.slice(r + 1).map((line) => ({
        id: cell(line, 'id'),
        name: cell(line, 'name'),
        type: cell(line, 'type'),
        description: cell(line, 'description'),
        format: cell(line, 'format'),
      }));
      return { sheetName, rows };
    }
  }
  return null;
}

// ── compare ─────────────────────────────────────────────────────────────────

const readType = (raw) => {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null };
  const value = TYPE_WORDS[squash(s)];
  return value ? { value } : { problem: `Type “${s}” isn’t one of ${TYPE_OPTIONS.map(([, l]) => l).join(', ')}` };
};
const readFormat = (raw) => {
  const s = String(raw ?? '').trim();
  if (!s) return { value: null };
  const value = FORMAT_WORDS[squash(s)];
  return value ? { value } : { problem: `Format “${s}” isn’t one of ${FORMAT_OPTIONS.map(([, l]) => l).join(', ')}` };
};

// One header's four sheet fields, as compared.
const fieldsOf = (h) => ({
  name: h.name || '',
  type: h.type || 'number',
  format: h.type === 'date' ? 'text' : h.format || 'money',
  description: String(h.description || '').trim(),
});

// The sheet's rows against the headers in `config` →
// { items, unchanged, missing }. `items` = what the sheet would change, in
// sheet order: { key, kind: 'change' | 'new', id, before (a 'change'),
// after, changed: ['name' | 'type' | 'format' | 'description'], notes,
// problems } — an item with problems can't be accepted. `unchanged` = rows
// that match their header; `ignored` = [{ name, note }] — a locked name /
// type edited on a row with nothing else changed; `missing` = headers the
// sheet doesn't have (left as they are).
export function diffOurHeadersSheet(config, rows = []) {
  const headers = config?.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const seen = new Set();
  const items = [];
  const ignored = [];
  let unchanged = 0;

  rows.forEach((row, i) => {
    const id = String(row.id ?? '').trim();
    const name = String(row.name ?? '').trim();
    const blank = [row.id, row.name, row.type, row.description, row.format].every((v) => String(v ?? '').trim() === '');
    if (blank) return;
    const notes = [];
    const problems = [];
    const type = readType(row.type);
    const format = readFormat(row.format);
    if (type.problem) problems.push(type.problem);
    if (format.problem) problems.push(format.problem);
    let description;
    if (row.description !== undefined) {
      const text = String(row.description).trim();
      description = capWords(text).trim();
      if (description !== text) notes.push(`Description cut to ${HEADER_DESCRIPTION_MAX_WORDS} words`);
    }

    const h = id ? byId.get(id) : null;
    if (h && seen.has(id)) {
      items.push({ key: `row${i}`, kind: 'change', id, before: fieldsOf(h), after: fieldsOf(h), changed: [], notes, problems: ['This _id is in the sheet more than once — only its first row is used'] });
      return;
    }

    if (h) { // a header we have — what changes on it
      seen.add(id);
      const before = fieldsOf(h);
      const after = { ...before };
      if (!name) problems.push('Header Name is empty — to remove a header, use Delete');
      else if (name !== before.name) {
        if (h.reserved) notes.push(`Name is locked — kept as “${before.name}”`);
        else after.name = name;
      }
      if (type.value && type.value !== before.type) {
        if (h.reserved) notes.push(`Type is locked — kept as ${typeLabel(before.type)}`);
        else if (type.value === 'formula' && !String(h.formula || '').trim()) problems.push('It has no formula — make it a Formula header with Edit, where the formula is written');
        else after.type = type.value;
      }
      if (after.type === 'date') after.format = 'text';
      else if (format.value) after.format = format.value;
      else if (before.type === 'date') after.format = defaultFormat(after.type); // a Date header had none
      if (description !== undefined) after.description = description;
      const changed = ['name', 'type', 'format', 'description'].filter((f) => after[f] !== before[f]);
      if (!changed.length && !problems.length) {
        unchanged += 1;
        for (const note of notes) ignored.push({ name: before.name, note }); // a locked name / type edited in the sheet
        return;
      }
      items.push({ key: id, kind: 'change', id, before, after, changed, notes, problems });
      return;
    }

    // A new header — no _id, or one that isn't a header here.
    if (id) notes.push(`_id “${id}” isn’t one of your headers — added as a new header`);
    const t = type.value || 'number';
    if (!name) problems.push('Header Name is empty');
    if (t === 'formula') problems.push('A Formula header needs its formula — add it with the Add button');
    const after = {
      name,
      type: t,
      format: t === 'date' ? 'text' : format.value || defaultFormat(t),
      description: description || '',
    };
    items.push({ key: `new${i}`, kind: 'new', id: null, before: null, after, changed: ['name', 'type', 'format', 'description'], notes, problems });
  });

  // Names — as they'd be with every row of the sheet applied: no two alike,
  // no [ ], no built-in name. A header the sheet leaves alone keeps its own.
  const projected = [
    ...headers.map((h) => {
      const it = items.find((x) => x.kind === 'change' && x.id === h.id && !x.problems.length);
      return { key: h.id, name: it ? it.after.name : h.name, moved: !!it?.changed.includes('name') };
    }),
    ...items.filter((x) => x.kind === 'new' && !x.problems.length).map((x) => ({ key: x.key, name: x.after.name, moved: true })),
  ];
  for (const it of items) {
    const renamed = it.kind === 'new' ? !!it.after.name : it.changed.includes('name');
    if (!renamed || it.problems.length) continue;
    const { name } = it.after;
    if (/[[\]]/.test(name)) { it.problems.push('A header name can’t contain [ or ]'); continue; }
    if (AGGREGATE_BUILTIN_NAMES.some((b) => norm(b) === norm(name))) { it.problems.push(`“${name}” is a built-in name`); continue; }
    const self = it.kind === 'new' ? it.key : it.id;
    const clash = projected.find((p) => p.key !== self && norm(p.name) === norm(name));
    if (clash) it.problems.push(clash.moved ? `Another row would also be called “${name}”` : `Another header is already called “${name}”`);
  }

  return { items, unchanged, ignored, missing: headers.filter((h) => !seen.has(h.id)).length };
}

// ── apply ───────────────────────────────────────────────────────────────────

// The accepted items, in sheet order, onto `config` → { config, applied,
// skipped: [{ name, why }] }. Each is checked again against the config as it
// is by then (another accepted change may have taken a name). Pure.
export function withAcceptedSheetChanges(config, items = []) {
  let next = config;
  let applied = 0;
  const skipped = [];
  for (const it of items) {
    if (it.problems?.length) { skipped.push({ name: it.after?.name || it.before?.name || 'Row', why: it.problems[0] }); continue; }
    if (it.kind === 'new') {
      const problem = headerNameProblem(next, null, it.after.name);
      if (problem) { skipped.push({ name: it.after.name, why: problem }); continue; }
      const header = { ...makeHeader({ name: it.after.name, type: it.after.type, source: 'manual' }), format: it.after.format, description: it.after.description };
      next = { ...next, headers: [...(next.headers || []), header] };
      applied += 1;
      continue;
    }
    const h = (next.headers || []).find((x) => x.id === it.id);
    if (!h) { skipped.push({ name: it.before?.name || it.id, why: 'it was deleted' }); continue; }
    const patch = {};
    for (const f of it.changed) patch[f] = it.after[f];
    if (patch.name !== undefined) {
      const problem = headerNameProblem(next, it.id, patch.name);
      if (problem) { skipped.push({ name: h.name, why: problem }); continue; }
    }
    next = withHeaderUpdate(next, it.id, patch);
    applied += 1;
  }
  return { config: next, applied, skipped };
}
