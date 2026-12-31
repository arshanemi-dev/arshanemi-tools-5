// The template renderer's core: a marketplace `config` (data/templateSchema.js)
// + canonical rows + the active filters → everything the dashboard draws for
// one tab. Pure; unit-testable against the sample CSVs. lib/profitLoss/engine.js
// still does the P&L maths — this only layers the config's headers / title
// cards / graphs on top of the base metrics it returns.
//
//   resolveTemplate(config, { canonicalRows, skuCostMap, dateFrom,
//     dateTo, platform, company, overviewHeaderIds, now }) => {
//     headers,           resolved header defs (id, name, format, signed, showInTable)
//     tableRows,         [{ key, cells: { [headerId]: { raw, display } } }]
//     titleCardValues,   { [cardId]: { main:{raw,display}, sub:{raw,display} } }
//     graphSeries,       { [graphId]: { name, chartType, series } } — pie:
//                        series=[{title,value}]; line/bar/area: series=[{title,points}]
//                        (one per Graph Header, auto-split)
//     overviews,         { [overviewTabId]: { name, levels, fixedHeader,
//                        headers, tree, rows, flatRows } } — one pivot per
//                        overview tab on its unique-value hierarchy
//                        (config.overviewTabs[].hierarchyHeaderIds; see
//                        lib/profitLoss/overviewTree.js). tree = nested
//                        nodes; rows = the Level-1 nodes; flatRows = the
//                        whole tree depth-first (export order);
//                        fixedHeader = levels[0] (back-compat)
//     aggregate,         the aggregate scope map (Σ per header + builtins)
//     companyOptions,    distinct "MarketPlace_Brand" combos tagged onto rows
//     rowCount, platforms,
//   }

