import { STATUS, RETURN_STATUSES, emptySummary } from '@/data/platforms/canonical';
import { roundCalc } from './precision';

// Pure. canonicalRows[] + a SKU→cost map + filters →
// { summary (KPI cards), skuRows (details table), rowCount, platforms }.
//
//   profitLoss = settlementAmount − productCost
// (No ads cost since 2026-12-17: no manual % / ₹ and no Payment-sheet ads
// shared out onto orders — a marketplace's ads charges are its own lines,
// e.g. Flipkart's NEFT Wise Deductions.)
// Marketplace commission / shipping / TCS / TDS are ALREADY netted inside the
// per-row `settlement` figure every mapper emits, so they are not subtracted
// again here — they're only surfaced in the fee/tax breakdown for display.
//
// productCost is added up order by order: each delivered order's units × ITS
// unit cost — the COGS written onto the order when it was uploaded
// (`row.skuCost.cogs`, lib/profitLoss/skuCosts.js), else its SKU's default in
// `skuCostMap`. So a SKU whose cost changed along the way is costed at the
// old price for the old orders and the new price for the new ones.

function inRange(iso, from, to) {
  if (!iso) return true; // undated rows always pass — don't silently drop money
  if (from && iso < from) return false;
  if (to && iso > to) return false;
  return true;
}

export function computeProfitLoss(canonicalRows, opts = {}) {
  const {
    skuCostMap = {},
    dateFrom = null,
    dateTo = null,
    platform = 'all', // 'all' | platform id
  } = opts;

  const rows = canonicalRows.filter(
    (r) =>
      (platform === 'all' || r.platform === platform) &&
      inRange(r.orderDate, dateFrom, dateTo),
  );

  const bySku = new Map();
  const getBucket = (sku) => {
    if (!bySku.has(sku)) {
      bySku.set(sku, {
        sku,
        deliveredQty: 0, returnQty: 0, rtoQty: 0, cancelledQty: 0,
        exchangeQty: 0, pendingQty: 0, totalOrderQty: 0,
        totalOrderValue: 0, returnValue: 0,
        settleOrderQty: 0, settlementAmt: 0, bankStatement: 0,
        productCost: 0, hasCost: false,
        companies: new Set(),
        _grossFees: 0, _grossTax: 0,
      });
    }
    return bySku.get(sku);
  };

  for (const r of rows) {
    const b = getBucket(r.sku);
    // A missing quantity is one unit; an explicit 0 (a fee / adjustment
    // line) is zero units — its money still counts, it's just not an order.
    const q = Number.isFinite(r.qty) ? Math.abs(r.qty) : 1;
    const settlement = Number(r.settlement) || 0;
    const grossSale = Number(r.grossSale) || 0;
    if (r.company) b.companies.add(r.company);
    // An order on several rows has its cost on one of them (skuCosts.js
    // costsOncePerOrder) — the others add none, not the SKU's default.
    const unitCost = r.costElsewhere ? null : Number.isFinite(r.skuCost?.cogs) ? r.skuCost.cogs : (skuCostMap[r.sku] ?? null);
    if (unitCost != null) b.hasCost = true;

    let delivered = false;
    switch (r.status) {
      case STATUS.DELIVERED: b.deliveredQty += q; delivered = true; break;
      case STATUS.RETURN: b.returnQty += q; break;
      case STATUS.REFUND: b.returnQty += q; break;
      case STATUS.RTO: b.rtoQty += q; break;
      case STATUS.CANCELLED: b.cancelledQty += q; break;
      case STATUS.EXCHANGE: b.exchangeQty += q; break;
      case STATUS.PENDING: b.pendingQty += q; break;
      default: b.deliveredQty += q; delivered = true;
    }
    if (delivered && unitCost != null) b.productCost += unitCost * q;

    if (r.status === STATUS.DELIVERED || r.status === STATUS.PENDING) {
      b.totalOrderValue += grossSale;
    }
    if (RETURN_STATUSES.includes(r.status)) {
      b.returnValue += grossSale || Math.abs(settlement);
    }

    b.settlementAmt += settlement;
    const settledQty = Number.isFinite(r.qty) ? r.qty : 1;
    if (inRange(r.settlementDate, dateFrom, dateTo)) {
      b.bankStatement += settlement;
      if (r.settlementDate) b.settleOrderQty += settledQty;
    } else if (!r.settlementDate && r.status === STATUS.DELIVERED) {
      b.settleOrderQty += settledQty;
    }

    // `fees` / `taxes` are read defensively: rows come back from the saved-
    // rows table as stored, and one without them used to throw here and take
    // the whole dashboard down on every load.
    b._grossFees += Object.values(r.fees || {}).reduce((s, n) => s + (Number(n) || 0), 0);
    b._grossTax += (Number(r.taxes?.tcs) || 0) + (Number(r.taxes?.tds) || 0) + (Number(r.taxes?.gstOnFees) || 0);
  }

  const skuRows = [];
  const summary = emptySummary();

  for (const b of bySku.values()) {
    b.totalOrderQty =
      b.deliveredQty + b.returnQty + b.rtoQty + b.cancelledQty + b.exchangeQty + b.pendingQty;

    const productCost = b.productCost;
    const cogs = productCost;

    const returnPct = b.totalOrderQty ? (b.returnQty / b.totalOrderQty) * 100 : 0;
    const profitLoss = b.settlementAmt - productCost;

    const outRow = {
      sku: b.sku,
      totalOrderQty: round(b.totalOrderQty),
      settleOrderQty: round(b.settleOrderQty),
      productCost: roundCalc(productCost),
      profitLoss: roundCalc(profitLoss),
      returnPct: roundCalc(returnPct),
      cogs: roundCalc(cogs),
      bankStatement: roundCalc(b.bankStatement),
      deliveredQty: round(b.deliveredQty),
      returnQty: round(b.returnQty),
      rtoQty: round(b.rtoQty),
      exchangeQty: round(b.exchangeQty),
      cancelledQty: round(b.cancelledQty),
      settlementAmt: roundCalc(b.settlementAmt),
      totalOrderValue: roundCalc(b.totalOrderValue),
      returnValue: roundCalc(b.returnValue),
      hasCost: b.hasCost,
      companies: [...b.companies],
      fees: roundCalc(b._grossFees),
      taxes: roundCalc(b._grossTax),
    };
    skuRows.push(outRow);

    summary.order.count += b.totalOrderQty;
    summary.order.value += b.totalOrderValue;
    summary.return.count += b.returnQty;
    summary.return.value += b.returnValue;
    summary.canceled.count += b.cancelledQty;
    summary.rto.count += b.rtoQty;
    summary.profitLoss.value += profitLoss;
    summary.cogs.value += cogs;
  }

  summary.profitLoss.count = skuRows.filter((r) => r.settleOrderQty > 0).length;
  summary.cogs.count = skuRows.filter((r) => r.hasCost && r.cogs > 0).length;
  for (const k of ['order', 'return', 'canceled', 'rto', 'profitLoss', 'cogs']) {
    summary[k].count = round(summary[k].count);
    summary[k].value = roundCalc(summary[k].value);
  }

  skuRows.sort((a, b) => Math.abs(b.profitLoss) - Math.abs(a.profitLoss));

  const platforms = [...new Set(rows.map((r) => r.platform))];
  return { summary, skuRows, rowCount: rows.length, platforms };
}

function round(n) { return Math.round(n); }
