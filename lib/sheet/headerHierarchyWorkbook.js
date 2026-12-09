'use client';

import { GENERAL_GROUP, GENERAL_GROUP_ID, groupIdOf } from '@/lib/profitLoss/headerGroups';
import { headerUsages } from '@/lib/profitLoss/headerUsage';
import { columnIndex } from '@/lib/profitLoss/headerColumns';
import { canCombine, combineOf } from '@/lib/profitLoss/combineMode';
import { headerHierarchy } from '@/lib/profitLoss/headerHierarchy';
import { linkOf } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { TOTAL_MODES } from '@/lib/profitLoss/tableTotals';
import { DEMO_SUMMARY, FORMULA_GUIDE, MAPPING_GUIDE, explainFormula, formulaWarnings, mappingInfo } from '@/lib/profitLoss/formulaGuide';
import { FORMAT_LABELS, TYPE_LABELS, saveWorkbook, sheetName } from './headersWorkbook';

// Template Settings › Header › New › Download Excel — every header, how each
// one gets its value and why, in one workbook:
//
//   Read Me             what each sheet holds, the counts, how to read it.
//   All Headers         the New table, Our Header by Our Header
//                       (lib/profitLoss/headerHierarchy.js — the same headers
//                       in the same order): each Our Header's row (bold),
//                       then its marketplace headers under it as a group
//                       Excel folds with +/−.
//   <Marketplace>       one sheet per marketplace — only its own headers.
//   Formulas Explained  every formula header: the formula, how it works step
//                       by step, why (its Hover Description), what to check.
//   Our Header Mapping  every header that takes its value from other headers
//                       (Meesho_X, Flipkart_X… → X), in the order a row
//                       tries them, and what it shows.
//   Column Mapping      every column of every marketplace file and sheet, and
//                       the header it feeds (or "not mapped").
//   Title Cards         each card's main and sub value, worked out how.
//   Tab Total Rows      each tab's own Total-row rules (Sum, Average, Formula…).
//   Formula Guide       how to write a formula — every part, with examples
//                       (the "Headers Formula Info" box, as a sheet).
//   Mapping Guide       how mapping works (the same box's second tab).
//
// Every Our Header, whatever the search; the marketplaces ticked in the
// Market Places row; what's in the editor, saved or not. Read-only
// paperwork — nothing is uploaded back from it. The explanations and checks
// are the "Headers Formula Info" box's own (lib/profitLoss/formulaGuide.js).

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
const FORMULA_COLUMNS = [
  { header: 'Our Header', key: 'ourHeader', width: 24 },
  { header: 'Market Place', key: 'market', width: 13 },
  { header: 'Header', key: 'name', width: 28 },
  { header: 'Formula', key: 'formula', width: 55 },
  { header: 'How it works (step by step)', key: 'how', width: 62 },
  { header: 'Why — what it means (Hover Description)', key: 'description', width: 44 },
  { header: 'Formula Note', key: 'note', width: 22 },
  { header: 'Format', key: 'format', width: 9 },
  { header: 'Things to check', key: 'check', width: 44 },
  { header: 'Used in', key: 'usedIn', width: 36 },
];
const MAPPED_COLUMNS = [
  { header: 'Header', key: 'header', width: 28 },
  { header: 'Order', key: 'order', width: 7 },
  { header: 'Takes its value from', key: 'sub', width: 30 },
  { header: 'Market Place', key: 'market', width: 13 },
  { header: 'Type', key: 'type', width: 11 },
  { header: 'Where that value comes from', key: 'source', width: 58 },
  { header: 'What it shows (how the mapping works)', key: 'shows', width: 52 },
  { header: 'Sum / Avg', key: 'combine', width: 9 },
  { header: 'Things to check', key: 'check', width: 50 },
];
const COLUMN_COLUMNS = [
  { header: 'Market Place', key: 'market', width: 13 },
  { header: 'File', key: 'file', width: 18 },
  { header: 'Sheet', key: 'sheet', width: 22 },
  { header: 'Column', key: 'column', width: 32 },
  { header: 'Column Id', key: 'hid', width: 10 },
  { header: 'Mapped?', key: 'mapped', width: 9 },
  { header: 'Feeds Header', key: 'header', width: 30 },
  { header: 'Its Our Header', key: 'ourHeader', width: 26 },
  { header: 'Header Type', key: 'type', width: 11 },
];
const CARD_COLUMNS = [
  { header: 'Title Card', key: 'name', width: 26 },
  { header: 'Value', key: 'part', width: 8 },
  { header: 'Formula', key: 'formula', width: 50 },
  { header: 'Format', key: 'format', width: 9 },
  { header: 'How it works', key: 'how', width: 62 },
  { header: 'Why — what it means', key: 'description', width: 44 },
  { header: 'Shown on tabs', key: 'tabs', width: 30 },
  { header: 'Things to check', key: 'check', width: 40 },
];
const TOTAL_COLUMNS = [
  { header: 'Tab', key: 'tab', width: 24 },
  { header: 'Column (header)', key: 'name', width: 30 },
  { header: 'Total row is', key: 'mode', width: 12 },
  { header: 'Total formula', key: 'formula', width: 50 },
  { header: 'How it works', key: 'how', width: 62 },
  { header: 'Things to check', key: 'check', width: 40 },
];
const GUIDE_COLUMNS = [
  { header: '#', key: 'n', width: 5 },
  { header: 'Part', key: 'part', width: 10 },
  { header: 'Formula', key: 'formula', width: 48 },
  { header: 'Answer shown', key: 'show', width: 14 },
  { header: 'What it means / the rule', key: 'say', width: 80 },
  { header: 'Wrong way (don’t write this)', key: 'wrong', width: 40 },
];
const MAPPING_GUIDE_COLUMNS = [
  { header: '#', key: 'n', width: 5 },
  { header: 'Part', key: 'part', width: 10 },
  { header: 'Mapping', key: 'what', width: 60 },
  { header: 'What happens / the rule', key: 'result', width: 90 },
];