import { computeProfitLoss } from './engine';
import { fmtHeaderCell, fmtTyped } from './fmt';
import { evaluateFormulaTyped, evaluateValueBlockTyped, formulaRefs } from './formula';
import { dateGroupValue, parseDateTime } from './dates';
import { refsIn, RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { AGGREGATE_BUILTINS } from '@/data/defaultHeaders';
import { ACCOUNT_NAME_KEY, ORDER_COST_KEYS, REVIEW_KEY, REVIEW_REASON_KEY, isReviewField } from '@/data/fixedHeaders';
// The product costs an RTO / Cancelled / Customer Return order never takes
// (skuCosts.js PRODUCT_COST_KEYS — kept here as a list to avoid a cycle).
const CAME_BACK_NO_COST = new Set(['cogs', 'costGst', 'finalCost']);
import { BLANK_VALUE, buildOverviewTree, compareCellValues, flattenTree, levelValue, overviewLevelIds } from './overviewTree';
import { rawColumnReader, rawColumnsByName } from './sheetColumns';
import { SIZE_KEY, autoSize, joinDistinct, rowIdentity, sizeMatchKey, sizeReader, sizeText, skuText } from './rowIdentity';
import { isSkuHeader } from './skuCosts';
import { closedOrders } from './lastStatus';

const BUILTIN_NAMES = Object.keys(AGGREGATE_BUILTINS);

// ── helpers ───────────────────────────────────────────────────────────────
import { cleanSku, leafHeader, normHeader, parseNumberish, unquoteValue } from '@/data/platforms/canonical';
import { roundCalc } from './precision';
import { NON_ORDER_PREFIX, isNonOrderRow } from './nonOrderRows';
import { hasSources, sourceValue, sourcesOf } from './rowSources';
import { sheetLabelled } from './sheetLabel';
import { MARKETPLACE_PRIMITIVES } from './marketplaceHeaderLinks';
import { tableStepHeaders } from './totalRefs';
import { combineOf, combineValues } from './combineMode';
import { markSharedOrders } from './sharedOrders';
import { LOW_SETTLEMENT_KEY, LOW_SETTLEMENT_ROW_KEY, withLowSettlement } from './lowSettlement';

// The sheet columns (normalised — normHeader) the three key headers fall back
// to when nothing else names their value: readHeaderFromRow step 6.
const ORDER_ID_COLUMNS = new Set(['orderid', 'suborderid', 'merchantrefno', 'amazonorderid', 'myntraorderid', 'orderitemid']);
// Not "Order Item ID": that names an order's item (Flipkart's), not a payment —
// read as a Transaction Id it gave every unsettled Flipkart order one, and a
// different one from the NEFT ID it gets once settled (so a new saved key).
const TRANSACTION_ID_COLUMNS = new Set(['transactionid', 'jiotransactionid', 'releaseid', 'settlementid']);
const SKU_COLUMNS = new Set(['sku', 'vendorsku', 'skucode']);

// A line whose only id is its sheet's own Transaction ID — Flipkart's Fines
// sheet (Transaction Name "Fines", Transaction ID 265915e6-…) — was given
// that id as its Order Id at upload (platforms/manual.js guesses "transaction
// id" when a sheet has no Order Id column). It is a deduction, not an order:
// its Order-Id reads blank, so no order count takes it in (asked on
// 2026-12-25: Flipkart All Orders 2,189 = 2,185 order lines + 4 Fines). Its
// money and its saved key stay as they are.
function orderIdIsOnlyTxn(row) {
  const meta = row?.meta;
  if (!meta) return false;
  const id = String(row.orderId).trim();
  let txn = false;
  for (const k in meta) {
    const n = normHeader(leafHeader(k));
    const v = meta[k] == null ? '' : String(meta[k]).trim();
    if (ORDER_ID_COLUMNS.has(n) && v) return false; // it has an order column of its own
    if (TRANSACTION_ID_COLUMNS.has(n) && v === id) txn = true;
  }
  return txn;
}

const idText = (v) => (v != null && String(v).trim() !== '' ? String(v).trim() : null);
// A row's Order Id / Transaction Id as the merge, the save and the tables
// read them: the template's reserved header first, else the sheet's usual
// columns. null when it has none.
export function rowOrderRef(row, orderIdHeader) {
  return idText(orderIdHeader ? readHeaderFromRow(orderIdHeader, row) : null)
    || idText(row?.orderId || row?.meta?.Order_ID || row?.meta?.Sub_Order_ID || row?.meta?.Merchant_Ref_No);
}
export function rowTxnRef(row, transactionIdHeader) {
  return idText(transactionIdHeader ? readHeaderFromRow(transactionIdHeader, row) : null)
    || idText(row?.settlementId || row?.meta?.Transaction_ID || row?.meta?.Jio_Transaction_ID || row?.meta?.Release_ID || row?.meta?.Settlement_ID);
}
// An order whose rows carry no Transaction Id at all — its Order Id shows
// grey-blue (text-no-txn) in every table (`noTxn` on the row / overview node).
export const lacksTxn = (groupRows, transactionIdHeader) => groupRows.length > 0 && groupRows.every((r) => !rowTxnRef(r, transactionIdHeader));

// Enhanced header value reader: checks header.id, mappedFrom, header.name,
// primitive properties, normalized key matches across row.meta, and fallback aliases.
// Every value a header reads comes out clean, whichever marketplace or file
// it is from, and however long ago it was saved: without the quote marks an
// export wrapped it in ("""X""" → X), without spaces around it, and — a SKU
// column — without a leading "SKU:" (Flipkart's """SKU:16872-BLK-4B30""").
// An upload cleans what it reads the same way (canonical.js readCell,
// cleanSku); rows saved before that did are cleaned here, as they are read,
// so they show — and group — the same as the ones uploaded since. Ids aren't
// changed by this beyond what their keys already ignore (outer spaces).
export function readHeaderFromRow(header, row) {
  return cleanValue(header, readHeaderValue(header, row));
}

// A header whose values are SKUs: "SKU ID", "Sku Name", "Seller SKU",
// "Flipkart_SKU ID", "Master SKU"… (by name), or the built-in SKU.
const SKU_NAMED = new WeakMap(); // header → boolean
function holdsSkus(header) {
  let known = SKU_NAMED.get(header);
  if (known === undefined) {
    const n = normHeader(header.name);
    known = header.primitive === 'sku' || /sku(id|code|name)?$/.test(n);
    SKU_NAMED.set(header, known);
  }
  return known;
}
function cleanValue(header, v) {
  if (typeof v !== 'string' || !v) return v;
  let s = v.includes('"') ? unquoteValue(v) : v;
  if (typeof s !== 'string') return s;
  if (s && (s.charCodeAt(0) <= 32 || s.charCodeAt(s.length - 1) <= 32)) s = s.trim();
  return s && holdsSkus(header) ? cleanSku(s) : s;
}

const isOrderDate = (header) => header.primitive === 'orderDate' || /(^|_)\s*order\s*date$/i.test(String(header.name ?? '').trim());

function readHeaderValue(header, row) {
  if (!header || !row) return undefined;
  const meta = row.meta || {};

  // A value a marketplace rule worked out for this row (meeshoRules.js —
  // a Lost order's Meesho_Status), over anything its sheets say. Only put
  // on rows while the numbers are worked out, never saved.
  const fixed = row.fixedValues;
  if (fixed && header.id in fixed) return fixed[header.id];

  // An exchange's line shows the day its order was first placed, not the
  // sheet's own date (orderDates.js).
  if (row.firstOrderDate && isOrderDate(header)) return row.firstOrderDate;

  // 0. The fixed headers the dashboard fills itself (data/fixedHeaders.js):
  // Account Name is the upload's "MarketPlace_Brand" tag, a cost header is
  // this row's SKU in the SKU Cost sheet (`row.skuCost` — withSkuCosts in
  // ./skuCosts.js). One with no value of its own falls through to a mapped
  // sheet column, like any other header.
  // Review is Yes / No, never blank (No until confirmed); its Reason only
  // counts while it is Yes.
  // (Not once switched to a formula — that is worked out like any other.)
  if (header.fixedKey === REVIEW_KEY && isReviewField(header)) return row.review === 'yes' ? 'Yes' : 'No';
  if (header.fixedKey === REVIEW_REASON_KEY && isReviewField(header)) return row.review === 'yes' ? String(row.reviewReason ?? '').trim() : '';
  // Low Settlement Order-Id: worked out per order (lowSettlement.js) and
  // stamped on its rows — never read off the sheet, nor guessed by name.
  if (header.fixedKey === LOW_SETTLEMENT_KEY) return row[LOW_SETTLEMENT_ROW_KEY] || undefined;
  // An RTO / Cancelled / Customer Return order has no product cost — not
  // even from a sheet column (skuCosts.js withoutCameBackCosts).
  if (row.cameBack && CAME_BACK_NO_COST.has(header.fixedKey) && header.type !== 'formula') return undefined;
  if (header.fixedKey) {
    const own = header.fixedKey === ACCOUNT_NAME_KEY ? row.company : row.skuCost?.[header.fixedKey];
    if (own != null && String(own).trim() !== '') return own;
  }

  // A header mapped to named sheets' columns (Template Settings › Header:
  // File › Sheet › Header — effectiveConfig.js `sources`) is read from each
  // of those sheets in turn (rowSources.js). When every mapping of it names a
  // sheet (`exact`) and the row knows where it came from, the name guesses
  // below (steps 1, 3, 5) are skipped too: they could pick up a same-named
  // column of ANOTHER sheet. A row saved before sources existed, or a header
  // with an older "any sheet" mapping, reads by name exactly as before.
  //
  // The dashboard's reading config (effectiveConfig.js readingConfig) maps a
  // header for EVERY marketplace (`marketplaceReading`): a row is read by
  // its own marketplace's mappings only — the same rules, per row — so which
  // Market Place is picked never changes what a row shows.
  const reading = header.marketplaceReading;
  const own = reading ? readingOf(reading, row) : null;
  const sources = reading ? null : header.mappedFrom?.sources;
  const traced = reading ? hasSources(row) : !!sources && hasSources(row);
  const strict = reading ? traced && own?.exact === true : traced && header.mappedFrom.exact === true;

  // 1. Direct match by header id in meta
  if (!strict && header.id in meta && meta[header.id] != null && String(meta[header.id]).trim() !== '') {
    return meta[header.id];
  }
  // 2. Direct match by mapped sheet header — a header can merge several of a
  // marketplace's columns (`sheetHeaders`, e.g. one per file), and each row
  // only carries its own file's columns, so the first one present wins.
  if (reading) {
    const v = valueOfMappings(own ? [own] : rowMarketplaceOf(row, reading.routing) ? [] : Object.values(reading.byMarketplace), row, meta, traced, header);
    if (v !== undefined) return v;
  } else if (traced) {
    for (const s of sources) {
      const v = s.src ? sourceValue(row, s.src, s.column) : meta[s.column];
      if (v != null && String(v).trim() !== '') return sheetLabelled(header, s, v);
    }
  } else {
    const mappedCols = header.mappedFrom?.sheetHeaders || (header.mappedFrom?.sheetHeader ? [header.mappedFrom.sheetHeader] : []);
    for (const col of mappedCols) {
      if (col in meta && meta[col] != null && String(meta[col]).trim() !== '') return meta[col];
    }
  }
  // 3. Direct match by header name in meta
  if (!strict && header.name in meta && meta[header.name] != null && String(meta[header.name]).trim() !== '') {
    return meta[header.name];
  }
  // 4. Primitive on canonical row
  if (header.primitive && header.primitive in row && row[header.primitive] != null && String(row[header.primitive]).trim() !== '' && row[header.primitive] !== '—') {
    return row[header.primitive];
  }

  // 5. Normalized header key match in meta. (These loops run for every
  // header a row has no direct column for, on every row: `for…in` over the
  // row's own columns — `meta` is a plain object — instead of building an
  // entries array each time, and normHeader remembers what it has seen.)
  const normName = normHeader(header.name);
  const normId = normHeader(header.id);
  if (!strict) {
    for (const k in meta) {
      const nk = normHeader(k);
      if (nk !== normName && nk !== normId) continue;
      const v = meta[k];
      if (v != null && String(v).trim() !== '') return v;
    }
  }

  // 6. Common alias fallback for key fields. A non-order line's own Order Id
  // (nonOrderRows.js — Flipkart's Ads / Storage lines) is not an order's: it
  // reads blank, so no order count takes it in.
  // Not guessed from the name of a header that takes its value from other
  // Our Headers ("Pending Order Id" over Meesho_Pending Order Id…): those
  // decide it — a row they leave blank (a paid or cancelled order) stays
  // blank, instead of showing its own Order Id.
  const byName = !header.fromHeaders?.length;
  if (header.id === RESERVED_HEADER_IDS.orderId || (byName && normName.includes('orderid'))) {
    if (isNonOrderRow(row)) return undefined;
    if (row.orderId && orderIdIsOnlyTxn(row)) return undefined;
    if (row.orderId) return row.orderId;
    for (const k in meta) if (ORDER_ID_COLUMNS.has(normHeader(k))) return meta[k];
  }

  if (header.id === RESERVED_HEADER_IDS.transactionId || (byName && normName.includes('transactionid'))) {
    if (row.settlementId) return row.settlementId;
    for (const k in meta) if (TRANSACTION_ID_COLUMNS.has(normHeader(k))) return meta[k];
  }

  if (header.primitive === 'sku' || normName === 'skuname' || normName === 'sku') {
    if (row.sku && row.sku !== '—') return row.sku;
    for (const k in meta) if (SKU_COLUMNS.has(normHeader(k))) return meta[k];
  }

  // 7. Primitive fallbacks if primitive was mapped differently
  if (header.primitive && row[header.primitive] != null) {
    return row[header.primitive];
  }

  // 8. Upload tag — a "Company" / "Brand" header that no sheet column fills
  // falls back to the tag every row gets at upload (the toolbar's brand
  // picker: row.company = "MarketPlace_Brand", row.brand = the brand), so
  // e.g. an Overview hierarchy of Company → Sku → Order Id works without
  // the sheet itself carrying a company column.
  if (['company', 'companyname'].includes(normName) && row.company) return row.company;
  if (['brand', 'brandname'].includes(normName) && row.brand) return row.brand;

  // 9. The fixed Size header with no mapped column: the sheet's own Size /
  // Variant / Variation column (rowIdentity.js).
  if (header.fixedKey === SIZE_KEY) return autoSize(row) || undefined;

  return undefined;
}

// The date the dashboard's date range filters a row by: its Order Date,
// else — a line with none (a non-order line: Flipkart's Ads / Storage; a
// payment for an order that wasn't uploaded) — the date it was paid. A row
// with neither is kept in every range.
// `olderOrder` (Myntra — myntraRules.js Rule 10): a payment of an order whose
// Order Date no uploaded file gives. It is not dated by its payment: it comes
// before every range, so picking a From date leaves it out.
const BEFORE_EVERY_RANGE = '0000-01-01';
export const filterDateOf = (r) => r?.orderDate || (r?.olderOrder ? BEFORE_EVERY_RANGE : r?.settlementDate) || null;

// The dashboard's date basis toggle (asked for on 2026-12-17):
//   'settlement' — Settlement Date Wise, the default: filterDateOf, as ever.
//   'order'      — Order Date Wise: an order still goes by its Order Date;
//                  a line with none (Meesho's Ads Cost lines, a Flipkart
//                  NEFT deduction…) goes by its "Transaction Durations" —
//                  the period the money is for (Meesho: Deduction Duration,
//                  the day the ads ran) — not the day it was paid. An ad run
//                  on 29 Jun and taken on 1 Jul is June's, so it leaves a
//                  July range: every card, NEFT Settlement, P&L and total is
//                  worked out without it. No duration → the day it was paid.
//   'payment'      — Payment Date Wise (asked for on 2026-12-24, the Banking
//                  tab only): the day the money was paid — the row's
//                  settlement date, else its "Transaction Date" (Meesho:
//                  Payment Date; an Ads line: its Deduction Date), else its
//                  Transaction Durations. Only a line with none of them (an
//                  order not paid yet) goes by its Order Date.
// → (row) => 'YYYY-MM-DD' | null.
export const DATE_BASIS = { settlement: 'settlement', order: 'order', payment: 'payment' };
const DURATION_NAME = /^transaction durations?$/i;
const pad2 = (n) => String(n).padStart(2, '0');
// A duration cell → the ISO day it starts on: one date, or a range
// ("2026-06-29 to 2026-07-05", "29/06/2026 - 05/07/2026") — its first date.
export function durationStartIso(v) {
  if (v == null || v === '') return null;
  let t = parseDateTime(v);
  if (t == null && typeof v === 'string') {
    const first = v.match(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}|\d{1,2}[ -][A-Za-z]{3,9}[ -]\d{2,4}/);
    if (first) t = parseDateTime(first[0]);
  }
  if (t == null) return null;
  const d = new Date(t);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function rowDateReader(headers, basis = DATE_BASIS.settlement) {
  if (basis === DATE_BASIS.payment) return paymentDateReader(headers);
  if (basis !== DATE_BASIS.order) return filterDateOf;
  const list = Array.isArray(headers) ? headers : [];
  const duration = list.find((h) => DURATION_NAME.test(String(h?.name || '').trim()));
  if (!duration) return filterDateOf;
  // No duration and no paid date on the row → its "Transaction Date" header.
  const paid = list.find((h) => /^transaction date$/i.test(String(h?.name || '').trim())) || null;
  const read = rowValueReader(list);
  return (r) => r?.orderDate || (r?.olderOrder ? BEFORE_EVERY_RANGE : null) || durationStartIso(read(duration, r)) || r?.settlementDate || (paid ? durationStartIso(read(paid, r)) : null) || null;
}

function paymentDateReader(headers) {
  const list = Array.isArray(headers) ? headers : [];
  const named = (re) => list.find((h) => !h?.marketplaceLink && re.test(String(h?.name || '').trim())) || null;
  const paid = named(/^transaction date$/i);
  const duration = named(DURATION_NAME);
  const read = rowValueReader(list);
  return (r) => r?.settlementDate
    || (paid ? durationStartIso(read(paid, r)) : null)
    || (duration ? durationStartIso(read(duration, r)) : null)
    || r?.orderDate
    || null;
}

// A row's marketplace (effectiveConfig.js readingConfig `routing`): the one
// whose file slot it came from, else — a row saved before rows recorded
// that — the one its Account Name starts with ("Flipkart_<Brand>"); null
// when neither says. Kept per row (rows don't change once made).
const slotOfSource = (src) => String(src).split('::')[0];
const MARKETPLACE_OF = new WeakMap(); // row → [routing, marketplace id]
export function rowMarketplaceOf(row, routing) {
  if (!row || typeof row !== 'object' || !routing) return null;
  const kept = MARKETPLACE_OF.get(row);
  if (kept && kept[0] === routing) return kept[1];
  let id = null;
  for (const src of sourcesOf(row)) {
    id = routing.slots?.[slotOfSource(src)] ?? null;
    if (id) break;
  }
  if (!id) {
    const company = String(row.company ?? '').trim().toLowerCase();
    if (company) id = (routing.prefixes || []).find(([prefix]) => company.startsWith(prefix))?.[1] ?? null;
  }
  MARKETPLACE_OF.set(row, [routing, id]);
  return id;
}
// This row's own marketplace's mappings of a header — { exact, sources } —
// or null (none of its marketplace's, or no marketplace known).
function readingOf(reading, row) {
  const id = rowMarketplaceOf(row, reading.routing);
  return id ? reading.byMarketplace?.[id] ?? null : null;
}
// Step 2 over a marketplace's mappings (`lists` = [{ sources }]): a sheet-named
// one from its own sheet (or what a merge copied from it — rowSources.js
// sourceValue), an "any sheet" one by column name; a row saved before rows
// recorded their sheet — or a marketplace whose mappings of it all say "any
// sheet" — reads every one by column name, as before. The first value wins.
// A Text header's `sheetLabel` (sheetLabel.js) shows the sheet a value came
// from: Site Type (siteIdAmount.js) shows "Ads-Campaign / Transaction ID" —
// the sheet and the id column — for a line with a value in it.
function valueOfMappings(lists, row, meta, traced, header = null) {
  for (const { sources } of lists) {
    const bySheet = traced && sources.some((x) => x.src);
    for (const s of sources) {
      if (bySheet) {
        const v = s.src ? sourceValue(row, s.src, s.column) : meta[s.column];
        if (v != null && String(v).trim() !== '') return sheetLabelled(header, s, v);
      } else {
        const v = meta[s.column];
        if (v != null && String(v).trim() !== '') return sheetLabelled(header, s, v);
      }
    }
  }
  return undefined;
}
// The headers a common header takes a row's value from: that row's
// marketplace's own header first (readingConfig `fromHeadersByMarketplace`),
// else `fromHeaders` as they are.
export function fromHeadersOf(header, row) {
  const by = header?.fromHeadersByMarketplace;
  if (by && row) {
    const id = rowMarketplaceOf(row, header.marketplaceRouting);
    if (id && by[id]) return by[id];
  }
  return header?.fromHeaders || [];
}
// Every header a common header can take a value from, whichever row.
export function allFromHeaders(header) {
  const by = header?.fromHeadersByMarketplace;
  if (!by) return header?.fromHeaders || [];
  return [...new Set([...(header.fromHeaders || []), ...Object.values(by).flat()])];
}

// Strips a trailing "_1"/"_2" line-item suffix some marketplaces' Payment
// exports carry per Order Id that their Order export doesn't — the shared
// definition of "same underlying order" DashboardWorkspace's cross-file
// merge and the Sheet Debugger's uniqueness preview both use, so the two
// never quietly disagree with each other.
export function normalizeOrderId(v) {
  return String(v ?? '').trim().replace(/_\d+$/, '');
}

// One raw row's key in the Transactions view (resolveTransactionRows) —
// exported so DashboardWorkspace's row-delete can reconstruct the SAME key
// from a single raw row (to know which underlying rows a selected
// Transactions row actually corresponds to) without needing the whole
// group. Order Id + Transaction Id together when both exist; Order Id +
// this row's own stable `rowId` otherwise — never merged with any other
// row lacking a Transaction Id, same rule the upload de-dupe/merge uses.
export function transactionKeyFor(row, orderIdHeader, transactionIdHeader) {
  let orderVal = orderIdHeader ? readHeaderFromRow(orderIdHeader, row) : null;
  if (!orderVal) orderVal = row.orderId || row.meta?.Order_ID || row.meta?.Sub_Order_ID || row.meta?.Merchant_Ref_No;
  const orderKey = orderVal != null && String(orderVal).trim() !== '' ? String(orderVal).trim() : null;
  if (!orderKey) return null;

  let txnVal = transactionIdHeader ? readHeaderFromRow(transactionIdHeader, row) : null;
  if (!txnVal) txnVal = row.settlementId || row.meta?.Transaction_ID || row.meta?.Jio_Transaction_ID || row.meta?.Release_ID || row.meta?.Settlement_ID;
  const txnKey = txnVal != null && String(txnVal).trim() !== '' ? String(txnVal).trim() : null;

  return txnKey ? `${orderKey}::${txnKey}` : `${orderKey}::${row.rowId || Math.random().toString(36).slice(2)}`;
}

function truncDate(iso, unit) {
  if (!iso) return null;
  if (unit === 'month') return `${iso.slice(0, 7)}-01`;
  if (unit === 'week') {
    const d = new Date(`${iso}T00:00:00Z`);
    const day = (d.getUTCDay() + 6) % 7; // Mon = 0
    d.setUTCDate(d.getUTCDate() - day);
    return d.toISOString().slice(0, 10);
  }
  return iso.slice(0, 10);
}

// Which rows an Overview tab's table leaves out, and by which header:
// → (row) => the header it is blank on, or null when it shows. Used by the
// table itself and by the Rules page (rulesCheck.js), so what that page says
// is always what the table does.
//
// A row with no value at ANY level ("(No Transaction-Id)", "(No SKU ID)"…) is
// hidden (`pendingOnly`, pendingSettlementTab.js, needs a Level 1 value the
// same way), and so is one blank on any of the tab's "Rows must have a value
// in" headers (`requiredHeaderIds` — Site Settlement: Site Id). But a real
// order (it has an Order-Id) is NEVER hidden for having no Transaction-Id or
// no SKU — the Title Cards count it, so the table and its Total row must too
// (asked for on 2026-12-21: no "no transaction" filter on any marketplace
// tab; only Pending Settlement picks orders by being unpaid). Not paid yet →
// its row just doesn't open further; no SKU → "(No SKU ID)". Only a table
// whose Level 1 IS the Transaction-Id (Banking, NEFT Wise Deductions — a list
// of payments) has no place for an unpaid order.
//
// A tab whose Level 1 is Pending Order Id also leaves out the orders of `rows`
// whose LAST status is RTO_COMPLETE or Cancelled (lastStatus.js).
export function overviewHiddenBy(ov, headers, read, rows = []) {
  const byId = new Map(headers.map((h) => [h.id, h]));
  const levels = overviewLevelIds(ov).map((id) => byId.get(id)).filter(Boolean);
  const required = (ov.requiredHeaderIds || []).map((id) => byId.get(id)).filter(Boolean);
  const mustHave = [...levels, ...required];
  const txnHeader = byId.get(RESERVED_HEADER_IDS.transactionId) || null;
  const orderHeader = byId.get(RESERVED_HEADER_IDS.orderId) || null;
  const orderStays = (lh, r) => {
    if (required.includes(lh) || isNonOrderRow(r) || !rowOrderRef(r, orderHeader)) return false;
    return lh === txnHeader ? levels.indexOf(lh) > 0 : holdsSkus(lh);
  };
  const keyOf = (r) => {
    const id = rowOrderRef(r, orderHeader);
    return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
  };
  const closed = /^pending order id$/i.test(String(levels[0]?.name ?? '').trim()) ? closedOrders(rows, headers, read, keyOf) : new Set();
  return (r) => mustHave.find((lh) => levelValue(read(lh, r)) === BLANK_VALUE && !orderStays(lh, r))
    || (closed.size && closed.has(keyOf(r)) ? levels[0] : null);
}

// The Company filter: 'all', one company, or a list of them (the header
// bar's checklist — components/dashboard/ValueFilter.jsx).
export function companyMatches(company, row) {
  if (company === 'all' || company == null) return true;
  const own = row.company ?? '';
  return Array.isArray(company) ? company.includes(own) : own === company;
}

// A SKU bucket (or an Overview group) can span more than one tagged company
// (e.g. the same SKU sold under two brands) — show the single name when
// there's exactly one, otherwise a plain "Multiple" rather than pick one.
function companyLabel(companies) {
  if (!companies || !companies.length) return '';
  return companies.length === 1 ? companies[0] : 'Multiple';
}

// A header that's neither bound to an engine metric (`primitive`) nor a
// formula is a raw sheet column mapped per-marketplace (Market Place >
// Unmap/Map) — its value lives on the individual raw row, not the engine's
// per-SKU aggregate, so it has to be read back off whichever raw rows fell
// into this group via the same mappedFrom readHeaderFromRow already knows
// how to follow. A "number" header sums across the group, consistent with
// every other numeric header's aggregate Σ; text/alphanumeric shows the
// single value when the group agrees. A per-transaction identifier like
// Order Id / Transaction Id is exactly-one-per-row, not per-SKU — a busy
// SKU can legitimately span many distinct orders, so rather than dump every
// one of them comma-joined into a single cell (unreadable, and easy to
// mistake for "these orders are somehow the same"), a group with more than
// one distinct value shows the first plus how many others there are.
function aggregateHeaderValue(header, groupRows, read = readHeaderFromRow) {
  // A SKU's Review across its orders: Yes / No when they agree, else how
  // many of them are confirmed ("3/10 Yes").
  if (header.fixedKey === REVIEW_KEY && isReviewField(header)) {
    const yes = groupRows.filter((r) => r.review === 'yes').length;
    if (!groupRows.length) return '';
    return yes === groupRows.length ? 'Yes' : yes ? `${yes}/${groupRows.length} Yes` : 'No';
  }
  if (header.type === 'number') {
    let sum = 0;
    let count = 0;
    for (const r of groupRows) {
      // "1,299.00" / "₹1,234" / "(150)" read as numbers — Number() saw NaN.
      const n = parseNumberish(read(header, r));
      if (Number.isFinite(n)) { sum += n; count += 1; }
    }
    if (!count) return '';
    // A percentage column (a GST rate, a commission %) is a rate on each row —
    // adding the rows up means nothing (5% on 10 orders is not 50%), so a
    // group shows their average, the way a Total row does (tableTotals.js).
    // A header set to Avg (combineMode.js) is averaged the same way.
    return roundCalc(combineOf(header) === 'avg' ? sum / count : sum);
  }
  // Text: the one value, or every distinct value — never "first +N more".
  return joinDistinct(groupRows.map((r) => read(header, r)));
}

// A Date header in one group of sheet rows: its value into `scope` (a
// timestamp — the earliest, see dateGroupValue), what the cell shows into
// `shown` (a date, or a range), and — when it really is a date and not
// leftover text — its kind into `kinds` for the formulas that use it.
function seedDate(header, groupRows, scope, kinds, shown, read = readHeaderFromRow) {
  const { raw, display } = dateGroupValue(groupRows.map((r) => read(header, r)));
  scope[header.name] = raw;
  shown[header.name] = display;
  if (typeof raw === 'number') kinds[header.name] = 'date';
}

// Names of the headers that are about dates: every Date header, and every
// formula that uses TODAY() or one of them (directly or through another
// formula). A row where such a formula has no answer — its date is blank —
// shows an empty cell, not the "0" a blank number would.
const DATED = new WeakMap();
export function datedHeaderNames(headers) {
  if (DATED.has(headers)) return DATED.get(headers);
  const dated = new Set(headers.filter((h) => h.type === 'date').map((h) => h.name.trim().toLowerCase()));
  const formulas = headers.filter((h) => h.type === 'formula' && h.formula);
  for (let grew = true; grew;) {
    grew = false;
    for (const h of formulas) {
      const key = h.name.trim().toLowerCase();
      if (dated.has(key)) continue;
      if (/\btoday\b/i.test(h.formula) || refsIn(h.formula).some((r) => dated.has(r.trim().toLowerCase()))) { dated.add(key); grew = true; }
    }
  }
  DATED.set(headers, dated);
  return dated;
}

// What one cell shows. `shown` = text already decided for it (a date range).
function cellDisplay(header, raw, kinds, shown, dated) {
  if (shown[header.name] !== undefined) return shown[header.name];
  if ((raw === '' || raw == null) && dated.has(header.name.trim().toLowerCase())) return '';
  return fmtHeaderCell(header, raw, kinds[header.name]);
}

// ── a cost per order ──────────────────────────────────────────────────────
// The SKU cost headers (data/fixedHeaders.js ORDER_COST_KEYS — Product Cost,
// Product GST In, Final Product Cost, Office Expense (Per Order)) are one
// ORDER's money, typed per SKU. A row standing for several orders shows them
// PER ORDER — what was typed: Product Cost 158, and Final Product Cost
// 165.9 at 5% GST, not 1161.3 for its 7 orders — and keeps the orders'
// TOTAL beside it (`total` / `totalDisplay`): what a row that opens into its
// orders shows, and what the Total row and the Title Cards add up
// (cellTotal). `orders` = how many orders carry the cost (one row each —
// skuCosts.js costsOncePerOrder). Every formula still reads the total
// (`scope` is left alone): P&L Before EXP takes the cost of all the orders.
// A Formula one (Final Product Cost) is its formula over the per-order
// values; the rest of what it reads (Product GST %) as the row has it.
const ORDER_COST = new Set(ORDER_COST_KEYS);
export const isOrderCost = (h) => ORDER_COST.has(h?.fixedKey) && (h.type === 'number' || h.type === 'formula');
// A cell's total — the per-order ones' orders added up, any other its value.
export const cellTotal = (cell) => (cell && cell.total !== undefined ? cell.total : cell?.raw);
const numberIn = (v) => (v === '' || v == null || typeof v === 'boolean' ? NaN : typeof v === 'number' ? v : parseNumberish(v));

function perOrderCells(list, cells, scope, groupRows, { readRow, refNames, rawColumns, kinds, dated, now }) {
  const costs = list.filter(isOrderCost);
  if (!costs.length) return;
  const per = { ...scope };
  const orders = new Map(); // header id → orders carrying it
  for (const h of costs) {
    if (h.type === 'formula') continue;
    let n = 0;
    for (const r of groupRows) if (Number.isFinite(numberIn(readRow(h, r)))) n += 1;
    orders.set(h.id, n);
    const total = scope[h.name];
    if (n > 1 && typeof total === 'number' && Number.isFinite(total)) per[h.name] = roundCalc(total / n);
  }
  const byName = new Map(costs.map((h) => [nameKey(h.name), h]));
  const done = new Set();
  const visit = (h) => {
    if (done.has(h.id)) return;
    done.add(h.id);
    const reads = refsIn(h.formula).map((n) => byName.get(nameKey(n))).filter(Boolean);
    for (const dep of reads) if (dep.type === 'formula' && dep.formula) visit(dep);
    const n = Math.max(0, ...reads.map((d) => orders.get(d.id) || 0));
    orders.set(h.id, n);
    if (n > 1) {
      const { value } = evaluateFormulaTyped(h.formula, per, refNames, rawColumnReader(rawColumns, groupRows, readRow), { kindOf: (name) => kinds[name], now });
      per[h.name] = typeof value === 'number' && Number.isFinite(value) ? roundCalc(value) : value;
    }
  };
  for (const h of costs) if (h.type === 'formula' && h.formula) visit(h);
  for (const h of costs) {
    const cell = cells[h.id];
    if (!cell) continue;
    const n = orders.get(h.id) || 0;
    if (n < 2) { cell.orders = n; continue; } // one order (or none): per order is the total
    const raw = per[h.name];
    cells[h.id] = { raw, display: cellDisplay(h, raw, kinds, {}, dated), total: cell.raw, totalDisplay: cell.display, orders: n };
  }
}

// Topologically evaluate every formula header into `scope` (keyed by name).
// Non-formula headers are expected to already be in `scope`. A header caught
// in a reference cycle resolves to '#CYCLE'. `rows` (a rawColumnReader over
// the group's sheet rows — lib/profitLoss/sheetColumns.js) is what SUM /
// COUNT in those formulas reduce over. `kinds` (name → 'date' | 'days')
// tells a formula which of its refs are dates, and collects what each
// formula itself came out as, for the formulas after it and for display.
// A `copyOf` entry (seedGroupValue — a mapped Number header) is worked out
// in the same order: it takes the value of the header it names, once that
// one is known.
// The order the formulas of `headers` are worked out in — each after the
// ones it reads; a loop marks the header it came back to '#CYCLE' — as a
// list of steps: { cycle: h } | { copy: h } | { formula: h }. It depends
// only on the headers, never on a group's values, so it is worked out once
// per list (and set of copies) and replayed for every group: an Overview
// tab works out its formulas for thousands of lines.
const FORMULA_PLANS = new WeakMap(); // header list → Map(copies key → steps)
const REFS = new Map(); // formula text → its [refs], lower-cased
const refKeysOf = (formula) => {
  let keys = REFS.get(formula);
  if (!keys) {
    if (REFS.size >= 5000) REFS.clear();
    keys = refsIn(formula).map((r) => r.trim().toLowerCase());
    REFS.set(formula, keys);
  }
  return keys;
};
function planFormulas(formulaHeaders) {
  const byName = new Map(formulaHeaders.map((h) => [h.name.trim().toLowerCase(), h]));
  const state = new Map(); // name -> 'visiting' | 'done'
  const steps = [];
  const visit = (h) => {
    const key = h.name.trim().toLowerCase();
    if (state.get(key) === 'done') return;
    if (state.get(key) === 'visiting') { steps.push({ cycle: h }); state.set(key, 'done'); return; }
    state.set(key, 'visiting');
    for (const ref of h.copyOf ? [h.copyOf.trim().toLowerCase()] : refKeysOf(h.formula)) {
      const dep = byName.get(ref);
      if (dep && state.get(ref) !== 'done') visit(dep);
    }
    steps.push(h.copyOf ? { copy: h } : { formula: h });
    state.set(key, 'done');
  };
  for (const h of formulaHeaders) visit(h);
  return steps;
}
function formulaSteps(headers, copies) {
  let byCopies = FORMULA_PLANS.get(headers);
  if (!byCopies) { byCopies = new Map(); FORMULA_PLANS.set(headers, byCopies); }
  const key = copies.length ? copies.map((c) => `${c.name}\u0001${c.copyOf}\u0001${c.keepIfBlank ? 1 : 0}`).join('\u0002') : '';
  let steps = byCopies.get(key);
  if (!steps) {
    const list = copies.length ? [...headers, ...copies] : headers;
    steps = planFormulas(list.filter((h) => h.copyOf || (h.type === 'formula' && h.formula)));
    if (byCopies.size >= 200) byCopies.clear();
    byCopies.set(key, steps);
  }
  return steps;
}
// `copies` = stand-ins { ...h, copyOf } of seedGroupValue (a mapped Number
// header taking a Formula header's value) — worked out in the same order.
function evalFormulaHeaders(headers, scope, refNames, rows = null, kinds = {}, now = undefined, copies = []) {
  for (const step of formulaSteps(headers, copies)) {
    if (step.cycle) { scope[step.cycle.name] = '#CYCLE'; continue; }
    if (step.copy) {
      const h = step.copy;
      const v = scope[h.copyOf];
      if (h.keepIfBlank && (v === '' || v == null)) continue; // keeps the value it had (the engine's)
      scope[h.name] = v ?? '';
      if (kinds[h.copyOf]) kinds[h.name] = kinds[h.copyOf];
      continue;
    }
    const h = step.formula;
    const { value, kind } = evaluateFormulaTyped(h.formula, scope, refNames, rows, { kindOf: (name) => kinds[name], now });
    scope[h.name] = value;
    if (kind === 'date' || kind === 'days') kinds[h.name] = kind;
  }
  return scope;
}

// What a template's formulas can name — every header plus the built-ins —
// and which of those are raw sheet columns, worked out once per template
// (its `headers` array is the key, like DATED above). Handing formula.js the
// SAME list every time is the point: it keeps its tokenizer per list, and an
// Overview tab resolves a scope for every node of its tree.
const NAMES = new WeakMap();
function namesFor(headers) {
  let known = NAMES.get(headers);
  if (!known) {
    known = { refNames: [...headers.map((h) => h.name), ...BUILTIN_NAMES], rawColumns: rawColumnsByName(headers) };
    NAMES.set(headers, known);
  }
  return known;
}

// How headers are told apart wherever one names another: by name, capitals
// and outer spaces aside (evalFormulaHeaders' own rule).
const nameKey = (name) => String(name ?? '').trim().toLowerCase();

// Which headers have to be worked out for a few wanted ones to come out
// right: themselves, plus everything their formulas read, and those
// formulas' own, and so on. A graph plots two or three headers and an
// Overview tab shows a handful — but each used to work out EVERY header of
// the template for every time bucket / every node of its tree, which was
// most of what a dashboard update cost. → a Set of nameKeys, or null for
// "all of them": when two formulas read each other, which one ends up
// '#CYCLE' depends on the order the whole list is visited in, so only the
// full pass can say.
const DEPENDENCIES = new WeakMap(); // headers → { cyclic, reads: Map<nameKey, nameKey[]> }
function dependenciesOf(headers) {
  let known = DEPENDENCIES.get(headers);
  if (known) return known;
  const { refNames } = namesFor(headers);
  const reads = new Map();
  const byId = new Map(headers.map((h) => [h.id, h]));
  for (const h of headers) {
    // A mapped Number header shows the value of the Formula header it is
    // mapped to (seedGroupValue) — or, on a row of one marketplace, that
    // marketplace's own sub header, Formula or not (computeScope) — so those
    // are worked out with it.
    if (copiesAnother(h)) {
      const from = allFromHeaders(h).map((id) => byId.get(id)).filter((s) => (s?.type === 'formula' && s.formula) || s?.marketplaceLink?.headerId === h.id).map((s) => nameKey(s.name));
      if (from.length) reads.set(nameKey(h.name), [...(reads.get(nameKey(h.name)) || []), ...from]);
    }
    if (h.type !== 'formula' || !h.formula) continue;
    const key = nameKey(h.name);
    const names = [...formulaRefs(h.formula, refNames), ...refsIn(h.formula)].map(nameKey);
    reads.set(key, [...(reads.get(key) || []), ...names]);
  }
  const state = new Map(); // nameKey → 1 while being walked, 2 once clear
  const loops = (key) => {
    if (state.get(key) === 2) return false;
    if (state.get(key) === 1) return true;
    state.set(key, 1);
    for (const next of reads.get(key) || []) if (loops(next)) return true;
    state.set(key, 2);
    return false;
  };
  known = { reads, cyclic: [...reads.keys()].some(loops) };
  DEPENDENCIES.set(headers, known);
  return known;
}
// What the Title Cards and the pie Graphs read — and what those read in
// turn: the headers the per-SKU table must hold when nothing else of it is
// shown (resolveTemplate `tableRows: false`). null = every header (a loop).
function cardNeeds(config, headers) {
  const byName = new Map(headers.map((h) => [nameKey(h.name), h]));
  const { refNames } = namesFor(headers);
  const wanted = new Map();
  const add = (h) => { if (h) wanted.set(h.id, h); };
  for (const card of config?.titleCards || []) {
    for (const v of [card.mainValue, card.subValue]) {
      if (v?.type !== 'formula' && v?.type) continue;
      for (const n of formulaRefs(v?.formula || '', refNames)) add(byName.get(nameKey(n)));
    }
  }
  for (const g of config?.graphs || []) {
    if ((g.chartType || 'line') !== 'pie') continue;
    for (const id of g.headerIds || []) add(headers.find((h) => h.id === id));
  }
  return neededFor(headers, [...wanted.values()]);
}

// The headers a per-row table works out (resolveTransactionRows
// `tableHeaderIds`): the columns it shows, what its own steps read besides
// them (TOTAL(), a Contribution's base — totalRefs.js tableStepHeaders),
// the key headers every row is told apart by, and everything those read.
// null = every header (none named, or a loop).
function tableNeeds(headers, ids) {
  if (!Array.isArray(ids)) return null;
  const byId = new Map(headers.map((h) => [h.id, h]));
  const shown = ids.map((id) => byId.get(id)).filter(Boolean);
  const keys = headers.filter((h) => h.id === RESERVED_HEADER_IDS.orderId || h.id === RESERVED_HEADER_IDS.transactionId
    || h.fixedKey === SIZE_KEY || h.fixedKey === ACCOUNT_NAME_KEY || h.primitive === 'sku');
  return neededFor(headers, [...shown, ...tableStepHeaders(headers, shown), ...keys]);
}

function neededFor(headers, wanted) {
  const { cyclic, reads } = dependenciesOf(headers);
  if (cyclic) return null;
  const needed = new Set();
  const queue = wanted.map((h) => nameKey(h.name));
  while (queue.length) {
    const key = queue.pop();
    if (needed.has(key)) continue;
    needed.add(key);
    for (const next of reads.get(key) || []) queue.push(next);
  }
  return needed;
}

// A header's value on ONE sheet row — readHeaderFromRow, plus a Formula
// header worked out from that same row's values. readHeaderFromRow only
// reads sheet columns, so a formula header ("SKU ID" = [Sku Name]) used as
// an Overview level or the table's group-by came back empty on every row and
// everything fell into one blank group. Engine metrics (Profit/Loss…) aren't
// on a single sheet row, so a formula over those still has no per-row value.
// → `(header, row) => value`, one per template (`headers` is the key).
const ROW_READERS = new WeakMap();
const ROW_VALUES_KEPT = 600_000; // row values kept per template (rowReaders) — bounds the memory
const hasValue = (v) => v != null && String(v).trim() !== '';
export function rowValueReader(headers = []) {
  return rowReaders(headers).value;
}

function rowReaders(headers) {
  let readers = ROW_READERS.get(headers);
  if (readers) return readers;
  const { refNames, rawColumns } = namesFor(headers);
  const byName = new Map(headers.map((h) => [nameKey(h.name), h]));
  const byId = new Map(headers.map((h) => [h.id, h]));
  const read = (header, row, seen) => {
    // A built-in SKU header the order has its own value for (a GST % typed
    // on the dashboard, a cost — row.skuCost): that, before any sub header
    // it is mapped from (Meesho_Product GST % from the file).
    if (header?.fixedKey && header.type !== 'formula' && header.fromHeaders?.length && hasValue(row?.skuCost?.[header.fixedKey])) {
      return row.skuCost[header.fixedKey];
    }
    // Mapped from other Our Headers (Template Settings › Header, the Our
    // Headers column): the first of them with a value on this row, else its
    // own sheet mapping.
    const fromList = header?.type !== 'formula' ? fromHeadersOf(header, row) : [];
    if (fromList.length && !seen.has(header.id)) {
      const inner = new Set(seen).add(header.id);
      for (const id of fromList) {
        const src = byId.get(id);
        const v = src ? read(src, row, inner) : undefined;
        if (v != null && String(v).trim() !== '') return v;
      }
    }
    if (header?.type !== 'formula' || !header.formula) return readHeaderFromRow(header, row);
    if (seen.has(header.id)) return undefined; // formulas reading each other
    const inner = new Set(seen).add(header.id);
    const scope = {};
    const kinds = {};
    for (const name of formulaRefs(header.formula, refNames)) {
      const dep = byName.get(nameKey(name));
      if (!dep) continue; // a builtin (SKU Count, Row Count…) — not a per-row value
      const v = read(dep, row, inner);
      if (v != null && String(v).trim() !== '') scope[name] = v;
      if (dep.type === 'date') kinds[name] = 'date';
    }
    const { value } = evaluateFormulaTyped(header.formula, scope, refNames, rawColumnReader(rawColumns, [row], readHeaderFromRow), { kindOf: (n) => kinds[n] });
    return value === '' || value == null ? undefined : value;
  };
  // A mapped header's value on one row AND where it came from: { from, value }
  // — `from` = the id of the first Our Header with a value (what `read` takes),
  // OWN_COLUMN for its own sheet column, null for no value.
  const sourced = (header, row) => {
    const seen = new Set([header.id]);
    for (const id of fromHeadersOf(header, row)) {
      const src = byId.get(id);
      const value = src ? read(src, row, seen) : undefined;
      if (hasValue(value)) return { from: id, value };
    }
    const value = readHeaderFromRow(header, row);
    return hasValue(value) ? { from: OWN_COLUMN, value } : { from: null, value: undefined };
  };
  // A header's value on a row never changes while these headers are the
  // template's (a Review pick, a cost, a merge each make a NEW row object),
  // yet it is asked for again and again — at every level of an Overview, by
  // every formula naming the column, by the Total row. So each row keeps the
  // values read off it (by header id), for as long as the row and this
  // template are around.
  // Within a budget: past ROW_VALUES_KEPT values (a year of rows × every
  // header read) everything kept is let go and it starts again — a month
  // (~3,000 rows × ~110 headers) fits whole.
  let memo = new WeakMap(); // row → Map(header id → value)
  let kept = 0;
  const value = (header, row) => {
    if (!row || typeof row !== 'object' || header?.id == null) return read(header, row, new Set());
    let known = memo.get(row);
    if (known?.has(header.id)) return known.get(header.id);
    const v = read(header, row, new Set());
    if (kept >= ROW_VALUES_KEPT) { memo = new WeakMap(); kept = 0; known = null; }
    if (!known) { known = new Map(); memo.set(row, known); }
    known.set(header.id, v);
    kept += 1;
    return v;
  };
  readers = { value, sourced };
  ROW_READERS.set(headers, readers);
  return readers;
}

// A Number header mapped from other Our Headers (Template Settings › Header,
// the Our Headers column) shows what the header it is mapped to shows: that
// header's own value for the same group of rows. It used to add up each
// sheet row's value of it instead — the same number for a count, but a
// Formula like a % is 100 or 0 on one order alone, so 7 returns read "700%"
// beside the 14.6% of the header it was mapped to. Every row still takes the
// FIRST of its Our Headers that has a value on it; when all of a group's rows
// take it from the same Formula header, the group shows that header's value.
// Otherwise — a Number header (adding its rows up IS its value), rows taking
// it from different ones (two marketplaces in one group) or from the
// header's own sheet column — the rows are added up, as before.
const OWN_COLUMN = 'own-column';
// (An engine value spent per marketplace — Ads Cost — takes its marketplace
// headers too: MARKETPLACE_PRIMITIVES, marketplaceHeaderLinks.js.)
const copiesAnother = (h) => h.type === 'number' && (!h.primitive || MARKETPLACE_PRIMITIVES.has(h.primitive)) && !h.fixedKey && allFromHeaders(h).length > 0;

// One group's value of a non-formula, non-primitive header into `scope` —
// or, for a mapped Number header whose rows all take it from one Formula
// header, a stand-in { ...h, copyOf } pushed onto `copies`: evalFormulaHeaders
// sets it to that header's value once that one is worked out (formulas may
// read this header in turn). `listed` = the headers this group works out, by
// id — the copy needs its source among them (dependenciesOf sees to that).
// One pass over the rows either way, like aggregateHeaderValue.
function seedGroupValue(h, groupRows, scope, readers, listed, copies) {
  if (!copiesAnother(h)) { scope[h.name] = aggregateHeaderValue(h, groupRows, readers.value); return; }
  let sum = 0;
  let count = 0;
  let one = null;
  let single = true;
  for (const r of groupRows) {
    const { from, value } = readers.sourced(h, r);
    if (from == null) continue;
    if (from === OWN_COLUMN || (one && from !== one)) single = false;
    else one = from;
    const n = parseNumberish(value);
    if (Number.isFinite(n)) { sum += n; count += 1; }
  }
  const src = single && one ? listed.get(one) : null;
  if (src?.type === 'formula' && src.formula) { copies.push({ ...h, copyOf: src.name }); return; }
  // Its rows added up its own way, like aggregateHeaderValue: a % (Product
  // GST % taken from Meesho_Product GST %) is their average — 5% on 54
  // orders is 5%, not 270%.
  scope[h.name] = count ? roundCalc(combineOf(h) === 'avg' ? sum / count : sum) : '';
}

// Which table row (tableRows' `key`) a sheet row falls in: its SKU, or the
// template's group-by header's value — exactly how computeScope groups them.
// → a `(row) => key` for that config. The dashboard opens a row's own
// transactions with it (a "+N more" cell — calculationTasks 'children').
export function tableGroupKeyOf(config) {
  const headers = config?.headers || [];
  const groupBy = headers.find((h) => h.id === config?.marketplace?.groupByHeaderId);
  if (!groupBy || groupBy.primitive === 'sku') return (r) => r.sku;
  const readValue = rowValueReader(headers);
  return (r) => String(readValue(groupBy, r) ?? '—');
}

// ── one row, several marketplaces ─────────────────────────────────────────
// A dashboard row (a SKU, an Overview node) can hold more than one
// marketplace's orders — the same SKU sold on Meesho and on Flipkart. Each
// marketplace's own header ("Meesho_Cancelled") is then worked out over
// that marketplace's orders only, and the main header ("Cancelled") is those
// added up or averaged — its Sum / Avg buttons (combineMode.js). A row's
// marketplace is the first part of the Account Name every row is tagged with
// at upload ("Meesho_<Brand>"); a marketplace header's is its link
// (marketplaceHeaderLinks.js) — named by config.marketplaces, else by the
// header's own name ("Meesho_Cancelled" under "Cancelled" is Meesho's).
// → { subKey: Map(header id → marketplace key), subsOf: Map(main header id →
// Map(marketplace key → its marketplace header's name)), split(rows) →
// [{ key, rows }] } — or null when no header is a marketplace's own (nothing
// to split for).
const MARKETPLACE_SPLITS = new WeakMap(); // headers → { marketplaces, split }
function marketplaceSplit(config) {
  const headers = config.headers;
  const cached = MARKETPLACE_SPLITS.get(headers);
  if (cached && cached.marketplaces === config.marketplaces) return cached.split;
  const byId = new Map(headers.map((h) => [h.id, h]));
  const names = new Map(); // marketplace id → name
  for (const m of config.marketplaces || []) {
    const name = String(m?.name ?? m?.marketplaceName ?? '').trim();
    if (m?.id && name) names.set(m.id, name);
  }
  const subKey = new Map();
  const subsOf = new Map();
  for (const h of headers) {
    const link = h.marketplaceLink;
    if (!link?.marketplaceId || !link.headerId) continue;
    if (!names.has(link.marketplaceId)) {
      const base = String(byId.get(link.headerId)?.name ?? '').trim();
      const own = String(h.name ?? '').trim();
      if (base && own.toLowerCase().endsWith(`_${base.toLowerCase()}`)) {
        const name = own.slice(0, own.length - base.length - 1).trim();
        if (name) names.set(link.marketplaceId, name);
      }
    }
    const name = names.get(link.marketplaceId);
    if (!name) continue;
    const key = name.toLowerCase();
    subKey.set(h.id, key);
    if (!subsOf.has(link.headerId)) subsOf.set(link.headerId, new Map());
    if (!subsOf.get(link.headerId).has(key)) subsOf.get(link.headerId).set(key, h.name);
  }
  let split = null;
  if (subKey.size) {
    const known = [...new Set([...names.values()].map((n) => n.toLowerCase()))].sort((a, b) => b.length - a.length);
    const keyOf = (r) => {
      const company = String(r?.company ?? '').trim().toLowerCase();
      if (!company) return '';
      return known.find((n) => company === n || company.startsWith(`${n}_`)) ?? company.split('_')[0];
    };
    split = {
      subKey,
      subsOf,
      keys: new Set(subKey.values()), // the marketplaces that have headers of their own
      split: (rows) => {
        const parts = new Map();
        for (const r of rows) {
          const k = keyOf(r);
          if (!parts.has(k)) parts.set(k, []);
          parts.get(k).push(r);
        }
        return [...parts].map(([key, list]) => ({ key, rows: list }));
      },
    };
  }
  MARKETPLACE_SPLITS.set(headers, { marketplaces: config.marketplaces, split });
  return split;
}

// The engine's per-SKU numbers for each marketplace's part of one group.
function partSkuRows(sr, parts, { skuCostMap }) {
  const opts = { skuCostMap: skuCostMap || {} };
  return parts.map((p) => {
    const { skuRows } = computeProfitLoss(p.rows, opts);
    return skuRows.find((x) => x.sku === sr.sku) || skuRows[0] || { sku: sr.sku };
  });
}

// rows (already filtered) → { skuRows, summary, aggregate scope, refNames }.
// `only` (neededFor — a Set of nameKeys, or null for every header) limits
// the work to those headers: the table cells, the aggregate and rowScopes
// then hold just them.
// The header list a scope works out (and its lookup by id) — the same for
// every node of an Overview, so kept per `only` set and template.
const SCOPE_LISTS = new WeakMap(); // only (or the headers themselves) → WeakMap(headers → { headers, listed })
function scopeHeaders(all, only) {
  const owner = only || all;
  let byAll = SCOPE_LISTS.get(owner);
  if (!byAll) { byAll = new WeakMap(); SCOPE_LISTS.set(owner, byAll); }
  let entry = byAll.get(all);
  if (!entry) {
    const headers = only ? all.filter((h) => only.has(nameKey(h.name))) : all;
    entry = { headers, listed: new Map(headers.map((h) => [h.id, h])) };
    byAll.set(all, entry);
  }
  return entry;
}

function computeScope(config, rows, { skuCostMap, now }, only = null) {
  const { headers, listed } = scopeHeaders(config.headers, only);
  const dated = datedHeaderNames(config.headers);
  const readers = rowReaders(config.headers);
  const readRow = readers.value; // sheet columns, formulas, other Our Headers
  // header name → 'date' | 'days', for the headers whose value is one.
  const headerKinds = {};
  const groupBy = config.headers.find((h) => h.id === config.marketplace?.groupByHeaderId);
  const groupBySku = !groupBy || groupBy.primitive === 'sku';
  const groupKey = tableGroupKeyOf(config);

  const engineRows = groupBySku
    ? rows
    : rows.map((r) => ({ ...r, sku: groupKey(r) }));

  const { summary, skuRows, rowCount, platforms } = computeProfitLoss(engineRows, {
    skuCostMap: skuCostMap || {},
    // date + platform already applied upstream; pass through anyway harmlessly
  });

  const builtins = {
    'SKU Count': skuRows.length,
    'Settled SKU Count': summary.profitLoss.count,
    'Row Count': rowCount,
  };

  const { refNames, rawColumns } = namesFor(config.headers); // every name, whatever `only` says: a formula is read against the whole list

  // Raw rows behind each SKU bucket — the same grouping computeProfitLoss
  // itself used — so a mapped (non-primitive, non-formula) header can pull
  // its actual sheet value per group below.
  const rowsBySku = new Map();
  for (const r of engineRows) {
    if (!rowsBySku.has(r.sku)) rowsBySku.set(r.sku, []);
    rowsBySku.get(r.sku).push(r);
  }

  const mps = marketplaceSplit(config);

  // One group's values: every header of `list` seeded from the group's sheet
  // rows (or the engine's numbers), then the formulas worked out. `preset`
  // ({ values, kinds, shown } by header name) = values already known — taken
  // as they are, never worked out again. `ownKey` = the one marketplace
  // every row of the group is from (marketplaceSplit), when known: another
  // marketplace's own headers are blank here (none of its orders are), and a
  // mapped main header shows this marketplace's own sub header — not the
  // first sub header with a value, where another marketplace's COUNT(…) is 0
  // (a value) on these rows too.
  const groupScope = (sr, groupRows, list = headers, listedIn = listed, preset = null, ownKey = null) => {
    const scope = { ...builtins };
    const kinds = {};
    const shown = {};
    const copies = []; // mapped Number headers showing another header's value (seedGroupValue)
    const skip = new Set(); // names set here that no formula pass may work out again
    for (const h of list) {
      if (preset && Object.hasOwn(preset.values, h.name)) {
        scope[h.name] = preset.values[h.name];
        if (preset.kinds[h.name]) kinds[h.name] = preset.kinds[h.name];
        if (preset.shown[h.name] !== undefined) shown[h.name] = preset.shown[h.name];
        skip.add(h.name);
        continue;
      }
      if (ownKey != null) {
        const k = mps.subKey.get(h.id);
        if (k !== undefined && k !== ownKey) { scope[h.name] = ''; skip.add(h.name); continue; }
        const own = copiesAnother(h) ? mps.subsOf.get(h.id)?.get(ownKey) : undefined;
        if (own !== undefined) {
          // An engine value shows this marketplace's own header — and keeps
          // the engine's value where that header has none.
          if (h.primitive && h.primitive in sr) {
            scope[h.name] = sr[h.primitive];
            copies.push({ ...h, copyOf: own, keepIfBlank: true });
          } else copies.push({ ...h, copyOf: own });
          continue;
        }
      }
      if (h.primitive && h.primitive in sr) { scope[h.name] = sr[h.primitive]; continue; }
      if (h.type === 'formula') continue; // evalFormulaHeaders fills these in below
      if (h.type === 'date') { seedDate(h, groupRows, scope, kinds, shown, readRow); continue; }
      seedGroupValue(h, groupRows, scope, readers, listedIn, copies);
    }
    const toWork = skip.size ? list.filter((h) => !skip.has(h.name)) : list;
    evalFormulaHeaders(toWork, scope, refNames, rawColumnReader(rawColumns, groupRows, readRow), kinds, now, copies);
    return { scope, kinds, shown };
  };

  // A group holding more than one marketplace's rows (marketplaceSplit):
  // each part worked out on its own, as a group of that marketplace alone —
  // only what its own marketplace headers and the mapped main headers need —
  // then every marketplace header takes its own part's value and every
  // mapped main header (Number, mapped from its sub headers) its parts'
  // values added up or averaged (combineMode.js; a blank part is left out of
  // an average). The rest — formulas over the main headers, sheet columns,
  // the engine's numbers — is then worked out over the whole group, as for
  // any group.
  const partLists = new Map(); // marketplace key → [list, listed]
  const partListOf = (key) => {
    if (!partLists.has(key)) {
      const own = headers.filter((h) => mps.subKey.get(h.id) === key);
      const need = neededFor(config.headers, own);
      const list = headers.filter((h) => copiesAnother(h) || (need ? need.has(nameKey(h.name)) : true));
      partLists.set(key, [list, new Map(list.map((h) => [h.id, h]))]);
    }
    return partLists.get(key);
  };
  const mixedGroupScope = (sr, groupRows, parts) => {
    const srs = partSkuRows(sr, parts, { skuCostMap });
    const each = parts.map((p, i) => {
      const [list, listedIn] = partListOf(p.key);
      return { key: p.key, ...groupScope(srs[i], p.rows, list, listedIn, null, mps.keys.has(p.key) ? p.key : null) };
    });
    const preset = { values: {}, kinds: {}, shown: {} };
    for (const h of headers) {
      const own = mps.subKey.get(h.id);
      if (own !== undefined) {
        const part = each.find((x) => x.key === own);
        preset.values[h.name] = part ? part.scope[h.name] ?? '' : '';
        if (part?.kinds[h.name]) preset.kinds[h.name] = part.kinds[h.name];
        if (part && part.shown[h.name] !== undefined) preset.shown[h.name] = part.shown[h.name];
      } else if (copiesAnother(h)) {
        preset.values[h.name] = combineValues(combineOf(h), each.map((x) => x.scope[h.name]));
      }
    }
    return groupScope(sr, groupRows, headers, listed, preset);
  };

  // Per-row scopes + table cells.
  const tableRows = skuRows.map((sr) => {
    const groupRows = rowsBySku.get(sr.sku) || [];
    const parts = mps ? mps.split(groupRows) : null;
    const { scope, kinds, shown } = parts && parts.length > 1
      ? mixedGroupScope(sr, groupRows, parts)
      : groupScope(sr, groupRows, headers, listed, null, parts?.length === 1 && mps.keys.has(parts[0].key) ? parts[0].key : null);
    const cells = {};
    for (const h of headers) {
      const raw = scope[h.name];
      cells[h.id] = { raw, display: cellDisplay(h, raw, kinds, shown, dated) };
      if (kinds[h.name] && !headerKinds[h.name]) headerKinds[h.name] = kinds[h.name];
    }
    perOrderCells(headers, cells, scope, groupRows, { readRow, refNames, rawColumns, kinds, dated, now });
    return { key: sr.sku, company: companyLabel(sr.companies), cells };
  });

  // Aggregate scope: Σ of each header's numeric raw, plus the builtins. A
  // date can't be added up, and neither can a wait in days — across the
  // rows a date is the earliest and a day count the longest.
  const aggregate = { ...builtins };
  const noData = new Set(); // header names no row had a value for
  for (const h of headers) {
    const kind = headerKinds[h.name];
    if (kind) {
      let best = null;
      for (const r of tableRows) {
        const raw = r.cells[h.id]?.raw;
        if (typeof raw !== 'number' || !Number.isFinite(raw)) continue;
        if (best == null || (kind === 'date' ? raw < best : raw > best)) best = raw;
      }
      aggregate[h.name] = best ?? '';
      continue;
    }
    let sum = 0;
    let seen = false;
    let real = false; // an actual value, not a blank counted as 0
    let count = 0; // rows with an actual value — what an Avg header divides by
    const texts = new Set(); // values that aren't numbers — a SKU a formula passed through
    for (const r of tableRows) {
      const raw = cellTotal(r.cells[h.id]); // a cost shown per order adds up its orders' total
      const n = typeof raw === 'number' ? raw : Number(raw);
      if (Number.isFinite(n)) { sum += n; seen = true; if (raw !== '' && raw != null) { real = true; count += 1; } }
      else if (typeof raw === 'string' && raw.trim() !== '' && raw !== '#CYCLE') texts.add(raw);
    }
    // A header set to Avg (combineMode.js) is the average of the rows.
    if (count && combineOf(h) === 'avg') sum /= count;
    // A column of text (no real number anywhere) shows its text, the way a
    // text header's group does — not a Σ of 0.
    if (!real && texts.size) {
      aggregate[h.name] = joinDistinct([...texts]);
      continue;
    }
    // A date formula no row could answer (every date blank) has no total either.
    aggregate[h.name] = !real && dated.has(h.name.trim().toLowerCase()) ? '' : seen ? roundCalc(sum) : 0;
    // No row had a value at all: 0 for the formulas / cards that add it up,
    // but a table shows "-" for it, not a 0 that was never there.
    if (!real) noData.add(h.name);
  }

  // One flat { [headerName]: value } scope per table row (post per-row formula
  // evaluation) — what a title card's SUM([Header]) / COUNT([Header]) reduce
  // over for a computed header (an engine metric, a formula); a raw sheet
  // column is read off the sheet rows themselves (see resolveTemplate).
  const rowScopes = tableRows.map((r) => Object.fromEntries(headers.map((h) => [h.name, cellTotal(r.cells[h.id])])));

  return { summary, skuRows, tableRows, aggregate, noData, rowScopes, refNames, rowCount, platforms, headerKinds };
}

// One Overview node's cells for its aggregated (non-level) headers. Text /
// alphanumeric / date mapped headers aren't summable — read straight off
// the node's raw rows (same helpers the main table uses) instead of the
// numeric-only aggregate Σ, which would otherwise collapse them to 0. The
// engine pass is skipped entirely when there's nothing numeric to show —
// and when it runs, it works out only what those headers need (`only` —
// neededFor of the ones that aren't read off the rows).
const isText = (h) => h.type === 'text' || h.type === 'alphanumeric';
const readOffRows = (h) => isText(h) || h.type === 'date';
function overviewCells(config, headers, groupRows, opts, only = null) {
  const scope = headers.some((h) => !readOffRows(h)) ? computeScope(config, groupRows, opts, only) : null;
  const dated = datedHeaderNames(config.headers);
  const readRow = rowValueReader(config.headers); // sheet columns, formulas, other Our Headers
  const cells = {};
  for (const h of headers) {
    if (h.type === 'date') { cells[h.id] = dateGroupValue(groupRows.map((r) => readRow(h, r))); continue; }
    const raw = isText(h) ? aggregateHeaderValue(h, groupRows, readRow) : scope.noData.has(h.name) ? '' : scope.aggregate[h.name];
    cells[h.id] = { raw, display: cellDisplay(h, raw, scope?.headerKinds || {}, {}, dated) };
    // A cost of one order (perOrderCells): the node per order — its rows'
    // per-order values weighed by their orders — with the total kept for a
    // node that opens into its orders.
    if (scope && isOrderCost(h)) {
      let orders = 0;
      let money = 0;
      for (const r of scope.tableRows) {
        const c = r.cells[h.id];
        const n = c?.orders || 0;
        const v = typeof c?.raw === 'number' ? c.raw : Number(c?.raw);
        if (n && c.raw !== '' && Number.isFinite(v)) { orders += n; money += v * n; }
      }
      if (orders > 1) {
        const per = roundCalc(money / orders);
        cells[h.id] = { raw: per, display: cellDisplay(h, per, scope.headerKinds || {}, {}, dated), total: raw, totalDisplay: cells[h.id].display, orders };
      } else cells[h.id].orders = orders;
    }
  }
  const companies = [...new Set(groupRows.map((r) => r.company).filter(Boolean))];
  return { cells, company: companyLabel(companies) };
}

// An Overview's last level: the unique items a group of sheet rows holds —
// the normal tabs' row identity (rowIdentity.js): Account Name + SKU + Size,
// plus the Transaction-Id (else Order-Id) only when the overview SHOWS that
// column (as a level or a column) — `keyIds` 'txn' / 'order', exactly like a
// normal tab's rowKeyIds. A tab showing neither has one row per Account +
// SKU + Size, its orders added up. `ownIds` = the line's own id columns the
// overview shows (overviewSplits — "Site Id"): each of their values is an
// item too, so a Transaction-Id level with a Site Id column has one row per
// Transaction-Id + Site Id. → [{ id, label, rows }] for buildOverviewTree
// `splitRows`. One item → [it] (the row stays as it is).
const OWN_SEP = '\u0003';
function uniqueItemsOf(headers, groupRows, path = [], keyIds = [], { skuShown = true, sizeShown = true, orderColumn = false, txnColumn = false, ownIds = [] } = {}) {
  const orderIdHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null;
  const txnHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  const readRow = rowValueReader(headers);
  const sizeOf = sizeReader(headers.find((h) => h.fixedKey === SIZE_KEY) || null, readRow);
  const idOf = (h, r, fallback) => {
    const v = h ? readHeaderFromRow(h, r) : null;
    return v != null && String(v).trim() !== '' ? v : fallback;
  };
  const groups = new Map(); // identity key → { id, rows }
  const useTxn = keyIds.includes('txn');
  const useOrder = keyIds.includes('order');
  groupRows.forEach((r) => {
    // SKU / Size not shown on this overview → they don't tell items apart.
    const order = useOrder ? idOf(orderIdHeader, r, r.orderId || r.meta?.Order_ID || r.meta?.Sub_Order_ID) : null;
    const txn = useTxn ? idOf(txnHeader, r, r.settlementId || r.meta?.Transaction_ID || r.meta?.Settlement_ID) : null;
    const id = rowIdentity(skuShown ? r : { ...r, sku: '' }, {
      orderId: order,
      transactionId: txn,
      size: sizeShown ? sizeOf(r) : '',
      own: '', // no id shown → it joins its Account + SKU + Size
      both: useTxn && useOrder, // both shown → both tell it apart (a NEFT ID is many orders)
    });
    // A line's own id column (Site Id) tells items apart too — its value is
    // never put in a label: its column says it.
    const own = ownIds.map((h) => skuText(readRow(h, r)));
    const key = own.length ? [id.key, ...own.map((v) => v.toLowerCase())].join(OWN_SEP) : id.key;
    // The ids a label may name: not one with a column of its own on this
    // overview (Order-Id beside a Transaction-Id level) — the column says it.
    if (!groups.has(key)) groups.set(key, { id, key, own, rows: [], named: [txnColumn ? '' : txn, orderColumn ? '' : order] });
    groups.get(key).rows.push(r);
  });
  // Each item's label: only the parts that differ between these items
  // (SKU, Size, Transaction / Order id) — one that is the same for all of
  // them, or already shown by the hierarchy above, is left out. The Account
  // Name is never put in a label: it only shows when it is one of the
  // overview's own levels. Nothing left → the level's own value.
  const shown = new Set(path.map((v) => String(v).trim().toLowerCase()));
  const norm = (v) => String(v ?? '').trim();
  // "NEFT · Order": the NEFT ID a level above already shows (a Transaction-Id
  // level) comes off, and so does a non-order line's own made-up id
  // (nonOrderRows.js "NONORDER:…") — it means nothing to anyone.
  const refLabel = (ids) => ids.map(norm)
    .filter((p) => p && !shown.has(p.toLowerCase()) && !p.startsWith(NON_ORDER_PREFIX)).join(' · ');
  const list = [...groups.values()].map(({ id, key, own, rows, named }) => ({ id, key, own, rows, parts: [id.sku, id.size, id.ref.startsWith('r:') ? '' : refLabel(named)].map(norm) }));
  // Rows named alike (their id is in its own column) still sort by that id.
  const byKey = new Map(list.map((x) => [x.key, x]));
  const varies = [0, 1, 2].map((i) => new Set(list.map((x) => x.parts[i].toLowerCase())).size > 1);
  const levelValueText = String(path[path.length - 1] ?? '').trim();
  const byOwn = (a, b) => a.own.reduce((c, v, i) => c || compareCellValues(v, b.own[i]), 0);
  return list
    .map(({ id, key, rows, parts }) => {
      const label = parts.filter((v, i) => v && varies[i] && !shown.has(v.toLowerCase())).join(' · ');
      return { id: key, label: label || levelValueText || `Row ${id.refText}`, rows };
    })
    .sort((a, b) => {
      const x = byKey.get(a.id);
      const y = byKey.get(b.id);
      return compareCellValues(a.label, b.label) || compareCellValues(x.id.refText, y.id.refText) || byOwn(x, y);
    });
}

// Where an Overview's uniqueness fields that are NOT levels split its rows —
// buildOverviewTree `splitsAt` ([depth] → [{ of, show }]). The hierarchy is
// Account Name → SKU → Size → Transaction / Order Id (rowIdentity.js):
//  - Account Name not a level → Level 1 is split per account (never named).
//  - SKU / Size not a level → split at the nearest coarser level of the
//    hierarchy that IS a level (Size under an SKU level → one SKU dropdown
//    per size), else the nearest finer one (SKU and Size under an Order Id
//    level → one order per SKU + Size). Account Name never takes them —
//    an account isn't split into sizes. No such level → the last level's
//    plain item rows split them (uniqueItemsOf).
//  - Transaction / Order Id not a level → the last level's plain item rows,
//    when the overview shows that column (uniqueItemsOf `keyIds`).
//  - A line's own id column ("Site Id" — isOwnIdHeader) → the same: the
//    last level's plain item rows, one per id (`ownIds`).
// `show` = the field's own column isn't shown, so the node's label names it.
const RANK = { account: 1, sku: 2, size: 3, id: 4 };
const SKU_SAMPLE = 300;
// Does this header hold the row's SKU? The built-in Sku Name header (or a
// formula copy of it) — or any header of the user's own (an "SKU ID" mapped
// to the sheet's SKU column) whose values ARE the rows' SKUs: 90% of a
// sample of rows that have both. Fixed headers (Master SKU…) never.
function holdsSku(h, headers, rows, readRow) {
  if (isSkuHeader(h, headers)) return true;
  if (h.fixedKey || h.id === RESERVED_HEADER_IDS.orderId || h.id === RESERVED_HEADER_IDS.transactionId) return false;
  // A date, an amount, a count or a % isn't a SKU — no need to read the rows.
  if (h.type === 'date' || ((h.type === 'number' || h.type === 'formula') && ['money', 'int', 'pct'].includes(h.format))) return false;
  let both = 0;
  let same = 0;
  const step = Math.max(1, Math.floor(rows.length / SKU_SAMPLE));
  for (let i = 0; i < rows.length; i += step) {
    const sku = skuText(rows[i].sku).toLowerCase();
    const v = skuText(readRow(h, rows[i])).toLowerCase();
    if (!sku || sku === '—' || !v) continue;
    both += 1;
    if (v === sku) same += 1;
  }
  return both > 0 && same / both >= 0.9;
}
// A line's own id — a Text header whose name ends in "Id" / "ID" ("Site Id":
// an Ads line's Campaign ID, a Storage_Recall line's Listing ID…). Shown as a
// column (not a level), it splits rows like an Order-Id column does: one row
// per id, never "id1, id2, id3" in one cell. The dashboard's own ids keep
// their own rules — a SKU ("SKU ID", "Flipkart_SKU ID": skuShown),
// Order-Id / Transaction-Id (keyIds) and a marketplace's copy of one
// ("Meesho_Order-Id": a Meesho tab by SKU stays one row per SKU) — and so do
// the fixed headers.
const ID_NAME = /(?:^|[^a-z0-9])id$/i; // "Site Id", "Order-Id", "UPI ID" — not "Paid"
const CAMEL_ID = /[a-z]Id$/; // "SiteId"
const isBuiltInId = (h, headers) => !!h.fixedKey
  || h.id === RESERVED_HEADER_IDS.orderId || h.id === RESERVED_HEADER_IDS.transactionId
  || holdsSkus(h) || isSkuHeader(h, headers);
export function isOwnIdHeader(h, headers = []) {
  if (!h || (h.type !== 'text' && h.type !== 'alphanumeric')) return false;
  const name = String(h.name ?? '').trim();
  if (!ID_NAME.test(name) && !CAMEL_ID.test(name)) return false;
  const baseId = h.marketplaceLink?.headerId;
  const base = baseId ? headers.find((x) => x.id === baseId) : null;
  return !isBuiltInId(h, headers) && !(base && isBuiltInId(base, headers));
}
function overviewSplits(levels, headers, shownHeaders, readRow, rows) {
  const skuIds = new Set();
  const rankOf = (h) => {
    if (h.fixedKey === ACCOUNT_NAME_KEY) return RANK.account;
    if (skuIds.has(h.id)) return RANK.sku;
    if (h.fixedKey === SIZE_KEY) return RANK.size;
    if (h.id === RESERVED_HEADER_IDS.orderId || h.id === RESERVED_HEADER_IDS.transactionId) return RANK.id;
    return 0;
  };
  for (const h of [...levels, ...shownHeaders]) {
    if (!skuIds.has(h.id) && holdsSku(h, headers, rows, readRow)) skuIds.add(h.id);
  }
  const ranks = levels.map(rankOf);
  const isLevel = (rank) => ranks.includes(rank);
  const anchorOf = (rank) => {
    let at = -1;
    ranks.forEach((r, i) => { if (r >= RANK.sku && r < rank) at = i; }); // deepest coarser
    if (at < 0) at = ranks.findIndex((r) => r > rank); // else the shallowest finer
    return at;
  };
  const shownRanks = new Set(shownHeaders.map(rankOf));
  // SKU / Size split rows ONLY when the overview shows them (a level or a
  // column). Not picked → never split by them: one row per level value,
  // every SKU / size in it added up — no "TXN · SKU" rows.
  const skuShown = isLevel(RANK.sku) || shownRanks.has(RANK.sku);
  const sizeShown = isLevel(RANK.size) || shownRanks.has(RANK.size);
  const splitsAt = levels.map(() => []);
  const add = (depth, splitter) => { if (depth >= 0) splitsAt[depth].push(splitter); };
  if (!isLevel(RANK.account)) {
    add(0, { field: 'account', show: false, of: (r) => ({ id: skuText(r.company).toLowerCase(), label: skuText(r.company) }) });
  }
  if (!isLevel(RANK.sku) && skuShown) {
    add(anchorOf(RANK.sku), { field: 'sku', show: false, of: (r) => ({ id: skuText(r.sku).toLowerCase(), label: skuText(r.sku) }) });
  }
  if (!isLevel(RANK.size) && sizeShown) {
    const sizeOf = sizeReader(headers.find((h) => h.fixedKey === SIZE_KEY) || null, readRow);
    add(anchorOf(RANK.size), { field: 'size', show: false, of: (r) => ({ id: sizeMatchKey(sizeOf(r)), label: sizeText(sizeOf(r)) }) });
  }
  // The line's own id columns (not levels — `shownHeaders` holds none).
  const ownIds = shownHeaders.filter((h) => !skuIds.has(h.id) && isOwnIdHeader(h, headers));
  return { splitsAt, skuShown, sizeShown, ownIds };
}

// The distinct orders in a group of sheet rows → [{ orderId, txnId }] (txnId
// '' where none is mapped / present) — what a Review picked on an Overview
// node is set on (DashboardWorkspace onReviewManyChange). [] without an
// Order-Id header.
function transactionsOf(headers, groupRows) {
  const orderIdHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId);
  if (!orderIdHeader) return [];
  const transactionIdHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  const text = (v) => (v == null ? '' : String(v).trim());
  const seen = new Map();
  for (const r of groupRows) {
    const orderId = text(readHeaderFromRow(orderIdHeader, r));
    if (!orderId) continue;
    const txnId = transactionIdHeader ? text(readHeaderFromRow(transactionIdHeader, r)) : '';
    seen.set(`${orderId}\u0000${txnId}`, { orderId, txnId });
  }
  return [...seen.values()];
}

