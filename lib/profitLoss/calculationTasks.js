import { mergeUploadsAcrossSlots } from './mergeRows';
import { readHeaderFromRow, resolveTemplate, resolveTransactionRows, rowValueReader, tableGroupKeyOf } from './resolveTemplate';
import { txnByDateHeaders, withTxnByPaymentDate } from './txnByPaymentDate';
import { STATUS, classifyStatus, normHeader, parseNumberish } from '@/data/platforms/canonical';
import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { SIZE_KEY, sizeReader } from './rowIdentity';
import { costsOncePerOrder, withSkuCosts, withSkuGst, withoutCameBackCosts, unitCostMap } from './skuCosts';
import { packRows } from './packedRows';
import { summarizeMissingCosts } from './missingCosts';
import { rowsOfMarketplace, tabMarketplace } from './tabMarketplace';
import { rulesCheck, withCheckCards } from './rulesCheck';
import { meeshoStatusSetup, meeshoUploadRows, withMeeshoHeaders, withMeeshoRules } from './meeshoRules';
import { flipkartUploadRows, withFlipkartHeaders, withFlipkartOdNumbers } from './flipkartRules';
import { myntraItemReader, myntraNodHeaders, withMyntraNodLines, myntraUploadRows, withMyntraExchangeLost, withMyntraDeliveredCosts, withMyntraHeaders, withMyntraOfficeOnce, withMyntraOrderDates, withMyntraOrderLines, withMyntraSaleOnce, withMyntraPaidOrders, withMyntraTaxLines } from './myntraRules';

const priced = new WeakMap();

// A header's mapping, by value — what it reads a row through.
const mappingOf = (byId, h) => (h ? [h.id, h.type, h.mappedFrom ?? null, (h.fromHeaders || []).map((id) => [id, byId.get(id)?.mappedFrom ?? null])] : null);

// How costsOncePerOrder (skuCosts.js) tells one order, its sale row and a
// cancelled row, read through the template: its Order Id (the item —
// Flipkart's Order item ID, Meesho's Sub Order No), its "Dispatch Amount"
// (the sale — every "Sold …" formula counts a row that has one) and its
// "Status" (Cancelled — what the Dispatch Order count takes off), each
// through its marketplace's own header. `sig` changes when any one's
// mapping does.
export function orderReaders(config) {
  const headers = config?.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const orderIdHeader = byId.get(RESERVED_HEADER_IDS.orderId) || null;
  const saleHeader = headers.find((h) => normHeader(h.name) === 'dispatchamount') || null;
  const statusHeader = headers.find((h) => normHeader(h.name) === 'status') || null;
  const mapping = (h) => mappingOf(byId, h);
  const read = rowValueReader(headers);
  return {
    sig: JSON.stringify([mapping(orderIdHeader), mapping(saleHeader), mapping(statusHeader)]),
    orderIdOf: orderIdHeader ? (row) => read(orderIdHeader, row) : null,
    saleOf: saleHeader ? (row) => parseNumberish(read(saleHeader, row)) : null,
    cancelledOf: statusHeader ? (row) => classifyStatus(read(statusHeader, row)) === STATUS.CANCELLED : null,
    // The template's Status as written (Meesho: Lost from meeshoRules.js) —
    // skuCosts.js withoutCameBackCosts.
    statusOf: statusHeader ? (row) => read(statusHeader, row) : null,
  };
}
// The GST % a row reads now, through the template's Product GST % header —
// saved for its SKU, else its marketplace file's column — for skuCosts.js
// withSkuGst. None while that header is a formula of its own (it reads no
// saved GST % then).
export function gstReader(config) {
  const headers = config?.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const header = headers.find((h) => h.fixedKey === 'gstPct') || null;
  const sig = JSON.stringify(mappingOf(byId, header));
  if (!header || header.type === 'formula') return { sig, gstOf: null };
  const read = rowValueReader(headers);
  return {
    sig,
    gstOf: (row) => {
      const n = parseNumberish(read(header, row));
      return Number.isFinite(n) ? n : null;
    },
  };
}