const SHEETS = {
  readMe: 'Read Me',
  all: 'All Headers',
  formulas: 'Formulas Explained',
  mapped: 'Our Header Mapping',
  columns: 'Column Mapping',
  cards: 'Title Cards',
  totals: 'Tab Total Rows',
  formulaGuide: 'Formula Guide',
  mappingGuide: 'Mapping Guide',
};

const byCreated = (a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || ''));
const typeOf = (h) => TYPE_LABELS[h.type] || h.type || '';
const formatOf = (h) => (h.type === 'date' ? 'Date' : FORMAT_LABELS[h.format] || h.format || '');
const isFormula = (h) => h?.type === 'formula' && String(h.formula || '').trim() !== '';
const numbered = (lines) => (lines.length > 1 ? lines.map((l, i) => `${i + 1}. ${l}`) : lines).join('\n');
const MODE_LABEL = new Map(TOTAL_MODES.map((m) => [m.id, m.label]));

// The rows of every sheet → { all, marketplaces: [{ name, rows }], formulas,
// mapped, columns, cards, totals, counts }. `marketplaces` = the ones to
// list, from the Header section ([{ id, marketplaceName, createdAt }] —
// oldest first, as on screen); null = every one of the draft's own
// (config.marketplaces). `headerGroups` = { groups, members } or null;
// `isHidden(headerId)` = the Show / Hide switch.
export function headerHierarchyRows({ config, marketplaces = null, headerGroups = null, isHidden = () => false, sort } = {}) {
  const headers = config?.headers || [];
  const draftMps = config?.marketplaces || [];
  const mps = (marketplaces ? [...marketplaces].sort(byCreated).map((m) => ({ id: m.id, name: m.marketplaceName || m.name || 'Marketplace' }))
    : draftMps.map((m) => ({ id: m.id, name: m.name || 'Marketplace' })));
  const shownIds = new Set(mps.map((m) => m.id));
  const mpName = new Map(draftMps.map((m) => [m.id, m.name || 'Marketplace']));
  const marketOf = (h) => (linkOf(h) ? mpName.get(linkOf(h).marketplaceId) || 'Marketplace' : 'Not linked');
  const idx = columnIndex({ headers, marketplaces: draftMps });
  const reads = (id, scope = null, withMarketplace = true) => idx.picksOf(id, scope).map((k) => {
    const c = idx.byKey.get(k);
    if (!c) return '';
    const path = withMarketplace ? c.path : c.path.split(' › ').slice(1).join(' › ');
    return c.hid ? `${path} (${c.hid})` : path;
  }).filter(Boolean);
  const groups = headerGroups?.groups?.length ? headerGroups.groups : [GENERAL_GROUP];
  const groupOf = (id) => (headerGroups && groupIdOf(headerGroups, id)) || GENERAL_GROUP_ID;
  const category = (id) => groups.find((g) => g.id === groupOf(id))?.name || GENERAL_GROUP.name;
  const combineLabel = (h) => (canCombine(h) ? (combineOf(h) === 'avg' ? 'Avg' : 'Sum') : '');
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
  const placed = []; // every header listed, in the All Headers order → { header, ourHeader, market, description }
  const baseOf = new Map(); // header id → its Our Header's name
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
      combine: combineLabel(base),
      category: category(base.id),
      ...common(base),
    });
    placed.push({ header: base, ourHeader: base.name, market: 'All · common', description: base.description || '' });
    baseOf.set(base.id, base.name);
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
      placed.push({ header, ourHeader: base.name, market: marketplace.name, description: description(header) });
      if (!baseOf.has(header.id)) baseOf.set(header.id, base.name);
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
      placed.push({ header: h, ourHeader: base.name, market: 'Not linked', description: description(h) });
      if (!baseOf.has(h.id)) baseOf.set(h.id, base.name);
    }
  }

  // Formulas Explained — every formula header listed above, in that order.
  const formulas = placed.filter((p) => isFormula(p.header)).map(({ header: h, ourHeader, market, description }) => ({
    ourHeader,
    market,
    name: h.name,
    formula: h.formula,
    how: numbered(explainFormula(h, headers)),
    description,
    note: h.formulaNote || '',
    format: formatOf(h),
    check: formulaWarnings(h, headers, groupOf).join('\n'),
    usedIn: headerUsages(config, h).join('\n'),
  }));

  // Our Header Mapping — each header with sub headers, then those sub headers
  // in the order a row tries them (only the ticked marketplaces').
  const mapped = [];
  const seen = new Set();
  for (const { header: h, market } of placed) {
    if (h.type === 'formula' || !h.fromHeaders?.length || seen.has(h.id)) continue;
    seen.add(h.id);
    const info = mappingInfo(h, headers);
    mapped.push({
      level: 0,
      header: h.name,
      market,
      type: typeOf(h),
      source: reads(h.id).length ? `Also reads its own columns: ${reads(h.id).join(', ')}` : '',
      shows: [info.shows, ...info.notes.map((n) => `Note: ${n}`)].join('\n'),
      combine: combineLabel(h),
      check: info.warnings.join('\n'),
    });
    info.subs.forEach(({ header: s }, i) => {
      const mid = linkOf(s)?.marketplaceId;
      if (s && mid && !shownIds.has(mid)) return;
      mapped.push({
        level: 1,
        header: h.name,
        order: i + 1,
        sub: s ? s.name : '(deleted header)',
        market: s ? marketOf(s) : '',
        type: s ? typeOf(s) : '',
        source: !s ? ''
          : isFormula(s) ? `Formula: ${s.formula}`
            : reads(s.id).length ? reads(s.id).join('\n')
              : s.fromHeaders?.length ? 'Its own mapped headers'
                : s.primitive ? `Worked out by the engine (${s.primitive})` : 'Nothing mapped yet',
      });
    });
  }

  // Column Mapping — every column of the ticked marketplaces' files, in sheet
  // order, and the header(s) it feeds.
  const feeds = new Map(); // column pick → [header]
  for (const h of headers) for (const k of idx.picksOf(h.id)) feeds.set(k, [...(feeds.get(k) || []), h]);
  const columns = idx.choices(mps.map((m) => m.id)).map((c) => {
    const to = feeds.get(c.key) || [];
    return {
      market: c.marketplace || 'Marketplace',
      file: c.column.slotLabel,
      sheet: c.column.sheet ?? '—',
      column: c.name,
      hid: c.hid || '',
      mapped: to.length ? 'Yes' : 'No',
      header: to.length ? to.map((h) => h.name).join('\n') : '— not mapped',
      ourHeader: [...new Set(to.map((h) => baseOf.get(h.id) || ''))].filter(Boolean).join('\n'),
      type: [...new Set(to.map(typeOf))].join('\n'),
    };
  });

  // Title Cards — [X] in a card is X over everything the tab shows.
  const tabsOf = (key, id) => [...(config?.tabs || []), ...(config?.overviewTabs || [])].filter((t) => (t[key] || []).includes(id)).map((t) => t.name);
  const valueRow = (card, part, v) => {
    if (!v) return null;
    const text = v.type === 'formula' ? String(v.formula || '').trim() : String(v.formula ?? '');
    if (!text) return null;
    const how = v.type === 'formula'
      ? numbered(['Each [Header] here is that header over everything the tab shows (its Total).', ...explainFormula({ formula: text }, headers)])
      : `A fixed ${v.type === 'number' ? 'number' : 'text'}.`;
    return {
      name: card.name,
      part,
      formula: text,
      format: formatOf({ type: v.type === 'formula' ? 'formula' : v.type, format: v.format }),
      how,
      check: v.type === 'formula' ? formulaWarnings({ id: card.id, name: card.name, formula: text, format: v.format }, headers).join('\n') : '',
    };
  };
  const cards = (config?.titleCards || []).flatMap((card) => {
    const rows = [valueRow(card, 'Main', card.mainValue), valueRow(card, 'Sub', card.subValue)].filter(Boolean);
    if (!rows.length) rows.push({ name: card.name, part: 'Main', formula: '', how: 'No value yet.' });
    rows[0] = { ...rows[0], level: 0, description: card.description || '', tabs: tabsOf('titleCardIds', card.id).join('\n') };
    return rows.map((r, i) => (i ? { ...r, level: 1 } : r));
  });

  // Tab Total Rows — each tab's own rules; a column with none is Auto.
  const byId = new Map(headers.map((h) => [h.id, h]));
  const totals = [...(config?.tabs || []), ...(config?.overviewTabs || [])].flatMap((tab) => {
    const order = [...(tab.headerIds || []), ...Object.keys(tab.totals || {})];
    return [...new Set(order)].filter((id) => tab.totals?.[id]?.mode && tab.totals[id].mode !== 'auto').map((id) => {
      const rule = tab.totals[id];
      const h = byId.get(id);
      const formula = rule.mode === 'formula' ? String(rule.formula || '').trim() : '';
      return {
        tab: tab.name,
        name: h ? h.name : '(deleted header)',
        mode: MODE_LABEL.get(rule.mode) || rule.mode,
        formula,
        how: formula
          ? numbered(['In a Total formula, [X] is X’s total; SUM([X]) and COUNT([X], …) go down the table’s rows.', ...explainFormula({ formula }, headers)])
          : rule.mode === 'none' ? 'No total — the Total row is left blank for this column.'
            : `The ${(MODE_LABEL.get(rule.mode) || rule.mode).toLowerCase()} of the column’s rows.`,
        check: formula ? formulaWarnings({ id, name: h?.name || '', formula, format: h?.format }, headers).join('\n') : '',
      };
    });
  });

  const counts = {
    ourHeaders: tree.length,
    marketplaceHeaders: all.filter((r) => r.row === 'Marketplace header').length,
    notLinked: all.filter((r) => r.row === 'Not linked').length,
    formulas: formulas.length,
    mapped: mapped.filter((r) => r.level === 0).length,
    columns: columns.length,
    columnsMapped: columns.filter((c) => c.mapped === 'Yes').length,
    cards: (config?.titleCards || []).length,
    totals: totals.length,
    toCheck: [...formulas, ...mapped, ...cards, ...totals].filter((r) => r.check).length,
  };
  return { all, marketplaces: mps.map((m) => ({ name: m.name, rows: perMp.get(m.id) })), formulas, mapped, columns, cards, totals, counts };
}

