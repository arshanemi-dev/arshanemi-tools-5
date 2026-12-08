'use client';

import { GENERAL_GROUP, groupIdOf } from '@/lib/profitLoss/headerGroups';
import { headerUsages } from '@/lib/profitLoss/headerUsage';
import { columnIndex } from '@/lib/profitLoss/headerColumns';
import { canCombine, combineOf } from '@/lib/profitLoss/combineMode';
import { headerHierarchy } from '@/lib/profitLoss/headerHierarchy';
import { FORMAT_LABELS, TYPE_LABELS, saveWorkbook, sheetName } from './headersWorkbook';

// Template Settings › Header › New › Download Excel: the New table as Excel,
// Our Header by Our Header (lib/profitLoss/headerHierarchy.js — the same
// headers, in the same order, as the table):
//
//   "All Headers" — each Our Header's row (bold), then its marketplace
//     headers under it (Meesho_Cancelled, Flipkart_Cancelled…) as a group
//     Excel can fold with its +/− buttons; every column of the table and
//     more: Id, Market Place, Final Header Name, the sheet columns it reads,
//     its formula note and formula, Hover Description, type, format, Sum /
//     Avg, Shown / Hidden, category, your notes and where it's used.
//   then one sheet per marketplace — only its own headers, each beside its
//     Our Header.
//
// Every Our Header and every marketplace, whatever the search and the
// Market Places ticks show; what's in the editor, saved or not. Read-only
// paperwork — nothing is uploaded back from it.

const ALL_COLUMNS = [
  { header: 'Our Header', key: 'ourHeader', width: 26 },
  { header: 'Row', key: 'row', width: 17 },
  { header: 'Id', key: 'id', width: 16 },
  { header: 'Market Place', key: 'market', width: 13 },
  { header: 'Final Header Name', key: 'name', width: 30 },
  { header: 'Reads From (Marketplace › File › Sheet › Column)', key: 'readsFrom', width: 46 },
  { header: 'Formula Note', key: 'note', width: 24 },
  { header: 'Formula', key: 'formula', width: 60 },
  { header: 'Hover Description', key: 'description', width: 40 },
  { header: 'Type', key: 'type', width: 12 },
  { header: 'Format', key: 'format', width: 9 },
  { header: 'Sum / Avg', key: 'combine', width: 9 },
  { header: 'Dashboard', key: 'dashboard', width: 11 },
  { header: 'Category', key: 'category', width: 14 },
  { header: 'Header Details (your notes)', key: 'details', width: 30 },
  { header: 'Used in', key: 'usedIn', width: 40 },
];
const MARKETPLACE_COLUMNS = [
  { header: 'Our Header', key: 'ourHeader', width: 26 },
  { header: 'Our Header Id', key: 'ourHeaderId', width: 16 },
  { header: 'Id', key: 'id', width: 16 },
  { header: 'Final Header Name', key: 'name', width: 30 },
  { header: 'Reads From (File › Sheet › Column)', key: 'readsFrom', width: 46 },
  { header: 'Formula Note', key: 'note', width: 24 },
  { header: 'Formula', key: 'formula', width: 60 },
  { header: 'Hover Description', key: 'description', width: 40 },
  { header: 'Type', key: 'type', width: 12 },
  { header: 'Format', key: 'format', width: 9 },
  { header: 'Dashboard', key: 'dashboard', width: 11 },
  { header: 'Header Details (your notes)', key: 'details', width: 30 },
  { header: 'Used in', key: 'usedIn', width: 40 },
];

const byCreated = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
const typeOf = (h) => TYPE_LABELS[h.type] || h.type || '';
const formatOf = (h) => (h.type === 'date' ? 'Date' : FORMAT_LABELS[h.format] || h.format || '');