// Each row priced by its SKU + Size (skuCosts.js priceKeys) — its size read
// through the template's Size header (rowIdentity.js).
function pricedOptions(input) {
  let entry = priced.get(input.rows);
  const sizeHeader = (input.config?.headers || []).find((h) => h.fixedKey === SIZE_KEY) || null;
  // The config is a fresh copy on every worker message — compare its Size
  // mapping by value.
  const sizeSig = sizeHeader ? JSON.stringify([sizeHeader.id, sizeHeader.name, sizeHeader.mappedFrom ?? null]) : '';
  const orders = orderReaders(input.config);
  const gst = gstReader(input.config);
  // A line with no Transaction-Id takes the one paid on its date
  // (txnByPaymentDate.js) — compared by the two headers it reads.
  const txnHeaders = txnByDateHeaders(input.config?.headers);
  const txnSig = txnHeaders ? JSON.stringify([txnHeaders.txn, txnHeaders.date]) : '';
  // Meesho's Lost and Exchange orders (meeshoRules.js Rules 2–4) — by its status
  // header's mapping and its Order File buttons (`options.meeshoOrderSlots`).
  const lostSetup = meeshoStatusSetup(input.config, input.options?.meeshoOrderSlots);
  const lostSig = lostSetup ? JSON.stringify([lostSetup.header.id, lostSetup.order, lostSetup.payment]) : '';
  // Whether an order is paid (Meesho Rule 6, Myntra Rule 2) — by the Transaction-Id header's mapping.
  const allHeaders = input.config?.headers || [];
  const txnHeader = allHeaders.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  // Myntra Rule 2 also reads its Status and Return Type.
  const named = (name) => allHeaders.find((h) => String(h.name ?? '').trim().toLowerCase() === name) || null;
  const myntraStatus = named('myntra_status');
  const myntraReturn = named('myntra_return type');
  // And, for Rules 11 and 12, the headers that show its SKU, Return Type and Dispatch Amount.
  const myntraSale = named('myntra_dispatch amount');
  const myntraShown = {
    skuIds: [named('myntra_sku id'), named('sku name')].filter(Boolean).map((h) => h.id),
    returnIds: [myntraReturn, named('return type')].filter(Boolean).map((h) => h.id),
    saleIds: [myntraSale, named('dispatch amount')].filter(Boolean).map((h) => h.id),
  };
  const myntraNod = myntraNodHeaders(allHeaders); // Rule 13
  const idsMap = new Map(allHeaders.map((h) => [h.id, h]));
  const paidSig = JSON.stringify([txnHeader, myntraStatus, myntraReturn, myntraSale].map((h) => mappingOf(idsMap, h)).concat([myntraShown, myntraNod]));
  if (!entry || entry.costs !== input.skuCosts || entry.sizeSig !== sizeSig || entry.orderSig !== orders.sig || entry.gstSig !== gst.sig || entry.txnSig !== txnSig || entry.lostSig !== lostSig || entry.paidSig !== paidSig) {
    const readSize = sizeReader(sizeHeader, readHeaderFromRow);
    const readTxn = rowValueReader(allHeaders);
    const txnOf = txnHeader ? (r) => readTxn(txnHeader, r) : null;
    const meeshoRows = withMeeshoRules(input.rows, lostSetup, {
      orderIdOf: orders.orderIdOf,
      settlementOf: (r) => r.settlement,
      txnOf,
    });
    // Myntra: an order paid on any row is paid (myntraRules.js Rule 2).
    // First each line's own product, and its Dispatch Amount once (Rules 11 and 12).
    const lineRows = withMyntraOrderLines(withMyntraNodLines(meeshoRows, myntraNod), { orderIdOf: orders.orderIdOf, ...myntraShown });
    const saleRows = withMyntraSaleOnce(lineRows, {
      orderIdOf: orders.orderIdOf, itemOf: myntraItemReader(lineRows, orders.orderIdOf), ...myntraShown,
      statusOf: myntraStatus ? (r) => readTxn(myntraStatus, r) : null,
      returnTypeOf: myntraReturn ? (r) => readTxn(myntraReturn, r) : null,
      amountOf: myntraSale ? (r) => readTxn(myntraSale, r) : null,
    });
    const paidRows = withMyntraPaidOrders(saleRows, {
      orderIdOf: orders.orderIdOf, txnOf,
      deliveredOf: myntraStatus ? (r) => String(readTxn(myntraStatus, r) ?? '').trim().toLowerCase() === 'c' && !String((myntraReturn && readTxn(myntraReturn, r)) ?? '').trim() : null,
    });
    // Myntra: its Exchange and Lost orders (myntraRules.js Rule 5).
    // And each payment line's fees, GST, TCS and TDS (Rule 6).
    const statusRows = withMyntraExchangeLost(withMyntraTaxLines(paidRows), {
      orderIdOf: orders.orderIdOf,
      statusOf: myntraStatus ? (r) => readTxn(myntraStatus, r) : null,
      returnTypeOf: myntraReturn ? (r) => readTxn(myntraReturn, r) : null,
    });
    // Priced; an order with no GST % given its SKU's (an Orders-file row —
    // that file has none); then each order's costs on one of its rows (an
    // order on 2 rows — a payment and its correction, a sale and its offer —
    // is still one order's cost, on its sale row).
    // Then an RTO / Cancelled / Customer Return order loses its product cost
    // on every row (withoutCameBackCosts — every marketplace).
    // Myntra: an order of several products has each one's product cost, and one
    // office expense (myntraRules.js Rule 7).
    const readers = { ...orders, itemOf: myntraItemReader(statusRows, orders.orderIdOf) };
    const oncePriced = withMyntraOfficeOnce(withoutCameBackCosts(costsOncePerOrder(withSkuGst(withSkuCosts(statusRows, input.skuCosts, readSize), gst.gstOf), readers), readers), {
      ...readers,
      cancelledOf: myntraStatus ? (r) => String(readTxn(myntraStatus, r) ?? '').trim().toLowerCase() === 'f' : null,
    });
    // Myntra: a product cost on delivered items only (Rule 8).
    const costed = withMyntraDeliveredCosts(oncePriced, {
      orderIdOf: orders.orderIdOf, itemOf: readers.itemOf, txnOf,
      statusOf: myntraStatus ? (r) => readTxn(myntraStatus, r) : null,
      returnTypeOf: myntraReturn ? (r) => readTxn(myntraReturn, r) : null,
    });
    const dated = txnHeaders ? withTxnByPaymentDate(input.config.headers, costed, rowValueReader(input.config.headers)) : costed;
    // Flipkart All Orders counts OD numbers (flipkartRules.js Rule 3).
    // Myntra: a date range counts only orders placed in it (myntraRules.js Rule 10).
    const rows = withMyntraOrderDates(withFlipkartOdNumbers(dated), { orderIdOf: orders.orderIdOf });
    entry = { costs: input.skuCosts, sizeSig, orderSig: orders.sig, gstSig: gst.sig, txnSig, lostSig, paidSig, rows, unitCosts: unitCostMap(input.skuCosts) };
    priced.set(input.rows, entry);
  }
  return { ...input.options, canonicalRows: entry.rows, skuCostMap: entry.unitCosts };
}