// The two guides of the "Headers Formula Info" box as rows: a bold row per
// part, then its rules, then its examples.
export function guideRows() {
  const formulaGuide = [
    { level: 0, n: '', part: 'Sample', say: 'Every answer below was worked out with these sample values — the answer is what the dashboard shows.' },
    ...DEMO_SUMMARY.map((line) => ({ part: 'Sample', say: line })),
  ];
  FORMULA_GUIDE.forEach((s, i) => {
    formulaGuide.push({ level: 0, n: i + 1, part: 'Part', formula: s.title, say: s.text });
    for (const p of s.points || []) formulaGuide.push({ part: 'Rule', say: p });
    for (const ex of s.examples || []) formulaGuide.push({ part: 'Example', formula: ex.formula, show: ex.show, say: ex.say, wrong: ex.wrong || '' });
  });
  const mappingGuide = [];
  MAPPING_GUIDE.forEach((s, i) => {
    mappingGuide.push({ level: 0, n: i + 1, part: 'Part', what: s.title, result: s.text });
    for (const p of s.points || []) mappingGuide.push({ part: 'Rule', result: p });
    for (const ex of s.examples || []) mappingGuide.push({ part: 'Example', what: ex.what, result: ex.result });
  });
  return { formulaGuide, mappingGuide };
}