// The rows of every sheet → { all: [row], marketplaces: [{ name, rows }] }.
// `marketplaces` = the ones to list, from the Header section ([{ id,
// marketplaceName, createdAt }] — oldest first, as on screen); null = every
// one of the draft's own (config.marketplaces). `headerGroups` = { groups,
// members } or null; `isHidden(headerId)` = the Show / Hide switch.
export function headerHierarchyRows({ config, marketplaces = null, headerGroups = null, isHidden = () => false, sort } = {}) {
  const headers = config?.headers || [];
  const draftMps = config?.marketplaces || [];
  const mps = (marketplaces ? [...marketplaces].sort(byCreated).map((m) => ({ id: m.id, name: m.marketplaceName || m.name || 'Marketplace' }))
    : draftMps.map((m) => ({ id: m.id, name: m.name || 'Marketplace' })));
  const idx = columnIndex({ headers, marketplaces: draftMps });
  const reads = (id, scope = null, withMarketplace = true) => idx.picksOf(id, scope).map((k) => {
    const c = idx.byKey.get(k);
    if (!c) return '';
    const path = withMarketplace ? c.path : c.path.split(' › ').slice(1).join(' › ');
    return c.hid ? `${path} (${c.hid})` : path;
  }).filter(Boolean);
  const groups = headerGroups?.groups?.length ? headerGroups.groups : [GENERAL_GROUP];
  const category = (id) => groups.find((g) => g.id === ((headerGroups && groupIdOf(headerGroups, id)) || GENERAL_GROUP.id))?.name || GENERAL_GROUP.name;
  const common = (h) => ({
    id: h.id,
    note: h.formulaNote || '',
    formula: h.type === 'formula' ? h.formula || '' : '',
    type: typeOf(h),
    format: formatOf(h),
    dashboard: isHidden(h.id) ? 'Hidden' : 'Shown',
    details: h.details || '',
    usedIn: headerUsages(config, h).join('\n'),
  });

  const tree = headerHierarchy({ headers, marketplaces: mps, draftMarketplaces: draftMps, sort });
  const all = [];
  const perMp = new Map(mps.map((m) => [m.id, []]));
  for (const { base, subs, extras } of tree) {
    const own = reads(base.id);
    all.push({
      level: 0,
      ourHeader: base.name,
      row: 'Our Header',
      market: 'All · common',
      name: base.name,
      readsFrom: own.length ? own.join('\n')
        : base.primitive ? `Worked out by the engine (${base.primitive})`
          : subs.length ? 'Takes the value of its marketplace headers (rows below)' : '',
      description: base.description || '',
      combine: canCombine(base) ? (combineOf(base) === 'avg' ? 'Avg' : 'Sum') : '',
      category: category(base.id),
      ...common(base),
    });
    const description = (h) => h.description || (base.description ? `(uses the common one) ${base.description}` : '');
    for (const { marketplace, header } of subs) {
      all.push({
        level: 1,
        ourHeader: base.name,
        row: 'Marketplace header',
        market: marketplace.name,
        name: header.name,
        readsFrom: reads(header.id, [marketplace.id]).join('\n'),
        description: description(header),
        combine: '',
        category: category(header.id),
        ...common(header),
      });
      perMp.get(marketplace.id).push({
        ourHeader: base.name,
        ourHeaderId: base.id,
        name: header.name,
        readsFrom: reads(header.id, [marketplace.id], false).join('\n'),
        description: description(header),
        ...common(header),
      });
    }
    for (const h of extras) {
      all.push({
        level: 1,
        ourHeader: base.name,
        row: 'Not linked',
        market: 'Not linked',
        name: h.name,
        readsFrom: reads(h.id).join('\n'),
        description: description(h),
        combine: '',
        category: category(h.id),
        ...common(h),
      });
    }
  }
  return { all, marketplaces: mps.map((m) => ({ name: m.name, rows: perMp.get(m.id) })) };
}

const FILL = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEAD = 'FF1565C0';
const OUR_ROW = 'FFDBEAFE'; // an Our Header's row

function styledSheet(wb, name, columns, opts = {}) {
  const ws = wb.addWorksheet(name, opts);
  ws.columns = columns;
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = FILL(HEAD);
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 30;
  return ws;
}

function finish(ws, columns, count) {
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  if (count) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: count + 1, column: columns.length } };
}

// The exceljs workbook — "All Headers", then a sheet per marketplace.
export async function buildHeaderHierarchyWorkbook(opts) {
  // Loaded on the click — exceljs is far too large for the page's first load.
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Barmeto Profit & Loss';
  const { all, marketplaces } = headerHierarchyRows(opts);
  const taken = new Set();

  // Each Our Header's row sits above its group, so Excel's +/− folds the
  // marketplace rows under it.
  const ws = styledSheet(wb, sheetName('All Headers', taken), ALL_COLUMNS, {
    properties: { outlineLevelRow: 1, outlineProperties: { summaryBelow: false, summaryRight: false } },
  });
  for (const r of all) {
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top', wrapText: true };
    if (r.level === 0) {
      row.font = { bold: true };
      row.fill = FILL(OUR_ROW);
    } else {
      row.outlineLevel = 1;
      row.getCell('ourHeader').font = { color: { argb: 'FF94A3B8' } };
      row.getCell('name').alignment = { vertical: 'top', wrapText: true, indent: 1 };
    }
  }
  finish(ws, ALL_COLUMNS, all.length);

  for (const m of marketplaces) {
    const mws = styledSheet(wb, sheetName(m.name, taken), MARKETPLACE_COLUMNS);
    for (const r of m.rows) {
      const row = mws.addRow(r);
      row.alignment = { vertical: 'top', wrapText: true };
      row.getCell('ourHeader').font = { bold: true };
    }
    if (!m.rows.length) mws.addRow({ ourHeader: `${m.name} has no headers of its own yet.` }).font = { italic: true, color: { argb: 'FF64748B' } };
    finish(mws, MARKETPLACE_COLUMNS, m.rows.length);
  }
  return wb;
}

export async function downloadHeaderHierarchyWorkbook(opts) {
  await saveWorkbook(await buildHeaderHierarchyWorkbook(opts), 'header-hierarchy');
}
