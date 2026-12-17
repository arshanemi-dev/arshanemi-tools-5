import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { linkOf } from './marketplaceHeaderLinks';
import { withMarketplaceConfig } from './versionMarketplaces';

// Asked for on 2026-12-17 — the same number on every tab. A marketplace's
// settlement file has its order lines (a sheet with Order-Id mapped: Orders)
// and its other lines (Ads, Storage_Recall, Non_Order_SPF, Fines…). Two
// headers each held both, so a tab that keeps every line (Banking — one
// level, Transaction-Id) and one that hides the other lines (Quick P&L —
// SKU ID / Order-Id levels; Site Settlement — Deduction Id required) showed
// different totals:
//
//   - Order Wise Settlement → the order lines only: its mappings on the
//     other sheets come off;
//   - NEFT Wise Deductions → the other lines only: its mapping on an
//     order sheet comes off;
//   - Bank/NEFT Settlement (the whole payout) → the two added up:
//       IF(COUNT([Account Name], "<MP>*") > 0, SUM([<MP>_Order Wise Settlement]) + SUM([<MP>_NEFT Wise Deductions]), 1/0)
//     (no Ads Cost taken off — the Ads lines are in the deductions).
//
// Per marketplace — only one with a header of NEFT Wise Deductions (Flipkart;
// Meesho since v490 — its Ads Cost lines). Applied for Flipkart in v473;
// offered again for Meesho on 2026-12-17. Pure.

const ORDER_WISE = ['Order Wise Settlement'];
const DEDUCTIONS = ['NEFT Wise Deductions', 'NEFT Wise Settlement', 'Site Amount'];
const BANK = ['Bank/NEFT Settlement', 'Bank Settlement'];
const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourNamed = (headers, names) => headers.find((h) => !linkOf(h) && names.some((n) => norm(n) === norm(h.name))) || null;

export const bankFormula = (mp, orderWise, deductions) =>
  `IF(COUNT([Account Name], "${mp}*") > 0, SUM([${orderWise}]) + SUM([${deductions}]), 1/0)`;

// → null, or { tab: { name }, title, done, steps, marketplaces: [{ mp, off: Set(mapping), bank: { id, formula } | null }] }
export function settlementSplitPlan(config) {
  const headers = config?.headers || [];
  const ours = { ows: ourNamed(headers, ORDER_WISE), neft: ourNamed(headers, DEDUCTIONS), bank: ourNamed(headers, BANK) };
  if (!ours.ows || !ours.neft) return null;
  const subOf = (base, mpId) => (base ? headers.find((h) => linkOf(h)?.headerId === base.id && linkOf(h).marketplaceId === mpId) || null : null);
  const out = [];
  const steps = [];
  for (const mp of config.marketplaces || []) {
    const name = String(mp?.name ?? mp?.marketplaceName ?? '').trim();
    const ows = subOf(ours.ows, mp.id);
    const neft = subOf(ours.neft, mp.id);
    if (!name || !ows || !neft) continue;
    const off = new Set();
    const owsOff = [];
    const neftOff = [];
    for (const slot of mp.fileSlots || []) {
      const maps = slot.mappings || [];
      // An order sheet: Order-Id — or its marketplace header (Meesho_Order-Id)
      // — mapped on it, or mapped on "any sheet" to a column it has
      // (Meesho: Sub Order No → Order-Id, on Order Payments).
      const isOrderId = (id) => id === RESERVED_HEADER_IDS.orderId || linkOf(headers.find((h) => h.id === id))?.headerId === RESERVED_HEADER_IDS.orderId;
      const columnsOf = (sheet) => (slot.sheets || []).find((sh) => sh?.name === sheet)?.headers || [];
      const orderSheet = (sheet) => maps.some((m) => isOrderId(m.headerId) && (m.sheet ? m.sheet === sheet : columnsOf(sheet).includes(m.sheetHeader)));
      for (const m of maps) {
        if (m.headerId === ows.id && !orderSheet(m.sheet)) { off.add(m); owsOff.push(m.sheet); }
        if (m.headerId === neft.id && orderSheet(m.sheet)) { off.add(m); neftOff.push(m.sheet); }
      }
    }
    const bankSub = subOf(ours.bank, mp.id);
    const want = bankSub ? bankFormula(name, ows.name, neft.name) : null;
    const bank = bankSub && bankSub.formula !== want ? { id: bankSub.id, formula: want } : null;
    if (!off.size && !bank) continue;
    if (owsOff.length) steps.push(`${ows.name}: order lines only — off ${owsOff.join(', ')}`);
    if (neftOff.length) steps.push(`${neft.name}: other lines only — off ${neftOff.join(', ')}`);
    if (bank) steps.push(`${bankSub.name} = ${ows.name} + ${neft.name}`);
    out.push({ mp, off, bank });
  }
  if (!out.length) return null;
  return { tab: { name: 'Settlement headers' }, title: 'Fix: same settlement numbers on every tab', done: 'Settlement headers fixed', steps, marketplaces: out };
}

export function withSettlementSplit(config, plan = settlementSplitPlan(config)) {
  if (!plan) return config;
  let next = config;
  for (const { mp, off, bank } of plan.marketplaces) {
    if (off.size) {
      next = withMarketplaceConfig(next, mp.id, (mc) => ({
        ...mc,
        fileSlots: mc.fileSlots.map((slot) => ({ ...slot, mappings: (slot.mappings || []).filter((m) => !off.has(m)) })),
      }));
    }
    if (bank) next = { ...next, headers: next.headers.map((h) => (h.id === bank.id ? { ...h, formula: bank.formula } : h)) };
  }
  return next;
}