const FILL = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const HEAD = 'FF1565C0';
const OUR_ROW = 'FFDBEAFE'; // an Our Header's row
const CHECK = 'FFFEF3C7'; // a "Things to check" cell with something in it
const BAND = 'FFF8FAFC'; // every other Our Header's rows
const MUTED = { color: { argb: 'FF94A3B8' } };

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

function finish(ws, columns, count, xSplit = 1) {
  ws.views = [{ state: 'frozen', xSplit, ySplit: 1 }];
  if (count) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: count + 1, column: columns.length } };
}

const OUTLINE = { properties: { outlineLevelRow: 1, outlineProperties: { summaryBelow: false, summaryRight: false } } };

// A sheet whose level-0 rows are bold and blue and level-1 rows fold under
// them (Excel's +/−); "Things to check" cells with something in them amber.
function groupedSheet(wb, name, columns, rows, { muteKey, empty, filter = true } = {}) {
  const ws = styledSheet(wb, name, columns, OUTLINE);
  for (const r of rows) {
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top', wrapText: true };
    if (r.level === 0) {
      row.font = { bold: true };
      row.fill = FILL(OUR_ROW);
    } else {
      row.outlineLevel = 1;
      if (muteKey) row.getCell(muteKey).font = MUTED;
    }
    if (r.check && columns.some((c) => c.key === 'check')) row.getCell('check').fill = FILL(CHECK);
  }
  if (!rows.length && empty) ws.addRow({ [columns[0].key]: empty }).font = { italic: true, color: { argb: 'FF64748B' } };
  finish(ws, columns, filter ? rows.length : 0);
  return ws;
}