export const EMPTY_RESOLVED = { headers: [], tableRows: [], titleCardValues: {}, graphSeries: {}, overviews: {}, aggregate: {}, companyOptions: [], rowCount: 0, platforms: [] };

// Keep every header: visible formulas may depend on hidden headers. Only
// independent display outputs (cards, charts, pivots) can be omitted safely.
// `parts` = the Title Card / Graph ids the tab shows ({ titleCards, graphs }
// — its own plus any the user added: tabParts.js); without them, its own.
export function configForView(config, activeTabId, parts = null) {
  const tab = [...(config.tabs || []), ...(config.overviewTabs || [])].find((item) => item.id === activeTabId);
  const cards = new Set(parts?.titleCards || tab?.titleCardIds || []);
  const graphs = new Set(parts?.graphs || tab?.graphIds || []);
  return {
    ...config,
    titleCards: (config.titleCards || []).filter((card) => cards.has(card.id)),
    graphs: (config.graphs || []).filter((graph) => graphs.has(graph.id)),
    overviewTabs: (config.overviewTabs || []).filter((overview) => overview.id === activeTabId),
  };
}

// A normal tab's table: one row per SKU + Size + the id columns the tab
// shows (resolveTransactionRows everyRow, options.rowKeyIds) — in place of
// the per-SKU tableRows.
// Overview tabs keep their own hierarchy tree.
const isOverviewTab = (config, id) => (config.overviewTabs || []).some((t) => t.id === id);
// The Upload File & Cost Sheet tab (`options.meeshoUpload` — set by the
// dashboard only there): Meesho's lines from its Order File rows with a Size
// only (meeshoRules.js Rule 1). The table only — its cards keep every row.
function withEveryRow(resolved, config, options) {
  let tableOptions = options;
  if (options.meeshoUpload) {
    const sizeHeader = (config.headers || []).find((h) => h.fixedKey === SIZE_KEY) || null;
    const sizeOf = sizeReader(sizeHeader, readHeaderFromRow);
    const meeshoRows = meeshoUploadRows(options.canonicalRows, { orderSlots: options.meeshoUpload.orderSlots, sizeOf });
    // Flipkart: no line for a Cancelled / Returned / Return Requested order (flipkartRules.js Rule 2).
    const flipkartRows = flipkartUploadRows(meeshoRows, orderReaders(config));
    // Myntra: Seller Orders Report rows only (myntraRules.js Rule 1).
    tableOptions = { ...options, canonicalRows: myntraUploadRows(flipkartRows, { sizeOf }) };
  }
  return { ...resolved, tableRows: resolveTransactionRows(config, { ...tableOptions, everyRow: true }).rows };
}

