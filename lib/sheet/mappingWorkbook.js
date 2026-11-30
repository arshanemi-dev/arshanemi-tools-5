'use client';

import { GENERAL_GROUP, groupIdOf } from '@/lib/profitLoss/headerGroups';
import { isColumnMapped, mappedColumnsByHeader, marketplaceColumns } from '@/lib/profitLoss/marketplaceHeaders';
import { DEFAULT_LIST_SORT, sortItems } from '@/lib/profitLoss/listSort';
import { addAllHeadersSheet, saveWorkbook, sheetName } from './headersWorkbook';

// Template Settings › Header › Download Categories: the Header mapping
// table (HeaderMappingTable) as Excel, laid out like the screen — the
// column heads, then a Mapped part and an Unmapped part:
//   Our Headers Mapped By | Our Headers (General) | Our Headers (<category>)… | <Marketplace>…
//   Mapped   — one row per mapped Our Header: its name; in its category's
//              column its own name plus the Our Headers merged into it; in
//              each marketplace's column the sheet columns mapped to it
//              (File › Sheet › Header, one a line).
//   Unmapped — every column its own list: the Our Headers with nothing
//              mapped, each category's unmapped headers, each marketplace's
//              unmapped sheet columns.
// First sheet "All Categories", then "All Headers" (every header with its
// type, format, formula, description… — headersWorkbook.js), then one sheet
// per category (the table with only that category ticked). Every
// marketplace is in every mapping sheet. The same
// rules as the table — a header shown under Mapped never shows under
// Unmapped. What's in the editor, saved or not.

const byCreated = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));

// The table for `groups` (the categories to show) → { heads, oursCount,
// mapped: [{ header, ours: [[name…] per category], marketplaces: [[label…]
// per marketplace] }], unmapped: { header: [name…], ours: [[name…]…],
// marketplaces: [[label…]…] } }. `headerGroups` = { groups, members } or
// null (every header in General); `sort` = the Header section's list sort.
export function mappingTableModel({ headers = [], marketplaces = [], headerGroups = null, groups = [GENERAL_GROUP], sort = DEFAULT_LIST_SORT }) {
  const knownIds = new Set(headers.map((h) => h.id));
  const byId = new Map(headers.map((h) => [h.id, h]));
  const groupOf = (h) => (headerGroups ? groupIdOf(headerGroups, h.id) : GENERAL_GROUP.id);
  const shownGroups = new Set(groups.map((g) => g.id));
  const inView = (h) => shownGroups.has(groupOf(h));
  const oursCols = groups.map((g) => ({ name: g.name, has: (h) => groupOf(h) === g.id }));
  const mpCols = [...marketplaces].sort(byCreated).map((t) => {
    const all = marketplaceColumns(t.config);
    return {
      name: t.marketplaceName || 'Marketplace',
      total: all.length,
      mapped: mappedColumnsByHeader(t.config, knownIds),
      unmapped: all.filter((o) => !isColumnMapped(t.config, o, knownIds)),
    };
  });

  const fromOurs = (h) => (h.fromHeaders || []).map((id) => byId.get(id)).filter(Boolean);
  // Mapped = something in one of the columns: an Our Header of a shown
  // category merged into it, or a marketplace column mapped to it.
  const isMerged = (h) => fromOurs(h).some((src) => oursCols.some((oc) => oc.has(src)))
    || mpCols.some((c) => (c.mapped.get(h.id) || []).length);
  // …or merged into a Mapped row (a box there) — never listed as Unmapped.
  const inBox = new Set(headers.filter(inView)
    .flatMap((r) => fromOurs(r).filter((src) => src.id !== r.id && oursCols.some((oc) => oc.has(src))).map((src) => src.id)));
  const inMapped = (h) => isMerged(h) || inBox.has(h.id);
  const ordered = sortItems(headers, sort);

  const mapped = ordered.filter((h) => inView(h) && isMerged(h)).map((h) => ({
    header: h.name,
    ours: oursCols.map((oc) => [...(oc.has(h) ? [h] : []), ...fromOurs(h).filter(oc.has)].map((x) => x.name)),
    marketplaces: mpCols.map((c) => (c.mapped.get(h.id) || []).map((s) => s.label)),
  }));
  const unmapped = {
    header: ordered.filter((h) => inView(h) && !inMapped(h)).map((h) => h.name),
    ours: oursCols.map((oc) => ordered.filter((h) => oc.has(h) && !inMapped(h)).map((h) => h.name)),
    marketplaces: mpCols.map((c) => c.unmapped.map((o) => o.label)),
  };
  const heads = [
    `Our Headers Mapped By (${headers.filter(inView).length})`,
    ...oursCols.map((oc) => `Our Headers (${oc.name}) · ${headers.filter(oc.has).length}`),
    ...mpCols.map((c) => `${c.name} · ${c.total ? `${c.unmapped.length} unmapped` : 'no headers'}`),
  ];
  return { heads, oursCount: oursCols.length, mapped, unmapped };
}