// A plain table: each row wraps; rows of the same `bandKey` value share a
// shade, every other group shaded; "Things to check" cells amber.
function bandedSheet(wb, name, columns, rows, { bandKey, boldKey, empty } = {}) {
  const ws = styledSheet(wb, name, columns);
  let last = null;
  let shade = false;
  for (const r of rows) {
    if (bandKey && r[bandKey] !== last) {
      shade = last !== null && !shade;
      last = r[bandKey];
    }
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top', wrapText: true };
    if (shade) row.fill = FILL(BAND);
    if (boldKey) row.getCell(boldKey).font = { bold: true };
    if (r.check && columns.some((c) => c.key === 'check')) row.getCell('check').fill = FILL(CHECK);
    if (r.mapped === 'No') row.font = MUTED;
  }
  if (!rows.length && empty) ws.addRow({ [columns[0].key]: empty }).font = { italic: true, color: { argb: 'FF64748B' } };
  finish(ws, columns, rows.length);
  return ws;
}

function readMeSheet(wb, name, names, data) {
  const ws = wb.addWorksheet(name);
  ws.columns = [{ key: 'a', width: 26 }, { key: 'b', width: 110 }];
  const c = data.counts;
  const title = ws.addRow({ a: 'Headers, Formulas & Mapping' });
  title.font = { bold: true, size: 15 };
  ws.addRow({ a: `Made on ${new Date().toLocaleDateString('en-GB')} from Template Settings › Header — what is in the editor now, saved or not.` }).font = { italic: true, color: { argb: 'FF64748B' } };
  ws.addRow({});

  const table = (head, rows) => {
    const h = ws.addRow({ a: head[0], b: head[1] });
    h.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    h.fill = FILL(HEAD);
    for (const [a, b] of rows) {
      const row = ws.addRow({ a, b });
      row.alignment = { vertical: 'top', wrapText: true };
      row.getCell('a').font = { bold: true };
    }
    ws.addRow({});
  };

  table(['How a header gets its value', ''], [
    ['1. Column Mapping', 'A column of a marketplace file (Meesho › Payment File › Sub Order No) feeds a marketplace header (Meesho_Order-Id). Sheet: Column Mapping.'],
    ['2. Formula', 'A formula header works its value out from other headers — COUNT, SUM, IF, + − × ÷… Sheet: Formulas Explained (how each one works, step by step, and why).'],
    ['3. Our Header Mapping', 'An Our Header (Cancelled) takes the value of its marketplace headers (Meesho_Cancelled, Flipkart_Cancelled…). A row of one marketplace shows that marketplace’s own; a row with several marketplaces adds them up (Sum) or averages them (Avg). Sheet: Our Header Mapping.'],
    ['4. Title Cards and Total rows', 'Title Cards and each tab’s Total row work from the headers. Sheets: Title Cards, Tab Total Rows.'],
  ]);

  table(['Sheet', 'What is in it'], [
    [names.all, `Every Our Header (bold, blue) with its marketplace headers under it — click + / − on the left to open or fold them. Id, the columns it reads, formula, Hover Description, type, format, Sum / Avg, shown / hidden, category, your notes, where it is used.`],
    ...data.marketplaces.map((m) => [names.mp.get(m.name) || m.name, `Only ${m.name}’s own headers (${m.rows.length}), each beside its Our Header.`]),
    [names.formulas, 'Every formula header: the formula, how it works step by step, why (what it means), and what to check.'],
    [names.mapped, 'Every header that takes its value from other headers: which ones, in the order a row tries them, where each one’s value comes from, and what the header shows.'],
    [names.columns, 'Every column of every marketplace file and sheet, and the header it feeds — "— not mapped" (grey) when it feeds none.'],
    [names.cards, 'Each Title Card’s main and sub value: the formula, how it works, and the tabs it is on.'],
    [names.totals, 'Each tab’s own Total-row rules (Sum, Average, Formula, None…). A column not listed is Auto: numbers add up, a ratio is worked out again over the totals, a % is averaged.'],
    [names.formulaGuide, 'How to write a formula — every part of the language, with worked examples and the usual mistakes.'],
    [names.mappingGuide, 'How mapping works — sheet columns, Our Headers, headers the dashboard fills itself, shown / hidden and the Total row.'],
  ]);

  table(['Counts', ''], [
    ['Our Headers', String(c.ourHeaders)],
    ['Marketplace headers', `${c.marketplaceHeaders}${c.notLinked ? ` (and ${c.notLinked} not linked to a marketplace)` : ''}`],
    ['Formula headers', String(c.formulas)],
    ['Mapped headers', String(c.mapped)],
    ['Sheet columns', `${c.columns} — ${c.columnsMapped} mapped, ${c.columns - c.columnsMapped} not mapped`],
    ['Title Cards', String(c.cards)],
    ['Tab Total-row rules', String(c.totals)],
    ['Things to check', c.toCheck ? `${c.toCheck} — the amber cells in the "Things to check" columns` : 'None'],
  ]);

  table(['Tips', ''], [
    ['Filter', 'Every sheet has filter arrows on its first row — filter by Market Place, Type, Mapped?…'],
    ['Things to check', 'The same checks as Headers Formula Info › This template — a misspelt header name, a % without ×100, TOTAL written without round brackets…'],
    ['Read-only', 'This file is for reading. Changes are made in Template Settings — nothing is uploaded back from it.'],
  ]);
  ws.getColumn('b').alignment = { wrapText: true, vertical: 'top' };
  return ws;
}