// ── main ──────────────────────────────────────────────────────────────────
export function resolveTemplate(config, opts = {}) {
  const {
    canonicalRows = [],
    skuCostMap = {},
    dateFrom = null,
    dateTo = null,
    platform = 'all',
    company = 'all',
    dateBasis = DATE_BASIS.settlement, // Settlement / Order Date Wise (rowDateReader)
    overviewHeaderIds = null,
    now = Date.now(), // "today" for TODAY() in formulas
    // false = graphs and Overview tabs work out every header instead of only
    // what they show (neededFor). Same result either way — there for the
    // tests that prove exactly that.
    narrow = true,
    // false = the caller doesn't show this per-SKU table (a normal tab shows
    // resolveTransactionRows' rows instead, an Overview its tree): only what
    // the Title Cards and pie Graphs read is worked out for it — the table
    // comes back with just those cells. Working out every header for a table
    // that was thrown away was most of a normal tab's time.
    tableRows: wantTable = true,
  } = opts;

  const headers = Array.isArray(config?.headers) ? config.headers : [];

  const inRange = (iso) => {
    if (!iso) return true;
    if (dateFrom && iso < dateFrom) return false;
    if (dateTo && iso > dateTo) return false;
    return true;
  };
  // Company is the "MarketPlace_Brand" combo tagged onto every row at upload
  // time (the brand picked in the toolbar) — not extracted from the sheet, so
  // no header lookup here. Low Settlement Order-Id is judged over every
  // row of an order first (lowSettlement.js), whatever the filters leave.
  const dateOf = rowDateReader(headers, dateBasis);
  const filtered = withLowSettlement(config, canonicalRows, rowValueReader(headers)).filter((r) => {
    if (platform !== 'all' && r.platform !== platform) return false;
    if (!inRange(dateOf(r))) return false;
    if (!companyMatches(company, r)) return false;
    return true;
  });

  const base = computeScope(config, filtered, { skuCostMap, now }, wantTable ? null : cardNeeds(config, headers));

  // Title cards (aggregate context) — SUM([Header]) / COUNT([Header]) reduce
  // a raw sheet column over every filtered sheet row (so a card's
  // COUNT([Status], "Delivered") is the delivered orders, the same total the
  // table's own count column adds up to), and a computed header over
  // base.rowScopes (every row currently in the filtered/grouped table).
  const sheetColumn = rawColumnReader(namesFor(headers).rawColumns, filtered, rowValueReader(headers));
  const cardRows = (name) => sheetColumn(name) ?? base.rowScopes.map((r) => r[name]);
  const titleCardValues = {};
  for (const card of config?.titleCards || []) {
    const typed = { kindOf: (name) => base.headerKinds[name], now };
    const main = evaluateValueBlockTyped(card.mainValue, base.aggregate, base.refNames, cardRows, typed);
    const sub = evaluateValueBlockTyped(card.subValue, base.aggregate, base.refNames, cardRows, typed);
    titleCardValues[card.id] = {
      main: { raw: main.value, display: fmtTyped(main.value, main.kind, card.mainValue?.format) },
      sub: { raw: sub.value, display: fmtTyped(sub.value, sub.kind, card.subValue?.format) },
    };
  }

  // Graphs — a chart type + the "Graph Header" list it plots (Graph Design and
  // Graph Data are one entity now). Pie: one slice per header, its aggregate
  // Σ. Line/bar/area: one series per header, auto-split over a time bucket —
  // the same idea as picking columns in the Header section.
  const graphSeries = {};
  for (const g of config?.graphs || []) {
    const chartType = g.chartType || 'line';
    const gHeaders = (g.headerIds || []).map((id) => headers.find((h) => h.id === id)).filter(Boolean);
    if (chartType === 'pie') {
      graphSeries[g.id] = {
        name: g.name,
        description: g.description || '',
        chartType,
        series: gHeaders.map((h) => ({ title: h.name, value: Number(base.aggregate[h.name]) || 0 })),
      };
    } else {
      const unit = g.timeUnit || 'day';
      const buckets = new Map();
      for (const r of filtered) {
        const t = truncDate(r.orderDate, unit);
        if (!t) continue;
        if (!buckets.has(t)) buckets.set(t, []);
        buckets.get(t).push(r);
      }
      const bucketKeys = [...buckets.keys()].sort();
      const only = narrow ? neededFor(headers, gHeaders) : null;
      const bucketScopes = bucketKeys.map((t) => computeScope(config, buckets.get(t), { skuCostMap, now }, only));
      graphSeries[g.id] = {
        name: g.name,
        description: g.description || '',
        chartType,
        series: gHeaders.map((h) => ({
          title: h.name,
          points: bucketKeys.map((t, i) => ({ t, value: Number(bucketScopes[i].aggregate[h.name]) || 0 })),
        })),
      };
    }
  }

  // Overview tabs — each a pivot on its own "unique value hierarchy"
  // (Level 1 → Level N, see lib/profitLoss/overviewTree.js): every node is
  // one distinct value at its level, nested under its parent's value, and
  // every other selected header aggregates (Σ, via the same computeScope)
  // over exactly that node's rows. SUM([Header]) / COUNT([Header]) inside
  // an overview header's own formula reduce over those rows too. Which
  // headers a tab's nodes carry is its own picks (ov.headerIds) unless the
  // caller names others in `overviewHeaderIds[ov.id]` — the dashboard's
  // My Details ticks; cells are only ever built for the ones shown.
  const overviews = {};
  const readLevel = rowValueReader(headers);
  const txnHeaderOf = headers.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  for (const ov of config?.overviewTabs || []) {
    const picked = overviewLevelIds(ov).map((id) => headers.find((h) => h.id === id)).filter(Boolean);
    const shownIds = Array.isArray(overviewHeaderIds?.[ov.id]) ? overviewHeaderIds[ov.id] : ov.headerIds || [];
    // Exactly the levels created for this overview (Template Settings ›
    // Overview Tab) — nothing is added under them automatically.
    const levels = picked;
    const levelIds = new Set(levels.map((h) => h.id));
    const entry = {
      name: ov.name,
      fixedHeader: levels[0] || null,
      levels,
      autoLevelIds: levels.slice(picked.length).map((h) => h.id), // the ones added here, not picked
      headers: [],
      rows: [],
      tree: [],
      flatRows: [],
    };
    if (levels.length) {
      entry.headers = shownIds
        .filter((id) => !levelIds.has(id))
        .map((id) => headers.find((h) => h.id === id))
        .filter(Boolean);
      // Shown or hidden is only what's on screen: the headers the table's own
      // steps read besides its columns — TOTAL() from the Total row, a mapped
      // column following its sub header, a Contribution's base (totalRefs.js
      // tableStepHeaders) — get values on every node too, just no column.
      entry.hiddenHeaders = tableStepHeaders(headers, entry.headers);
      const worked = entry.hiddenHeaders.length ? [...entry.headers, ...entry.hiddenHeaders] : entry.headers;
      const only = narrow ? neededFor(headers, worked.filter((h) => !readOffRows(h))) : null;
      // A Review / Reason column shown → each node also lists its orders
      // (`txns`), so a Yes / No picked on the node can be set on all of them.
      const reviewShown = entry.headers.some(isReviewField);
      // Which order ids split the last level: only the ones this overview
      // shows (a level or a column) — never a hidden one.
      const visibleIds = new Set([...levels, ...entry.headers].map((h) => h.id));
      const keyIds = [
        visibleIds.has(RESERVED_HEADER_IDS.transactionId) && 'txn',
        visibleIds.has(RESERVED_HEADER_IDS.orderId) && 'order',
      ].filter(Boolean);
      // An id that is a column here (not a level) isn't repeated in the
      // row's name: a Transaction-Id level with an Order-Id column names
      // each row by its Transaction-Id only.
      const isColumn = (id) => entry.headers.some((h) => h.id === id) && !levels.some((h) => h.id === id);
      const idColumns = { orderColumn: isColumn(RESERVED_HEADER_IDS.orderId), txnColumn: isColumn(RESERVED_HEADER_IDS.transactionId) };
      // The rows the table leaves out (overviewHiddenBy) — its Total row,
      // added up from the tree, leaves them out too.
      const hiddenBy = overviewHiddenBy(ov, headers, readLevel, filtered);
      const ovRows = filtered.filter((r) => !hiddenBy(r));
      const split = overviewSplits(levels, headers, entry.headers, readLevel, ovRows);
      const rowsBehind = new Map(); // a node's cells → its sheet rows
      entry.tree = buildOverviewTree({
        levels,
        rows: ovRows,
        readValue: readLevel,
        cellsFor: (groupRows) => {
          const out = overviewCells(config, worked, groupRows, { skuCostMap, now }, only);
          rowsBehind.set(out.cells, groupRows);
          if (reviewShown) out.txns = transactionsOf(headers, groupRows);
          if (lacksTxn(groupRows, txnHeaderOf)) out.noTxn = true; // its Order Id shows grey-blue (text-no-txn)
          return out;
        },
        // The last level: one plain row per unique item, never merged.
        splitRows: (groupRows, path) => uniqueItemsOf(headers, groupRows, path, keyIds, { ...split, ...idColumns }),
        // Account / SKU / Size that aren't levels split the level they
        // belong to (Size under an SKU level → one SKU row per size) — SKU
        // and Size only when the overview shows them.
        splitsAt: split.splitsAt,
      });
      if (txnHeaderOf) entry.tree = withoutBlankChildren(entry.tree, txnHeaderOf.id);
      noteSharedOrders(headers, worked, entry.tree.map((n) => ({ cells: n.cells, rows: rowsBehind.get(n.cells) || [] })), readLevel);
      entry.rows = entry.tree; // Level-1 nodes — same { key, company, cells } row shape as before
      entry.flatRows = flattenTree(entry.tree);
    }
    overviews[ov.id] = entry;
  }

  return {
    headers,
    tableRows: base.tableRows,
    titleCardValues,
    graphSeries,
    overviews,
    aggregate: base.aggregate,
    rowCount: base.rowCount,
    platforms: base.platforms,
    companyOptions: [...new Set(canonicalRows.map((r) => r.company).filter(Boolean))].sort(),
  };
}