// One tab's results (the 'view' task).
function viewResult(input) {
  const { config, activeTabId, parts, transactions } = input;
  const options = pricedOptions(input);
  const emptyTransactions = { headers: config.headers || [], rows: [], rowCount: 0 };
  // Orders on screen with no Product Cost (missingCosts.js) — said above the table.
  const costInfo = config.headers?.length ? summarizeMissingCosts(options.canonicalRows, options, orderReaders(config).orderIdOf) : null;
  if (!config.headers?.length) return { resolved: EMPTY_RESOLVED, transactionResolved: emptyTransactions, costInfo };
  if (transactions) {
    return {
      resolved: { ...EMPTY_RESOLVED, companyOptions: [...new Set(options.canonicalRows.map((row) => row.company).filter(Boolean))].sort() },
      // Column by column — far cheaper to send back (packedRows.js).
      // Every header: Transactions shows them all.
      transactionResolved: packRows(resolveTransactionRows(config, { ...options, tableHeaderIds: null })),
      costInfo,
    };
  }
  // The Rules page is open (`rules`): the same view, plus each header's own
  // Title Card value and what every filter leaves (rulesCheck.js).
  const viewConfig = input.rules ? withCheckCards(configForView(config, activeTabId, parts), options) : configForView(config, activeTabId, parts);
  const checked = (result) => (input.rules ? { ...result, rules: rulesCheck(config, activeTabId, options, result.resolved) } : result);
  // A tab set to a marketplace (tabMarketplace.js) works on that
  // marketplace's accounts only — first, before anything else. The account
  // picker still lists every account.
  const mp = tabMarketplace(config, activeTabId);
  if (mp) {
    const every = options.canonicalRows;
    const tabOptions = { ...options, canonicalRows: rowsOfMarketplace(every, mp, config) };
    const resolved = {
      ...resolveTemplate(viewConfig, { ...tabOptions, tableRows: false }),
      companyOptions: [...new Set(every.map((row) => row.company).filter(Boolean))].sort(),
      // What the dashboard's "nothing to show" line counts: this
      // marketplace's rows, not every upload.
      tabMarketplace: { name: mp.name, rowCount: tabOptions.canonicalRows.length },
    };
    return checked({
      resolved: isOverviewTab(config, activeTabId) ? resolved : withEveryRow(resolved, viewConfig, tabOptions),
      transactionResolved: emptyTransactions,
      costInfo: summarizeMissingCosts(tabOptions.canonicalRows, tabOptions, orderReaders(config).orderIdOf),
    });
  }
  // The per-SKU table isn't what either kind of tab shows (a normal tab:
  // withEveryRow's rows, worked out for its columns only — options.
  // tableHeaderIds; an Overview: its tree) — only its Title Cards /
  // Graphs are worked out from it.
  const resolved = resolveTemplate(viewConfig, { ...options, tableRows: false });
  return checked({
    resolved: isOverviewTab(config, activeTabId) ? resolved : withEveryRow(resolved, viewConfig, options),
    transactionResolved: emptyTransactions,
    costInfo,
  });
}

