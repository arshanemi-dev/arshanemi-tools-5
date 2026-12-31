import { detectPlatform, mapRowsForPlatform, pickBestTab } from '@/data/platforms/index';
import { guessMapping } from '@/data/platforms/manual';
import { cleanSku, normHeader, toISODate } from '@/data/platforms/canonical';
import { matchSlotHeaders } from '@/lib/sheet/matchSlotHeaders';
import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { sourceKey } from './rowSources';
import { nonOrderIds } from './nonOrderRows';
import { myntraNodLines } from './myntraColumns';

// One uploaded workbook → canonical rows, read the way the marketplace's
// Template Settings say (pure — DashboardWorkspace.onUpload calls it; the
// node tests call it directly).
//
//   - Sheets: a file slot saved with "Save All Sheets" reads EVERY included
//     sheet it named (each a separate part, so rows from different sheets of
//     one file merge by Order Id exactly like rows from different files do —
//     see mergeUploadsAcrossSlots' `mergeKey`). A slot from before sheets
//     existed — or an upload whose sheet names match none of the saved ones —
//     keeps the old rule: the one sheet that best fingerprints the platform.
//   - Template keys: the marketplace's own mappings for the template's Order
//     Id / SKU / Order Date headers drive the row's identity, SKU grouping and
//     date filter — over the platform mapper's built-in guess — but only for
//     a column the sheet being read actually has.
//
// `wb` = readAnyFile/parseAllTabs result (already parsed with the slot's
// per-sheet settings). `config` = the merged dashboard config (global headers
// with this marketplace's `mappedFrom`). → { ok: false, missing } when the
// file lacks columns the template expects, else { ok: true, parts: [{
// sheetName, platform, rows }] }.

const SKU_NAMES = new Set(['sku', 'skuname', 'sellersku', 'skucode', 'skuid']);

// The template headers that act as the upload's keys (each may be null).
export function templateKeyHeaders(config) {
  const headers = config?.headers || [];
  return {
    orderId: headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null,
    sku: headers.find((h) => h.primitive === 'sku') || headers.find((h) => SKU_NAMES.has(normHeader(h.name))) || null,
    orderDate: headers.find((h) => h.primitive === 'orderDate') || headers.find((h) => normHeader(h.name) === 'orderdate') || null,
  };
}

// This marketplace's mapped column(s) for a header that the given sheet
// (`src` — its file slot + sheet) has. A mapping that names a sheet counts
// only for that sheet; an older "any sheet" one for any sheet with the column.
function mappedColumnsIn(header, headerRow, src) {
  const sources = header?.mappedFrom?.sources;
  if (sources) return sources.filter((s) => (!s.src || s.src === src) && headerRow.includes(s.column)).map((s) => s.column);
  const cols = header?.mappedFrom?.sheetHeaders || (header?.mappedFrom?.sheetHeader ? [header.mappedFrom.sheetHeader] : []);
  return cols.filter((c) => headerRow.includes(c));
}

// Flipkart's Order Report writes an order item as "OI:338100125779306100"
// where its Settled Transactions Report says 338100125779306100: the "OI:"
// comes off the Order Id column, or the two files' rows of one item never
// matched (mergeRows.js) — and so neither did its Status, nor its costs.
const ORDER_ITEM_PREFIX = /^OI:\s*(?=\d)/i;
export const cleanOrderId = (v) => (typeof v === 'string' ? v.trim().replace(ORDER_ITEM_PREFIX, '') : v);

// A key header's columns in this sheet — the Order Id, SKU or Order Date the
// upload keys its rows on: its own mapping's, else its marketplace header's
// ("Myntra_Order-Id" mapped to seller_order_id while "Order-Id" itself isn't
// mapped for this file). Without it a sheet whose id column is mapped only to
// the marketplace header — and whose name the platform's guesses don't know —
// lost every row ("File loaded but no rows matched").
function keyColumnsIn(header, headerRow, src, byId) {
  const own = mappedColumnsIn(header, headerRow, src);
  if (own.length || !header) return own;
  for (const id of header.fromHeaders || []) {
    const cols = mappedColumnsIn(byId.get(id), headerRow, src);
    if (cols.length) return cols;
  }
  return [];
}

// Does the template read an amount from this sheet — a Number header (not
// the Order Id / Transaction Id keys) mapped to one of its columns? A sheet
// it reads nothing from (Flipkart's GST_Details, mapped for its NEFT ID
// only) brings no non-order lines.
const KEY_IDS = new Set([RESERVED_HEADER_IDS.orderId, RESERVED_HEADER_IDS.transactionId]);
function readsMoneyFrom(config, headerRow, src, byId) {
  return (config?.headers || []).some((h) => h?.type === 'number' && !KEY_IDS.has(h.id) && keyColumnsIn(h, headerRow, src, byId).length > 0);
}

// The column a non-order line's own Order Id rides in through the row
// mapper — taken off the row's columns again straight after.
const NON_ORDER_COLUMN = '\u0000nonOrderLine';

function firstValue(row, cols) {
  for (const c of cols) {
    const v = row.meta?.[c];
    if (v != null && String(v).trim() !== '') return v;
  }
  return undefined;
}

function tabsToRead(slotDef, wb, platform) {
  const saved = (Array.isArray(slotDef?.sheets) ? slotDef.sheets : []).filter((s) => s && s.include !== false).map((s) => s.name);
  const present = saved.filter((n) => wb.sheetNames.includes(n));
  return present.length ? present : [pickBestTab(platform, wb.byTab, wb.sheetNames)];
}