// A node whose only children are blank on header `id` (an unpaid order's
// "(No Transaction-Id)" line) shows no children — they'd say nothing new.
function withoutBlankChildren(nodes, id) {
  return nodes.map((n) => {
    if (!n.children.length) return n;
    if (n.children.every((c) => c.headerId === id && c.path[c.path.length - 1] === BLANK_VALUE)) return { ...n, children: [] };
    return { ...n, children: withoutBlankChildren(n.children, id) };
  });
}

// A single primitive-bound header's value for one transaction group's own
// (usually one, occasionally several) computeProfitLoss skuRows — summed
// across them for a numeric metric (still correct when there's only one),
// distinct-value-joined for `sku` itself the same way aggregateHeaderValue
// already does for any other text field.
function primitiveFromSkuRows(skuRows, key) {
  if (!skuRows.length) return undefined;
  if (key === 'sku') return joinDistinct(skuRows.map((s) => s.sku)) || undefined;
  const nums = skuRows.map((s) => s[key]).filter((v) => typeof v === 'number');
  if (nums.length) return roundCalc(nums.reduce((a, b) => a + b, 0));
  return skuRows[0]?.[key];
}

// Orders on more than one row of a table are noted on those rows' cells, so
// its Total row counts each once — like the Title Cards (sharedOrders.js).
function noteSharedOrders(headers, shown, list, readRow) {
  const { refNames, rawColumns } = namesFor(headers);
  markSharedOrders(list, {
    headers, shown, readRow, refNames,
    orderIdHeader: headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null,
    columnsOf: (rows) => rawColumnReader(rawColumns, rows, readRow),
  });
}