// A tab's last results, so going back to a tab is instant: kept while the
// template, the rows and the costs are the very same objects (the worker
// keeps every input it wasn't sent again — calculation.worker.js) and the
// filters, the tab and its Title Cards / Graphs are the same. Anything
// changing is a new object or a new text, so a kept result is never stale.
// Kept within a memory budget, counted in table cells (lines × columns): a
// month's Overview (~9,000 lines × 114 columns) fits; a whole year's
// (~100,000 lines) is never kept — three of those held 1.6 GB. The newest
// results stay, the oldest go first.
const VIEW_RESULTS = [];
const KEEP_VIEWS = 4;
const KEEP_CELLS = 1_200_000;
export function viewCells(result) {
  const r = result?.resolved;
  if (!r) return 0;
  let cells = 0;
  for (const ov of Object.values(r.overviews || {})) cells += (ov.flatRows?.length || 0) * ((ov.headers?.length || 0) + (ov.levels?.length || 0));
  for (const row of r.tableRows || []) cells += Object.keys(row.cells || {}).length;
  const t = result.transactionResolved; // packed column by column (packedRows.js)
  const lines = t?.packed?.keys?.length ?? t?.rows?.length ?? 0;
  cells += lines * (t?.headers?.length || 0);
  return cells;
}
function viewKey(input) {
  return JSON.stringify([input.activeTabId ?? null, input.parts ?? null, !!input.transactions, !!input.rules, input.options ?? null]);
}
function keptView(input) {
  const key = viewKey(input);
  const hit = VIEW_RESULTS.find((e) => e.config === input.config && e.rows === input.rows && e.skuCosts === input.skuCosts && e.key === key);
  return { key, result: hit ? hit.result : null };
}
function keepView(input, key, result) {
  const cells = viewCells(result);
  if (cells > KEEP_CELLS) return result; // too big to keep — worked out again if asked for again
  VIEW_RESULTS.unshift({ config: input.config, rows: input.rows, skuCosts: input.skuCosts, key, result, cells });
  let total = 0;
  let keep = 0;
  while (keep < VIEW_RESULTS.length && keep < KEEP_VIEWS && total + VIEW_RESULTS[keep].cells <= KEEP_CELLS) {
    total += VIEW_RESULTS[keep].cells;
    keep += 1;
  }
  VIEW_RESULTS.length = keep;
  return result;
}

