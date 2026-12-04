import { mergeUploadsAcrossSlots } from './mergeRows';
import { readHeaderFromRow, resolveTemplate, resolveTransactionRows, tableGroupKeyOf } from './resolveTemplate';
import { SIZE_KEY, sizeReader } from './rowIdentity';
import { buildExtractedSnapshot } from './extractedDataStore';
import { costsOncePerOrder, withSkuCosts, unitCostMap } from './skuCosts';
import { packRows } from './packedRows';
import { adsLedgerSignature, allocateAds, summarizeAds } from './adsLedger';

const priced = new WeakMap();
// Each row priced by its SKU + Size (skuCosts.js priceKeys) — its size read
// through the template's Size header (rowIdentity.js).
function pricedOptions(input) {
  let entry = priced.get(input.rows);
  const sizeHeader = (input.config?.headers || []).find((h) => h.fixedKey === SIZE_KEY) || null;
  // The config is a fresh copy on every worker message — compare its Size
  // mapping by value.
  const sizeSig = sizeHeader ? JSON.stringify([sizeHeader.id, sizeHeader.name, sizeHeader.mappedFrom ?? null]) : '';
  if (!entry || entry.costs !== input.skuCosts || entry.sizeSig !== sizeSig) {
    const readSize = sizeReader(sizeHeader, readHeaderFromRow);
    // Priced, then each order's costs on one of its rows (an order on 2 rows
    // — a payment and its correction — is still one order's cost).
    entry = { costs: input.skuCosts, sizeSig, rows: costsOncePerOrder(withSkuCosts(input.rows, input.skuCosts, readSize)), unitCosts: unitCostMap(input.skuCosts), adsSig: null };
    priced.set(input.rows, entry);
  }
  // The Payment sheet's ads spend shared onto its ad orders (adsLedger.js) —
  // over EVERY row, before any date / account filter, so a day's spend is
  // split over all of that day's ad orders whatever is on screen.
  const ledger = input.options?.adsLedger;
  const adsSig = adsLedgerSignature(ledger);
  if (entry.adsSig !== adsSig) {
    const allocated = allocateAds(entry.rows, ledger);
    entry.adsSig = adsSig;
    entry.adsRows = allocated.rows;
    entry.adsDays = { days: allocated.days, adOrders: allocated.adOrders };
  }
  return { ...input.options, adsLedger: undefined, canonicalRows: entry.adsRows, skuCostMap: entry.unitCosts, adsDays: entry.adsDays };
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
function withEveryRow(resolved, config, options) {
  return { ...resolved, tableRows: resolveTransactionRows(config, { ...options, everyRow: true }).rows };
}

export async function runCalculationTask(type, input) {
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
      const { config, activeTabId, parts, transactions } = input;
      const options = pricedOptions(input);
      const emptyTransactions = { headers: config.headers || [], rows: [], rowCount: 0 };
      const adsInfo = summarizeAds(options.adsDays, options);
      if (!config.headers?.length) return { resolved: EMPTY_RESOLVED, transactionResolved: emptyTransactions, adsInfo };
      if (transactions) {
        return {
          resolved: { ...EMPTY_RESOLVED, companyOptions: [...new Set(options.canonicalRows.map((row) => row.company).filter(Boolean))].sort() },
          // Column by column — far cheaper to send back (packedRows.js).
          transactionResolved: packRows(resolveTransactionRows(config, options)),
          adsInfo,
        };
      }
      const viewConfig = configForView(config, activeTabId, parts);
      const resolved = resolveTemplate(viewConfig, options);
      return {
        resolved: isOverviewTab(config, activeTabId) ? resolved : withEveryRow(resolved, viewConfig, options),
        transactionResolved: emptyTransactions,
        adsInfo,
      };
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
    case 'export':
      return {
        full: withEveryRow(resolveTemplate(input.config, pricedOptions(input)), input.config, pricedOptions(input)),
        fullTransactions: input.transactions ? packRows(resolveTransactionRows(input.config, pricedOptions(input))) : { headers: [], rows: [], rowCount: 0 },
      };
    case 'snapshot': {
      const { tableRows } = resolveTemplate(input.config, { ...input.options, canonicalRows: costsOncePerOrder(input.rows) });
      return buildExtractedSnapshot(tableRows, input.config.headers);
    }
    case 'upload': {
      const { parseAllTabs } = await import('../sheet/parseWorkbook');
      const { ingestWorkbook } = await import('./ingest');
      const workbook = await parseAllTabs(input.file, input.override);
      if (!workbook.sheetNames.length) return { ok: false, empty: true };
      return ingestWorkbook(workbook, input.options);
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
