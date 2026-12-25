import { linkOf } from './marketplaceHeaderLinks';
import { withHeaderUpdate } from './headerUsage';

// A template update asked for on 2026-12-25 — Template Settings › Header
// shows it (LowSettlementAmountFixBanner.jsx) while there is something left
// to do, and "Apply" puts it in the editor:
//
//   Every "<Marketplace>_Low Settlement Amount" becomes
//     IF(SUM([Min Payout]) > 0, SUM([Min Payout]), SUM([Final Product Cost])) - SUM([<Marketplace>_Order Wise Settlement])
//
// Why: the old formula was [<Marketplace>_Min Payout]-[<Marketplace>_Order
// Wise Settlement]. Min Payout is a SKU cost — it sits on the Our Header
// "Min Payout", the marketplace one reads nothing — so the old formula was
// always blank (and blank too when no Min Payout was typed for the SKU).
// Now: Min Payout, and when the SKU has none, its Final Product Cost — the
// same floor lowSettlement.js uses to pick the order. SUM() so a blank
// value counts as 0 instead of blanking the whole formula, and an order on
// several rows (a payment and its correction) is added up.
//
// Found by name, so it works on any version. Pure.

export const LOW_SETTLEMENT_AMOUNT = 'Low Settlement Amount';
const MIN_PAYOUT = 'Min Payout';
const FINAL_COST = 'Final Product Cost';
const SETTLEMENT = 'Order Wise Settlement';

export const lowSettlementAmountFormula = (mp) =>
  `IF(SUM([${MIN_PAYOUT}]) > 0, SUM([${MIN_PAYOUT}]), SUM([${FINAL_COST}])) - SUM([${mp}_${SETTLEMENT}])`;

export const LOW_SETTLEMENT_AMOUNT_RULE = `Low Settlement Amount = Min Payout − Order Wise Settlement. When the SKU has no Min Payout, its Final Product Cost is used instead: ${lowSettlementAmountFormula('<Marketplace>')}.`;

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourHeader = (headers, name) => headers.find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;
const named = (headers, name) => headers.find((h) => norm(h.name) === norm(name)) || null;

// → null when every marketplace one already has the new formula, else
// { fixes: [{ header, marketplace, from, to }], problem } ('' = can be done).
export function lowSettlementAmountPlan(config) {
  const headers = config?.headers || [];
  const our = ourHeader(headers, LOW_SETTLEMENT_AMOUNT);
  if (!our) return null;
  const suffix = `_${norm(LOW_SETTLEMENT_AMOUNT)}`;
  const fixes = headers
    .filter((h) => linkOf(h)?.headerId === our.id && norm(h.name).endsWith(suffix))
    .map((h) => {
      const marketplace = String(h.name).trim().slice(0, -suffix.length);
      return { header: h, marketplace, from: String(h.formula ?? ''), to: lowSettlementAmountFormula(marketplace) };
    })
    .filter((x) => x.from.trim() !== x.to);
  if (!fixes.length) return null;
  const missing = [MIN_PAYOUT, FINAL_COST].filter((n) => !named(headers, n));
  for (const x of fixes) if (!named(headers, `${x.marketplace}_${SETTLEMENT}`)) missing.push(`${x.marketplace}_${SETTLEMENT}`);
  const problem = missing.length ? `There is no ${missing.map((n) => `“${n}”`).join(', ')} header to read` : '';
  return { fixes, problem };
}

// The update done — the config as it is when there is nothing to do.
export function withLowSettlementAmountFix(config, plan = lowSettlementAmountPlan(config)) {
  if (!plan || plan.problem) return config;
  return plan.fixes.reduce((c, x) => withHeaderUpdate(c, x.header.id, { type: 'formula', formula: x.to }), config);
}