// The RAW, per-transaction counterpart to resolveTemplate's tableRows (which
// is grouped by SKU, for the Total Order/Profit-Loss/COGS math). Here, one
// row is exactly one Order Id (+ Transaction Id when mapped) — the same
// identity DashboardWorkspace's own upload de-dupe/merge already treats as
// "one distinct thing" (an Order Id with no Transaction Id to confirm it is
// never merged with another row, so it always gets its own line here too).
// Every header still means the same thing it does on the main table —
// primitive-bound ones are recomputed via computeProfitLoss scoped to just
// this transaction's own rows (usually one SKU), not summed across the
// whole SKU history — reusing the exact same engine, just grouped
// differently. Requires the Order Id header to be mapped; returns no rows
// otherwise (nothing to key transactions by).
//
// `everyRow: true` — the normal tabs' tables: one row per unique item, SKU +
// Size + (Transaction Id, else Order Id, else the sheet row itself) —
// rowIdentity.js. A different SKU, size or transaction is never merged; no
// Order Id needed. Each row keeps its `sku` and `size` (the price boxes go
// by both).
export function resolveTransactionRows(config, opts = {}) {
  const {
    canonicalRows = [],
    skuCostMap = {},
    dateFrom = null,
    dateTo = null,
    platform = 'all',
    company = 'all',
    dateBasis = DATE_BASIS.settlement, // Settlement / Order Date Wise (rowDateReader)
    now = Date.now(),
    everyRow = false,
    // everyRow: which id columns the tab shows — 'txn' / 'order' (null =
    // all of them, then the row itself). Rows are keyed on SKU + Size + the
    // first of those the row has a value for; a tab showing none has one row
    // per SKU + Size.
    rowKeyIds = null,
    // The header ids the table shows (its columns, and what its Total row
    // formulas read): only those — and what they read — are worked out on
    // each row (tableNeeds). null = every header (the Transactions view, an
    // export). A normal tab worked out all ~300 headers for its 9 columns.
    tableHeaderIds = null,
  } = opts;

  const headers = Array.isArray(config?.headers) ? config.headers : [];
  const needed = tableNeeds(headers, tableHeaderIds);
  const work = needed ? headers.filter((h) => needed.has(nameKey(h.name))) : headers; // the headers worked out per row
  const dated = datedHeaderNames(headers);
  const orderIdHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null;
  const transactionIdHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  if (!orderIdHeader && !everyRow) return { headers, rows: [], rowCount: 0 };

  const inRange = (iso) => {
    if (!iso) return true;
    if (dateFrom && iso < dateFrom) return false;
    if (dateTo && iso > dateTo) return false;
    return true;
  };
  const dateOf = rowDateReader(headers, dateBasis);
  const filtered = withLowSettlement(config, canonicalRows, rowValueReader(headers)).filter((r) => {
    if (platform !== 'all' && r.platform !== platform) return false;
    if (!inRange(dateOf(r))) return false;
    if (!companyMatches(company, r)) return false;
    return true;
  });

  const { refNames, rawColumns } = namesFor(headers);
  const readers = rowReaders(headers);
  const readRow = readers.value;
  const listed = new Map(headers.map((h) => [h.id, h]));
  // The normal tabs' rows: one per SKU + Size + (Transaction Id → Order Id
  // → the row itself) — rowIdentity.js. Lines of one item (the same SKU and
  // size on the same transaction) add up into one row; any other SKU, size
  // or transaction is a row of its own.
  const sizeHeader = everyRow ? headers.find((h) => h.fixedKey === SIZE_KEY) || null : null;
  const sizeOf = sizeReader(sizeHeader, readRow);
  const idOf = (h, r, fallback) => {
    const v = h ? readHeaderFromRow(h, r) : null;
    return v != null && String(v).trim() !== '' ? v : fallback;
  };
  const identities = new Map(); // key → { sku, size }
  const groups = new Map(); // key -> rows[]
  for (const [i, r] of filtered.entries()) {
    let key;
    if (everyRow) {
      const useTxn = !rowKeyIds || rowKeyIds.includes('txn');
      const useOrder = !rowKeyIds || rowKeyIds.includes('order');
      const id = rowIdentity(r, {
        orderId: useOrder ? idOf(orderIdHeader, r, r.orderId || r.meta?.Order_ID || r.meta?.Sub_Order_ID) : null,
        transactionId: useTxn ? idOf(transactionIdHeader, r, r.settlementId || r.meta?.Transaction_ID || r.meta?.Settlement_ID) : null,
        size: sizeOf(r),
        // No id to tell it apart: by default it is only itself; on a tab
        // that shows no id column it joins its SKU + Size.
        own: rowKeyIds ? '' : r.rowId != null && String(r.rowId) !== '' ? r.rowId : `#${i}`,
        // Both ids in use → both tell it apart: a Transaction Id many orders
        // share (Flipkart's NEFT ID) no longer adds their orders into one row.
        both: useTxn && useOrder,
      });
      key = id.key; // Account Name + SKU + Size + the shown ids (rowIdentity.js)
      if (!identities.has(key)) identities.set(key, id);
    } else {
      key = transactionKeyFor(r, orderIdHeader, transactionIdHeader);
    }
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }

  const rows = [...groups.entries()].map(([key, groupRows]) => {
    const { summary, skuRows } = computeProfitLoss(groupRows, { skuCostMap: skuCostMap || {} });
    const builtins = {
      'SKU Count': skuRows.length,
      'Settled SKU Count': summary.profitLoss.count,
      'Row Count': groupRows.length,
    };
    const scope = { ...builtins };
    const kinds = {};
    const shown = {};
    const copies = []; // mapped Number headers showing another header's value (seedGroupValue)
    for (const h of work) {
      if (h.primitive) { scope[h.name] = primitiveFromSkuRows(skuRows, h.primitive); continue; }
      if (h.type === 'formula') continue;
      if (h.type === 'date') { seedDate(h, groupRows, scope, kinds, shown, readRow); continue; }
      seedGroupValue(h, groupRows, scope, readers, listed, copies);
    }
    evalFormulaHeaders(work, scope, refNames, rawColumnReader(rawColumns, groupRows, readRow), kinds, now, copies);
    const cells = {};
    for (const h of work) {
      const raw = scope[h.name];
      cells[h.id] = { raw, display: cellDisplay(h, raw, kinds, shown, dated) };
    }
    perOrderCells(work, cells, scope, groupRows, { readRow, refNames, rawColumns, kinds, dated, now });
    const companies = [...new Set(groupRows.map((r) => r.company).filter(Boolean))];
    // No Transaction Id on any of its rows → its Order Id shows grey-blue (text-no-txn).
    const flags = lacksTxn(groupRows, transactionIdHeader) ? { noTxn: true } : {};
    return everyRow
      ? { key, sku: groupRows[0]?.sku ?? null, size: identities.get(key)?.size || '', company: companyLabel(companies), cells, ...flags }
      : { key, company: companyLabel(companies), cells, ...flags };
  });

  if (everyRow) noteSharedOrders(headers, work, rows.map((r) => ({ cells: r.cells, rows: groups.get(r.key) })), readRow);

  // The normal tabs' rows come out in the uniqueness hierarchy's order —
  // Account Name → SKU → Size (S before M before L) → Transaction / Order —
  // what a download shows, and what the table starts from.
  if (everyRow) {
    const parts = (r) => {
      const id = identities.get(r.key);
      return [r.company, r.sku, r.size, id?.ref || ''];
    };
    rows.sort((a, b) => {
      const x = parts(a);
      const y = parts(b);
      for (let i = 0; i < x.length; i += 1) {
        const c = compareCellValues(x[i], y[i]);
        if (c) return c;
      }
      return 0;
    });
  }

  return { headers, rows, rowCount: filtered.length };
}