export function ingestWorkbook(wb, { slotDef = null, config = {}, tag = null, fileName = '' } = {}) {
  const firstTab = wb.byTab[wb.sheetNames[0]] || { headerRow: [] };
  const filePlatform = detectPlatform(firstTab.headerRow, fileName || wb.fileName);
  const tabs = tabsToRead(slotDef, wb, filePlatform);

  const { ok, missing } = matchSlotHeaders(slotDef, wb.byTab[tabs[0]]?.headerRow || [], { wb });
  if (!ok) return { ok: false, missing };

  const keys = templateKeyHeaders(config);
  const byId = new Map((config?.headers || []).map((h) => [h.id, h]));
  const parts = tabs.map((sheetName) => {
    const tab = wb.byTab[sheetName] || { headerRow: [], rows: [] };
    const headerRow = tab.headerRow || [];
    // A sheet that fingerprints a platform on its own wins; otherwise the
    // file's (e.g. the file name says "meesho").
    const own = detectPlatform(headerRow, '');
    const platform = own !== 'manual' ? own : filePlatform;

    // Every row remembers its file + sheet (rowSources.js), so a header
    // mapped to one sheet's column is read from that sheet only.
    const src = slotDef?.id ? sourceKey(slotDef.id, sheetName) : null;
    const mapping = guessMapping(headerRow);
    const orderCols = keyColumnsIn(keys.orderId, headerRow, src, byId);
    const skuCols = keyColumnsIn(keys.sku, headerRow, src, byId);
    const dateCols = keyColumnsIn(keys.orderDate, headerRow, src, byId);
    if (orderCols.length) mapping.orderId = orderCols[0];
    if (skuCols.length) mapping.sku = skuCols[0];
    if (dateCols.length) mapping.orderDate = dateCols[0];

    // A sheet with no Order Id column whose money the template reads —
    // Flipkart's Ads / Storage_Recall / Non_Order_SPF… — keeps its lines as
    // non-order lines (nonOrderRows.js), each under an Order Id of its own.
    let lines = tab.rows || [];
    const nonOrder = !mapping.orderId && readsMoneyFrom(config, headerRow, src, byId);
    if (nonOrder) {
      const ids = nonOrderIds(sheetName, lines);
      lines = lines.map((raw, i) => (ids[i] ? { ...raw, [NON_ORDER_COLUMN]: ids[i] } : raw));
      mapping.orderId = NON_ORDER_COLUMN;
    }

    // Myntra's Payment file has such lines (NOD) among its orders' own: each
    // kept the same way (myntraRules.js Rule 13), by the day it was paid.
    const nod = nonOrder ? [] : myntraNodLines(headerRow, lines, mapping.orderId);
    if (nod.length) lines = lines.filter((raw) => !nod.includes(raw));
    const rows = mapRowsForPlatform(platform, lines, { tag, mapping, keepNonOrder: nonOrder });
    if (nod.length) {
      const ids = nonOrderIds(sheetName, nod.map((raw) => Object.fromEntries(Object.entries(raw).filter(([, v]) => v != null && String(v).trim() !== ''))));
      const own = mapRowsForPlatform(platform, nod.map((raw, i) => ({ ...raw, [NON_ORDER_COLUMN]: ids[i] })), { tag, mapping: { ...mapping, orderId: NON_ORDER_COLUMN }, keepNonOrder: true });
      for (const r of own) {
        r.orderDate = null;
        r.settlementDate = toISODate(r.meta?.Payment_Date);
        if (r.meta) delete r.meta[NON_ORDER_COLUMN];
        rows.push(r);
      }
    }
    if (nonOrder) for (const r of rows) if (r.meta) delete r.meta[NON_ORDER_COLUMN];
    if (src) for (const r of rows) r.src = src;
    // The sheet's SKU column itself — what a header mapped to it shows — gets
    // the same clean SKU as the row ("""SKU:X""" → X — canonical.js cleanSku).
    const orderCells = [...new Set([...orderCols, mapping.orderId].filter((c) => c && headerRow.includes(c)))];
    for (const r of rows) {
      if (r.meta) for (const c of orderCells) if (typeof r.meta[c] === 'string') r.meta[c] = cleanOrderId(r.meta[c]);
      if (typeof r.orderId === 'string') r.orderId = cleanOrderId(r.orderId);
      if (typeof r.orderItemId === 'string') r.orderItemId = cleanOrderId(r.orderItemId);
    }
    const skuCells = [...new Set([...skuCols, mapping.sku].filter((c) => c && headerRow.includes(c)))];
    if (skuCells.length) {
      for (const r of rows) {
        if (!r.meta) continue;
        for (const c of skuCells) if (typeof r.meta[c] === 'string') r.meta[c] = cleanSku(r.meta[c]);
      }
    }
    if (skuCols.length || dateCols.length) {
      for (const r of rows) {
        const sku = skuCols.length ? firstValue(r, skuCols) : undefined;
        if (sku !== undefined) r.sku = cleanSku(sku) || r.sku; // """SKU:X""" → X (canonical.js)
        const date = dateCols.length ? toISODate(firstValue(r, dateCols)) : null;
        if (date) r.orderDate = date;
      }
    }
    return { sheetName, platform, rows };
  });
  return { ok: true, parts };
}
