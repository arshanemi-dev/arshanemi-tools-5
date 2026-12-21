import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { withContributions, withContributionsTree } from './contribution';
import { withLowSettlement } from './lowSettlement';
import { fmtHeaderCell } from './fmt';
import { isNonOrderRow } from './nonOrderRows';
import { DATE_BASIS, companyMatches, overviewHiddenBy, rowDateReader, rowOrderRef, rowValueReader } from './resolveTemplate';
import { rowsOfMarketplace, tabMarketplace } from './tabMarketplace';
import { totalModeOf } from './rulesInfo';
import { tableTotals } from './tableTotals';
import { withTotalRefs, withTotalRefsTree } from './totalRefs';

// The live half of the Rules page (components/dashboard/RulesPage.jsx): for
// one tab, with the filters picked now —
//   steps   what each filter leaves, one after another: every row → the
//           tab's marketplace → Account Names → Date → rows the table hides;
//   hidden  the rows the table hides, by the header they are blank on;
//   dated   which date the rows went by (order date / paid date / …);
//   headers each column's Title Card value beside its Total row value.
// It asks the very functions the tab is worked out with, so it can't say
// something else than the tab does. Runs in the calculation worker. Pure.

const CARD = '__rules__'; // the check's own cards, never on screen
const isWords = (h) => ['text', 'alphanumeric', 'date'].includes(h.type);
const tabOf = (config, id) => [...(config?.overviewTabs || []), ...(config?.tabs || [])].find((t) => t.id === id) || null;

function columnsOf(config, tabId, options) {
  const ids = options.overviewHeaderIds?.[tabId] || options.tableHeaderIds || tabOf(config, tabId)?.headerIds || [];
  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// The view's config with one more card per number column: "[Header]" — what
// a Title Card showing just that header says.
export function withCheckCards(viewConfig, options) {
  const tab = viewConfig.overviewTabs?.[0]?.id;
  const cards = columnsOf(viewConfig, tab, options).filter((h) => !isWords(h))
    .map((h) => ({ id: `${CARD}${h.id}`, mainValue: { type: 'formula', formula: `[${h.name}]` }, subValue: null }));
  return { ...viewConfig, titleCards: [...(viewConfig.titleCards || []), ...cards] };
}

const near = (a, b) => Math.abs(a - b) <= 0.02 + Math.max(Math.abs(a), Math.abs(b)) * 1e-9;

function headerChecks(config, tab, isOverview, options, resolved) {
  const headers = config.headers || [];
  const columns = columnsOf(config, tab.id, options);
  const rows = isOverview
    ? withContributionsTree(headers, columns, withTotalRefsTree(headers, columns, resolved.overviews?.[tab.id]?.tree || [], tab.totals), tab.totals)
    : withContributions(headers, columns, withTotalRefs(headers, columns, resolved.tableRows || [], tab.totals), tab.totals);
  const totals = tableTotals(headers, rows, columns.map((h) => h.id), tab.totals);
  const out = {};
  for (const h of columns) {
    const total = totals[h.id];
    const mode = totalModeOf(tab, h);
    const card = resolved.titleCardValues?.[`${CARD}${h.id}`]?.main;
    // Only plain sums say the same thing in both places. (A price per SKU is
    // one order's price on a row and all orders' on the Total row.)
    const comparable = !isWords(h) && mode === 'sum' && h.format !== 'pct' && !h.fixedKey && !/contribution/i.test(h.name);
    const a = Number(card?.raw) || 0;
    const b = Number(total?.raw) || 0;
    out[h.id] = {
      mode,
      total: total?.display ?? '',
      card: comparable ? fmtHeaderCell(h, a) : '',
      same: comparable ? near(a, b) : null,
    };
  }
  return out;
}

export function rulesCheck(config, tabId, options, resolved) {
  const tab = tabOf(config, tabId);
  if (!tab) return null;
  const headers = config.headers || [];
  const isOverview = (config.overviewTabs || []).some((t) => t.id === tabId);
  const orderHeader = headers.find((h) => h.id === RESERVED_HEADER_IDS.orderId) || null;
  const read = rowValueReader(headers);
  const count = (rows) => {
    const orders = new Set();
    for (const r of rows) {
      const id = isNonOrderRow(r) ? null : rowOrderRef(r, orderHeader);
      if (id) orders.add(`${String(r.company ?? '').trim().toLowerCase()}\u0000${id}`);
    }
    return { rows: rows.length, orders: orders.size };
  };

  const every = options.canonicalRows || [];
  const steps = [{ key: 'all', ...count(every) }];
  const mp = tabMarketplace(config, tabId);
  let rows = every;
  if (mp) { rows = rowsOfMarketplace(rows, mp, config); steps.push({ key: 'marketplace', name: mp.name, ...count(rows) }); }
  rows = withLowSettlement(config, rows, read); // as resolveTemplate: over whole orders, before any filter

  rows = rows.filter((r) => companyMatches(options.company ?? 'all', r));
  steps.push({ key: 'account', ...count(rows) });

  const dateOf = rowDateReader(headers, options.dateBasis);
  const dated = { order: 0, duration: 0, paid: 0, none: 0 };
  rows = rows.filter((r) => {
    const d = dateOf(r);
    if (d && ((options.dateFrom && d < options.dateFrom) || (options.dateTo && d > options.dateTo))) return false;
    if (!d) dated.none += 1;
    else if (r.orderDate) dated.order += 1;
    else if (options.dateBasis === DATE_BASIS.order && d !== r.settlementDate) dated.duration += 1;
    else dated.paid += 1;
    return true;
  });
  steps.push({ key: 'date', ...count(rows) });

  const hidden = [];
  if (isOverview) {
    const hiddenBy = overviewHiddenBy(tab, headers, read, rows);
    const groups = new Map(); // header id → its rows
    const shown = [];
    for (const r of rows) {
      const h = hiddenBy(r);
      if (!h) { shown.push(r); continue; }
      if (!groups.has(h.id)) groups.set(h.id, []);
      groups.get(h.id).push(r);
    }
    for (const [headerId, list] of groups) hidden.push({ headerId, ...count(list) });
    rows = shown;
  }
  steps.push({ key: 'shown', ...count(rows) });
  return { tabId, steps, hidden, dated, headers: headerChecks(config, tab, isOverview, options, resolved) };
}