// The exceljs workbook — every sheet above, in that order.
export async function buildHeaderHierarchyWorkbook(opts) {
  // Loaded on the click — exceljs is far too large for the page's first load.
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Barmeto Profit & Loss';
  const data = headerHierarchyRows(opts);
  const { formulaGuide, mappingGuide } = guideRows();

  // Names first: the fixed ones keep theirs, a marketplace with the same name
  // gets "… 2".
  const taken = new Set();
  const names = Object.fromEntries(Object.entries(SHEETS).map(([k, v]) => [k, sheetName(v, taken)]));
  names.mp = new Map(data.marketplaces.map((m) => [m.name, sheetName(m.name, taken)]));

  readMeSheet(wb, names.readMe, names, data);

  // Each Our Header's row sits above its group, so Excel's +/− folds the
  // marketplace rows under it.
  const ws = styledSheet(wb, names.all, ALL_COLUMNS, OUTLINE);
  for (const r of data.all) {
    const row = ws.addRow(r);
    row.alignment = { vertical: 'top', wrapText: true };
    if (r.level === 0) {
      row.font = { bold: true };
      row.fill = FILL(OUR_ROW);
    } else {
      row.outlineLevel = 1;
      row.getCell('ourHeader').font = MUTED;
      row.getCell('name').alignment = { vertical: 'top', wrapText: true, indent: 1 };
    }
  }
  finish(ws, ALL_COLUMNS, data.all.length);

  for (const m of data.marketplaces) {
    const mws = styledSheet(wb, names.mp.get(m.name), MARKETPLACE_COLUMNS);
    for (const r of m.rows) {
      const row = mws.addRow(r);
      row.alignment = { vertical: 'top', wrapText: true };
      row.getCell('ourHeader').font = { bold: true };
    }
    if (!m.rows.length) mws.addRow({ ourHeader: `${m.name} has no headers of its own yet.` }).font = { italic: true, color: { argb: 'FF64748B' } };
    finish(mws, MARKETPLACE_COLUMNS, m.rows.length);
  }

  bandedSheet(wb, names.formulas, FORMULA_COLUMNS, data.formulas, { bandKey: 'ourHeader', boldKey: 'name', empty: 'No formula headers.' });
  groupedSheet(wb, names.mapped, MAPPED_COLUMNS, data.mapped, { muteKey: 'header', empty: 'No header takes its value from other headers.' });
  bandedSheet(wb, names.columns, COLUMN_COLUMNS, data.columns, { bandKey: 'file', empty: 'No marketplace files yet.' });
  groupedSheet(wb, names.cards, CARD_COLUMNS, data.cards, { muteKey: 'name', empty: 'No Title Cards.' });
  bandedSheet(wb, names.totals, TOTAL_COLUMNS, data.totals, { bandKey: 'tab', boldKey: 'name', empty: 'No tab has its own Total-row rules — every column is Auto.' });
  // The guides read top to bottom — no filter arrows.
  groupedSheet(wb, names.formulaGuide, GUIDE_COLUMNS, formulaGuide, { filter: false });
  groupedSheet(wb, names.mappingGuide, MAPPING_GUIDE_COLUMNS, mappingGuide, { filter: false });
  return wb;
}

export async function downloadHeaderHierarchyWorkbook(opts) {
  await saveWorkbook(await buildHeaderHierarchyWorkbook(opts), 'headers-formulas-mapping');
}