// Meesho's Exchange and Customer Return headers count by their own rules
// (meeshoRules.js Rules 4 and 5) — the config every view / export works
// with, when Meesho's Order File buttons are known (else the rows carry no
// marks to count).
function withMeeshoConfig(input) {
  if (!input?.config) return input;
  const meesho = meeshoStatusSetup(input.config, input.options?.meeshoOrderSlots) ? withMeeshoHeaders(input.config) : input.config;
  // Flipkart All Orders counts OD numbers (flipkartRules.js Rule 3).
  // Myntra Unsettled goes by the whole order (myntraRules.js Rule 2).
  const config = withMyntraHeaders(withFlipkartHeaders(meesho));
  return config === input.config ? input : { ...input, config };
}

export async function runCalculationTask(type, rawInput) {
  const input = ['view', 'children', 'childrenMany', 'export'].includes(type) ? withMeeshoConfig(rawInput) : rawInput;
  switch (type) {
    case 'merge': {
      const { uploads, orderIdHeader, transactionIdHeader, headers } = input;
      const originals = new Map(uploads.flatMap((upload) => upload.rows).map((row, index) => [row, index]));
      // Return references for untouched rows. Recreating them in the browser
      // would defeat the save ledger and re-insert rows without transaction IDs.
      return mergeUploadsAcrossSlots(uploads, orderIdHeader, transactionIdHeader, headers)
        .map((row) => originals.has(row) ? originals.get(row) : row);
    }
    case 'view': {
      const kept = keptView(input);
      if (kept.result) return kept.result;
      return keepView(input, kept.key, viewResult(input));
    }
    // The transactions behind one table row (its `groupKey` — a SKU, or the
    // group-by header's value), one row each, under the same date / platform
    // / account filters — what opening a "+N more" cell shows.
    case 'children': {
      const options = pricedOptions(input);
      const keyOf = tableGroupKeyOf(input.config);
      const want = String(input.groupKey);
      const canonicalRows = options.canonicalRows.filter((r) => String(keyOf(r)) === want);
      return packRows(resolveTransactionRows(input.config, { ...options, canonicalRows }));
    }
    // The same for many table rows at once (`groupKeys`) — a page of rows
    // opening by itself is one job, not one per row holding up the queue.
    // → { [groupKey]: packed rows }.
    case 'childrenMany': {
      const options = pricedOptions(input);
      const keyOf = tableGroupKeyOf(input.config);
      const wanted = new Map((input.groupKeys || []).map((k) => [String(k), []]));
      for (const r of options.canonicalRows) wanted.get(String(keyOf(r)))?.push(r);
      return Object.fromEntries([...wanted].map(([key, canonicalRows]) => [key, packRows(resolveTransactionRows(input.config, { ...options, canonicalRows }))]));
    }
    case 'export': {
      // Everything, every header — an export is not one tab's columns.
      const options = { ...pricedOptions(input), tableHeaderIds: null };
      return {
        full: withEveryRow(resolveTemplate(input.config, options), input.config, options),
        fullTransactions: input.transactions ? packRows(resolveTransactionRows(input.config, options)) : { headers: [], rows: [], rowCount: 0 },
      };
    }
    case 'upload': {
      const { parseAllTabs } = await import('../sheet/parseWorkbook');
      const { ingestWorkbook } = await import('./ingest');
      const workbook = await parseAllTabs(input.file, input.override);
      if (!workbook.sheetNames.length) return { ok: false, empty: true };
      return ingestWorkbook(workbook, input.options);
    }
    // One of many files, any type (sortUpload.js).
    case 'sortUpload': {
      const { sortUpload } = await import('./sortUpload');
      return sortUpload(input);
    }
    case 'ingest': {
      const { ingestWorkbook } = await import('./ingest');
      return ingestWorkbook(input.workbook, input.options);
    }
    case 'skuCosts': {
      const { parseSkuCostSheet } = await import('../sheet/parseWorkbook');
      return parseSkuCostSheet(input.file);
    }
    default:
      throw new Error(`Unknown calculation task: ${type}`);
  }
}