const FILL = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const OURS_HEAD = 'FF1565C0'; // the Our Headers columns
const MARKET_HEAD = 'FF00796B'; // the marketplace columns
const BAND = 'FFE2E8F0';
const lines = (list) => list.join('\n');

function addMappingSheet(wb, name, model) {
  const ws = wb.addWorksheet(name);
  const n = model.heads.length;
  ws.columns = model.heads.map((header, i) => ({ header, width: i === 0 ? 32 : i <= model.oursCount ? 28 : 46 }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  head.height = 32;
  for (let c = 1; c <= n; c += 1) head.getCell(c).fill = FILL(c <= 1 + model.oursCount ? OURS_HEAD : MARKET_HEAD);

  // A part's title — one band across every column.
  const band = (label) => {
    const row = ws.addRow([label]);
    ws.mergeCells(row.number, 1, row.number, n);
    row.font = { bold: true, color: { argb: 'FF334155' } };
    row.getCell(1).fill = FILL(BAND);
  };
  const note = (text) => { ws.addRow([text]).font = { italic: true, color: { argb: 'FF64748B' } }; };

  band(`MAPPED · ${model.mapped.length}`);
  for (const r of model.mapped) {
    const row = ws.addRow([r.header, ...r.ours.map(lines), ...r.marketplaces.map(lines)]);
    row.alignment = { vertical: 'top', wrapText: true };
    row.getCell(1).font = { bold: true };
  }
  if (!model.mapped.length) note('Nothing mapped yet.');

  band('UNMAPPED');
  const lists = [model.unmapped.header, ...model.unmapped.ours, ...model.unmapped.marketplaces];
  const longest = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < longest; i += 1) {
    ws.addRow(lists.map((l) => l[i] ?? '')).alignment = { vertical: 'top', wrapText: true };
  }
  if (!longest) note('Everything is mapped.');

  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 1 }];
  return ws;
}

// The workbook: "All Categories", then "All Headers" (every header
// documented — headersWorkbook.js), then a sheet per category that has
// headers. `config` = the Global Settings draft; `headerGroups` =
// useHeaderGroups().headerGroups (its groups in the order the page shows
// them) or null; `isHidden(headerId)` = the Show / Hide switch.
export async function buildCategoriesWorkbook({ config, marketplaces = [], headerGroups = null, isHidden = () => false, sort = DEFAULT_LIST_SORT }) {
  // Loaded on the click — exceljs is far too large for the page's first load.
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Barmeto Profit & Loss';
  const headers = config?.headers || [];
  const groups = headerGroups?.groups?.length ? headerGroups.groups : [GENERAL_GROUP];
  const base = { headers, marketplaces, headerGroups, sort };
  const taken = new Set();
  addMappingSheet(wb, sheetName('All Categories', taken), mappingTableModel({ ...base, groups }));
  addAllHeadersSheet(wb, { config, marketplaces, headerGroups, isHidden }, taken);
  for (const g of groups) {
    const has = headers.some((h) => (headerGroups ? groupIdOf(headerGroups, h.id) : GENERAL_GROUP.id) === g.id);
    if (has) addMappingSheet(wb, sheetName(g.name, taken), mappingTableModel({ ...base, groups: [g] }));
  }
  return wb;
}

export async function downloadCategoriesWorkbook(opts) {
  await saveWorkbook(await buildCategoriesWorkbook(opts), 'header-mapping');
}
