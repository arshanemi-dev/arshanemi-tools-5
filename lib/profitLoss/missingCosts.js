import { STATUS } from '@/data/platforms/canonical';
import { filterDateOf } from './resolveTemplate';
import { isNonOrderRow } from './nonOrderRows';
import { isRealSku } from './skuCosts';

// Orders on screen whose SKU has no Product Cost — saved for it, its size,
// its account or its Master SKU (skuCosts.js withSkuCosts), nor carried from
// an upload. Their Product Cost reads 0, so the P&L shows them as almost
// all profit: the dashboard says so above the table (MissingCostNotice.jsx)
// instead of letting the profit look better than it is.
//
// `rows` = the priced rows (calculationTasks.js pricedOptions — each order's
// costs on one of its rows; the others say `costElsewhere`), `options` =
// the view's filters (platform, dates, company — as resolveTemplate filters
// them), `orderIdOf(row)` = the template's Order Id. A cancelled order was
// never sent, so needs no cost; a non-order line (Flipkart's Ads / Storage)
// has no product. → { total: { orders, skus }, byMarketplace: [{ name,
// orders, skus, allOrders, topSkus: [[sku, orders]] }] }, or null when every
// order on screen has its cost.
const TOP_SKUS = 15;

const companyMatches = (company, row) => {
  if (company === 'all' || company == null) return true;
  const own = row.company ?? '';
  return Array.isArray(company) ? company.includes(own) : own === company;
};
// "Flipkart_Brand" → Flipkart; a row without an Account Name: its platform.
const marketplaceName = (row) => {
  const company = String(row.company ?? '').trim();
  if (company) return company.split('_')[0] || company;
  const p = String(row.platform ?? '').trim();
  return p ? p[0].toUpperCase() + p.slice(1) : 'Other';
};

export function summarizeMissingCosts(rows, { platform = 'all', company = 'all', dateFrom = null, dateTo = null } = {}, orderIdOf = null) {
  if (!Array.isArray(rows) || !rows.length) return null;
  const inRange = (iso) => !iso || ((!dateFrom || iso >= dateFrom) && (!dateTo || iso <= dateTo));
  const orderOf = (r) => {
    const own = orderIdOf ? orderIdOf(r) : null;
    const id = String((own != null && String(own).trim() !== '' ? own : r.orderId) ?? '').trim();
    return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : `row\u0000${r.rowId ?? ''}`;
  };

  const groups = new Map(); // marketplace → { all: Set(order), costed: Set(order), missing: Map(order → sku) }
  for (const r of rows) {
    if (!r || isNonOrderRow(r) || !isRealSku(r.sku)) continue;
    if (platform !== 'all' && r.platform !== platform) continue;
    if (!inRange(filterDateOf(r)) || !companyMatches(company, r)) continue;
    if (r.status === STATUS.CANCELLED) continue;
    const name = marketplaceName(r);
    let g = groups.get(name);
    if (!g) groups.set(name, (g = { all: new Set(), costed: new Set(), missing: new Map() }));
    const order = orderOf(r);
    g.all.add(order);
    // Its cost is on another of its rows (costsOncePerOrder), or on this one.
    if (r.costElsewhere || Number.isFinite(r.skuCost?.cogs)) g.costed.add(order);
    else if (!g.missing.has(order)) g.missing.set(order, String(r.sku).trim());
  }

  const byMarketplace = [];
  let orders = 0;
  const allSkus = new Set();
  for (const [name, g] of groups) {
    const perSku = new Map();
    for (const [order, sku] of g.missing) {
      if (g.costed.has(order)) continue; // another row of it carries the cost
      perSku.set(sku, (perSku.get(sku) || 0) + 1);
    }
    if (!perSku.size) continue;
    const count = [...perSku.values()].reduce((a, b) => a + b, 0);
    orders += count;
    for (const sku of perSku.keys()) allSkus.add(`${name}\u0000${sku}`);
    byMarketplace.push({
      name,
      orders: count,
      skus: perSku.size,
      allOrders: g.all.size,
      topSkus: [...perSku].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TOP_SKUS),
    });
  }
  if (!byMarketplace.length) return null;
  byMarketplace.sort((a, b) => b.orders - a.orders || a.name.localeCompare(b.name));
  return { total: { orders, skus: allSkus.size }, byMarketplace };
}
