import { AGGREGATE_BUILTIN_NAMES, capWords, makeHeader, makeOverviewTab, makeTitleCard, refsIn } from '@/data/templateSchema';
import { splitHeaderNote } from '@/lib/sheet/headerNote';
import { withCleanup } from './headerCleanup';
import { isOurHeader, withHeaderUpdate } from './headerUsage';
import { marketplaceColumns, withAddedMappings } from './marketplaceHeaders';
import {
  finalHeaderName, linkOf, linkedHeadersOf, marketplaceHeaderPatch, withMarketplaceHeaderAdded, withOurHeaderAdded,
} from './marketplaceHeaderLinks';
import { marketplaceConfigOf, withMarketplaceConfig } from './versionMarketplaces';
import { withoutTitleCard } from './sectionItems';

// Template Settings › Header › P&L Check — what to change in the headers so
// the profit & loss works on Meesho, Flipkart and Myntra (Amazon is left
// out), worked out against the config being edited, by header name:
//
//   formula      a marketplace header's formula — a count, an amount, a P&L step
//   mapping      a sheet column a header should read
//   new          an Our Header (and its marketplace headers) the P&L needs
//   shared       an Our Header's own formula (one for every marketplace)
//   format / description / rename — on an Our Header
//   cleanup      a header that does nothing — listed with why, deleted only
//                when the admin presses its Delete
//
// Nothing is applied by itself: planPnlReview(config) lists only what is
// still different from the suggestion, and withPnlChanges(config, ids)
// applies the ticked ones (plus what they need). Pure.
//
// Two engine facts every formula here is written for (lib/profitLoss/
// resolveTemplate.js, tests/pnlReview.test.mjs):
//  1. An Our Header mapped to its marketplace headers takes, on each sheet
//     row, the FIRST of them with a value. COUNT / SUM give 0 — a value — on
//     another marketplace's rows too, so a plain COUNT on Meesho's header
//     hides Flipkart's and Myntra's. Every count / sum below only answers on
//     its own marketplace's rows (`only` — by the Account Name every row is
//     tagged with at upload, "Meesho_<Brand>"); anywhere else it is blank and
//     the next marketplace's header is read.
//  2. A formula that reads a blank header is blank, but SUM / COUNT of
//     nothing is 0 — so amounts are read with SUM([..]).

const key = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const norm = (s) => String(s ?? '').trim().toLowerCase();
const sameFormula = (a, b) => {
  const flat = (f) => String(f ?? '').trim().replace(/^=/, '').replace(/[\s()]/g, '').toLowerCase();
  return flat(a) === flat(b);
};
const q = (v) => `"${v}"`;

// ── the marketplaces ──────────────────────────────────────────────────────

export const PNL_MARKETPLACES = ['meesho', 'flipkart', 'myntra'];
const LABEL = { meesho: 'Meesho', flipkart: 'Flipkart', myntra: 'Myntra' };

function marketplacesOf(config) {
  const out = {};
  for (const k of PNL_MARKETPLACES) {
    const m = (config?.marketplaces || []).find((x) => key(x.name).startsWith(k));
    out[k] = m ? { key: k, id: m.id, name: m.name } : null;
  }
  return out;
}

// How each marketplace's files say what happened to an order (checked
// against the sample reports in `payment tamplate/`):
//  Meesho   Status ← Live Order Status (Payment) / Reason for Credit Entry
//           (Order File): Delivered · Return · RTO / RTO_COMPLETE · Exchange /
//           DOOR_STEP_EXCHANGED · Cancelled · Lost · Shipped
//  Flipkart Status ← order_item_status (Order report): CANCELLED …;
//           Return Type ← Return Type (Settled): Customer Return · Logistics
//           Return (= RTO)
//  Myntra   Status ← order status: C (delivered) · F (cancelled) · RTO;
//           Return Type ← type (returns reports): Return · RTO
// Each line: [header (without the marketplace), ...values].
const WORDS = {
  meesho: {
    cancelled: [['Status', 'Cancelled']],
    rto: [['Status', 'rto*']],
    customerReturn: [['Status', 'Return']],
    exchange: [['Status', '*exchange*']],
    lost: [['Status', 'Lost']],
    cameBack: [['Status', 'Cancelled', 'Return', 'rto*']],
    notDispatched: [['Status', 'Cancelled']],
  },
  flipkart: {
    cancelled: [['Status', 'Cancelled']],
    rto: [['Return Type', 'Logistics Return']],
    customerReturn: [['Return Type', 'Customer Return']],
    exchange: [['Return Type', '*replace*', '*exchange*']],
    lost: [['Status', 'Lost']],
    cameBack: [['Status', 'Cancelled'], ['Return Type', 'Customer Return', 'Logistics Return']],
    notDispatched: [['Status', 'Cancelled']],
  },
  myntra: {
    cancelled: [['Status', 'F']],
    rto: [['Status', 'RTO']],
    customerReturn: [['Return Type', 'Return']],
    exchange: [['Return Type', '*exchange*']],
    lost: [['Status', 'Lost']],
    cameBack: [['Status', 'F', 'RTO'], ['Return Type', 'Return']],
    notDispatched: [['Status', 'F']],
  },
};

// ── formulas ──────────────────────────────────────────────────────────────

// `@X` → this marketplace's own header for X ("Meesho_X").
const at = (mp, text) => text.replace(/\[@([^[\]]+)\]/g, (_, base) => `[${finalHeaderName(mp.name, base)}]`);
// Answers on this marketplace's rows only — blank on any other's (see fact 1).
const only = (mp, expr) => `IF(COUNT([Account Name], ${q(`${mp.name}*`)}) > 0, ${expr}, 1/0)`;
const countOf = (lines) => lines.map(([col, ...v]) => `COUNT([@${col}], ${v.map(q).join(', ')})`).join('+');
const sumWhere = (header, lines) => lines.map(([col, ...v]) => `-SUM([${header}], [@${col}], ${v.map(q).join(', ')})`).join('');

// What each Our Header is on each marketplace. `when` = the marketplaces it is
// written for (all three when left out); a function gets (mp, words).
const SUB_FORMULAS = [
  // ── order counts ──
  {
    base: 'All Orders',
    // Myntra's returns reports also hold returns of last month's orders,
    // which are not in this month's Seller Orders report — only rows with an
    // order status are this month's orders.
    f: (mp) => only(mp, mp.key === 'myntra' ? 'COUNT([@Status])' : 'COUNT([Order-Id])'),
    why: (mp) => (mp.key === 'myntra'
      ? 'Counts only Myntra’s orders — the rows with an order status (the returns reports also hold returns of earlier orders).'
      : `Counts only ${mp.name}’s orders.`),
  },
  { base: 'Cancelled', f: (mp, w) => only(mp, countOf(w.cancelled)), why: 'Cancelled orders, in this marketplace’s own status words.' },
  { base: 'Dispatch Order', f: () => '[@All Orders]-[@Cancelled]', why: 'Orders that left the godown.' },
  { base: 'RTO', f: (mp, w) => only(mp, countOf(w.rto)), why: 'Orders the courier brought back.' },
  { base: 'Delivered', f: () => '[@Dispatch Order]-[@RTO]', why: 'Dispatched orders that reached the customer.' },
  { base: 'Customer Return', f: (mp, w) => only(mp, countOf(w.customerReturn)), why: 'Orders the customer sent back.' },
  { base: 'Exchange', f: (mp, w) => only(mp, countOf(w.exchange)), why: 'Orders exchanged by the customer.' },
  { base: 'Lost', f: (mp, w) => only(mp, countOf(w.lost)), why: 'Orders lost by the courier / marketplace.' },
  { base: 'Net Order', f: () => '[@Delivered]-[@Customer Return]-[@Exchange]-[@Lost]', why: 'Orders that stayed sold.' },
  { base: 'Dispatch to Cust Return %', f: () => '([@Customer Return]*100)/[@Dispatch Order]', why: 'Customer returns out of dispatched orders.' },
  { base: 'Delivered Cust Return %', f: () => '([@Customer Return]*100)/[@Delivered]', why: 'Customer returns out of delivered orders.' },
  { base: 'Dispatch Contribution %', f: () => '([@Dispatch Order]*100)/TOTAL([@All Orders])', why: 'This row’s dispatched orders out of all the table’s orders.' },

  // ── amounts ──
  {
    base: 'Net Sales',
    f: (mp) => (mp.key === 'myntra'
      ? only(mp, 'SUM([@Dispatch Amount], [@Status], "C")-SUM([@Dispatch Amount], [@Return Type], "Return")')
      : only(mp, 'SUM([@Dispatch Amount])+SUM([@Return Amount])')),
    why: (mp) => (mp.key === 'myntra'
      ? 'Myntra: amount of delivered orders (C) minus customer returns.'
      : `${mp.name} writes the return amount as a minus (−341.6), so it is ADDED: sale + return. Dispatch − Return counted every return twice.`),
  },
  { base: 'Shipping Cost', when: ['meesho', 'flipkart'], f: (mp) => only(mp, 'SUM([@Forward Shipping Cost])+SUM([@Return Shipping Cost])'), why: 'Forward + return shipping (a minus — charged to you).' },
  {
    base: 'MP Fees Order Wise',
    when: ['meesho', 'flipkart'],
    f: (mp) => (mp.key === 'meesho'
      ? only(mp, 'SUM([@Order Wise Settlement])-SUM([@Dispatch Amount])-SUM([@Return Amount])-SUM([@TCS In])-SUM([@TDS In])-SUM([@Claim Amount])-SUM([@Compensation])-SUM([@Forward Shipping Cost])-SUM([@Return Shipping Cost])')
      : only(mp, 'SUM([@Total MP Fees])-SUM([@Forward Shipping Cost])-SUM([@Return Shipping Cost])')),
    why: (mp) => (mp.key === 'meesho'
      ? 'Every Meesho fee on the order (commission, fixed, warehousing, gold / mall, return premium, other charges): the settlement minus sale, return, TCS, TDS, claims, compensation and shipping — Meesho’s own Final Settlement formula, turned round.'
      : 'Flipkart’s Marketplace Fee without its shipping fees (those are in Shipping Cost).'),
  },
  { base: 'Marketplace GST In', when: ['meesho'], f: () => '([@MP Fees Order Wise]+[@Shipping Cost])*18/118', why: 'Meesho’s fees include 18% GST — this is that GST (a minus), which you claim back. Flipkart gives it as its own column.' },
  { base: 'Selling GST Out', when: ['meesho', 'flipkart'], f: () => '[@Net Sales]*AVG([Product GST %])/(100+AVG([Product GST %]))', why: 'The GST inside the net sales, at the product’s GST % (blank where no row has a GST %).' },
  { base: 'Sold Product Cost', f: (mp, w) => only(mp, `SUM([Product Cost])${sumWhere('Product Cost', w.cameBack)}`), why: 'Product Cost of the orders that did not come back — cancelled, RTO and returned stock comes back, so it is not a cost.' },
  { base: 'Dispatched Office Expense', f: (mp, w) => only(mp, `SUM([Office Expense (Per Order)])${sumWhere('Office Expense (Per Order)', w.notDispatched)}`), why: 'Office Expense (Per Order) of the dispatched orders only — a cancelled order was never packed.' },
  { base: 'Sold Product GST In', f: (mp, w) => only(mp, `SUM([Product GST In])${sumWhere('Product GST In', w.cameBack)}`), why: 'GST paid on the products that were sold — the purchase GST you claim back.' },
  {
    base: 'Tax Ledger',
    when: ['meesho', 'flipkart'],
    f: (mp) => (mp.key === 'meesho'
      ? '[@Sold Product GST In]-SUM([@TCS In])-SUM([@TDS In])-[@Marketplace GST In]-[@Selling GST Out]'
      : '[@Sold Product GST In]-SUM([@TCS In])-SUM([@TDS In])-SUM([@Marketplace GST In])-[@Selling GST Out]'),
    why: 'TCS, TDS and the GST on fees are cut as minus amounts — you get them back, so they are turned to plus; add the GST on sold products, take off the GST on sales. Plus = money back to you.',
  },
  { base: 'P&L Before EXP', when: ['meesho', 'flipkart'], f: () => 'SUM([@Order Wise Settlement])-[@Sold Product Cost]', why: 'Settlement minus the cost of what was sold — not of cancelled / RTO / returned orders.' },
  { base: 'P&L Before Tax', when: ['meesho', 'flipkart'], f: () => '[@P&L Before EXP]-[@Dispatched Office Expense]', why: 'Minus the office expense of dispatched orders.' },
  { base: 'P&L', when: ['meesho', 'flipkart'], f: () => '[@P&L Before Tax]+[@Tax Ledger]', why: 'Plus the Tax Ledger (TCS, TDS, GST you get back, less GST you pay).' },
  { base: 'Final P&L', when: ['meesho', 'flipkart'], f: () => '[@P&L]', why: 'Claims, compensation and recoveries are already inside the settlement — nothing more to add per order. Ads: see Final P&L After Ads.' },
  { base: 'FP&L Per Order (Dispatched)', when: ['meesho', 'flipkart'], f: () => '[@Final P&L]/[@Dispatch Order]', why: 'This row’s Final P&L per dispatched order. TOTAL([Final P&L]) divided the WHOLE table’s P&L by one row’s orders.' },
  { base: 'Profit Contribution %', when: ['meesho', 'flipkart'], f: () => '([@Final P&L]*100)/TOTAL([@Final P&L])', why: 'This row’s share of the table’s Final P&L.' },
  { base: 'Claim P&L', when: ['meesho'], f: (mp) => only(mp, 'SUM([@Claim Amount])-SUM([Product Cost], [@Claims Reason])'), why: 'Claims received minus the product cost of the claimed orders (their stock came back damaged / wrong). It read “Total Cost”, which nothing fills — always blank.' },
];

// ── column mappings (sheet column → header), per marketplace ──────────────
// `header` '@X' = the marketplace's own header for X; else an Our Header.
// `sheets` = the sheet names a column may come from (any when left out).
const MAPPINGS = {
  meesho: [
    { header: '@Status', columns: ['Reason for Credit Entry'], sheets: ['Sheet1'], why: 'Cancelled orders are only in the Order File (342 in the sample, 3 in the Payment file) — without this they have no status and are never counted as cancelled.' },
    { header: '@Order Wise Settlement', columns: ['Final Settlement Amount'], sheets: ['Order Payments'], why: 'Mapped only to the Our Header today, so Meesho_Order Wise Settlement is blank and every Meesho P&L formula after it is blank too.' },
    { header: '@Commission Fees', columns: ['Meesho Commission (Incl. GST)'], sheets: ['Order Payments'], why: 'Meesho_Commission Fees reads nothing yet.' },
    { header: '@Waivers', columns: ['Waivers (Excl. GST)'], sheets: ['Order Payments'], why: 'Meesho_Waivers reads nothing yet.' },
  ],
  flipkart: [
    { header: 'Order-Id', columns: ['Order item ID', 'order_item_id'], sheets: ['Orders'], why: 'The item id is in both Flipkart files — what joins a settlement row to its order row (one Order ID can hold several items).' },
    { header: 'Transaction-Id', columns: ['NEFT ID'], sheets: ['Orders'], why: 'The payout (NEFT) each order was paid in.' },
    { header: '@Status', columns: ['order_item_status'], sheets: ['Orders'], why: 'Order status from the Orders report.' },
    { header: '@Return Type', columns: ['Return Type'], sheets: ['Orders'], why: 'Customer Return / Logistics Return (RTO) — what the return counts read.' },
    { header: '@SKU ID', columns: ['Seller SKU', 'sku'], sheets: ['Orders'] },
    { header: '@Qty', columns: ['Quantity', 'quantity'], sheets: ['Orders'] },
    { header: '@Order Date', columns: ['Order Date', 'order_date'], sheets: ['Orders'] },
    { header: '@Settlement Date', columns: ['Payment Date'], sheets: ['Orders'] },
    { header: '@Dispatch Amount', columns: ['Sale Amount (Rs.)'], sheets: ['Orders'] },
    { header: '@Return Amount', columns: ['Refund (Rs.)'], sheets: ['Orders'], why: 'Flipkart writes refunds as a minus, like Meesho.' },
    { header: '@Order Wise Settlement', columns: ['Bank Settlement Value (Rs.)'], sheets: ['Orders'] },
    { header: '@TCS In', columns: ['TCS (Rs.)'], sheets: ['Orders'] },
    { header: '@TDS In', columns: ['TDS (Rs.)'], sheets: ['Orders'] },
    { header: '@Marketplace GST In', columns: ['GST on MP Fees (Rs.)'], sheets: ['Orders'] },
    { header: '@Total MP Fees', columns: ['Marketplace Fee (Rs.)'], sheets: ['Orders'] },
    { header: '@Forward Shipping Cost', columns: ['Shipping Fee (Rs.)'], sheets: ['Orders'] },
    { header: '@Return Shipping Cost', columns: ['Reverse Shipping Fee (Rs.)'], sheets: ['Orders'] },
    { header: '@Claim Amount', columns: ['Protection Fund (Rs.)'], sheets: ['Orders'] },
    { header: 'Product GST %', columns: ['Item GST Rate (%)'], sheets: ['Orders'], why: 'For Selling GST Out.' },
  ],
  myntra: [
    { header: 'Order-Id', columns: ['seller_order_id'], why: 'So a return in the returns reports joins its order (the Seller Orders report’s “seller order id” is mapped already).' },
    { header: '@Status', columns: ['order status'], why: 'C = delivered, F = cancelled, RTO — checked in the sample (every C has a delivered date, every F a cancel date).' },
    { header: '@Return Type', columns: ['type'], why: 'Return / RTO, from the returns reports.' },
    { header: '@Dispatch Amount', columns: ['final amount'] },
    { header: '@Order Date', columns: ['created on'], why: '“packed on” is mapped as the order date today — “created on” is when the order was placed.' },
  ],
};

// ── new Our Headers ───────────────────────────────────────────────────────
const NEW_HEADERS = [
  { name: 'Sold Product Cost', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'Product Cost of the orders that did not come back — cancelled, RTO and returned orders are left out, because their stock comes back.', why: 'P&L Before EXP took the Product Cost of EVERY order — cancelled, RTO and returned ones too.' },
  { name: 'Dispatched Office Expense', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'Office Expense (Per Order) of the dispatched orders — cancelled orders are left out.', why: 'P&L Before Tax took the office expense of every order, cancelled ones too.' },
  { name: 'Sold Product GST In', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'GST paid on the products that were sold (cancelled, RTO and returned orders left out) — claimed back in the Tax Ledger.', why: 'For the Tax Ledger.' },
  { name: 'Return Type', type: 'text', format: 'text', subs: ['flipkart', 'myntra'], description: 'Why an order came back — Flipkart: Customer Return / Logistics Return (RTO); Myntra: Return / RTO.', why: 'Flipkart and Myntra say RTO and customer return in their own column, not in the status.' },
  { name: 'Ads Cost', type: 'number', format: 'money', primitive: 'adsCost', subs: [], description: 'Ads spend shared onto the orders: Meesho’s Ads Cost tab by payment date, plus any Ads % set on the dashboard.', why: 'Ad money is cut from the payout, not per order — the dashboard shares it out per SKU; this header shows that share.' },
  { name: 'Final P&L After Ads', type: 'formula', format: 'money', formula: '[Final P&L]-[Ads Cost]', subs: [], description: 'Final P&L minus the ads spend shared onto these orders.', needsNew: ['Ads Cost'], why: 'Profit after ads.' },
];

// Our Headers' own formulas — one for every marketplace.
const SHARED_FORMULAS = [
  { name: 'Dispatch To RTO %', formula: '([RTO]*100)/[Dispatch Order]', why: 'It read Meesho’s headers only, so it was blank on Flipkart and Myntra rows. RTO and Dispatch Order already hold each marketplace’s own count.' },
  { name: 'Pending Duration', formula: 'TODAY()-[Order Date]', why: '“=[MS_…]=[FL_…]=…” compares the four with each other (1 or 0); MS_Pending Duration wrote “Today date”, which isn’t a formula word. Days since the order date, for every marketplace.' },
];

// ── Title Cards ───────────────────────────────────────────────────────────
// A card is worked out over the whole table: [X] is X's Total (every row
// added up) — right for an amount or a count, wrong for a % (adding up
// percentages means nothing), so every % card divides two totals itself.
// The sub value is the line under the main one: here a share — of net
// sales for an amount, of the orders it comes from for a count. `from` = the
// card's older names (it is renamed); `show` = the Overview whose card band
// it belongs in (BANDS — new cards are put there; the band is put in P&L order).
const share = (x, of) => `(${x}*100)/${of}`;
const absShare = (x, of) => `(ABS(${x})*100)/${of}`;
const v = (formula, format) => ({ type: 'formula', formula, format });
const CARDS = [
  // ── amounts, in P&L order ──
  { name: 'Net Sales', main: v('[Net Sales]', 'money'), sub: v('[Net Order]', 'int'), description: 'Sale amount minus returned amount. Under it: orders that stayed sold.', show: 'pnl' },
  { name: 'Dispatch Amount', main: v('[Dispatch Amount]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Sale amount of the orders. Under it: dispatched orders.', show: 'pnl' },
  { name: 'Return Amount', main: v('[Return Amount]', 'money'), sub: v(absShare('[Return Amount]', '[Dispatch Amount]'), 'pct'), description: 'Amount of the returned orders (a minus). Under it: % of the sale amount.', show: 'pnl' },
  { name: 'Order Wise Settlement', main: v('[Order Wise Settlement]', 'money'), sub: v(share('[Order Wise Settlement]', '[Net Sales]'), 'pct'), description: 'What the marketplace pays for the orders. Under it: % of net sales.', show: 'pnl' },
  { name: 'MP Fees', main: v('[MP Fees Order Wise]', 'money'), sub: v(absShare('[MP Fees Order Wise]', '[Net Sales]'), 'pct'), description: 'Every marketplace fee on the orders, without shipping (a minus). Under it: % of net sales.', show: 'pnl' },
  { name: 'Shipping Fees', main: v('[Shipping Cost]', 'money'), sub: v(absShare('[Shipping Cost]', '[Net Sales]'), 'pct'), description: 'Forward + return shipping (a minus). Under it: % of net sales.', show: 'pnl' },
  { name: 'Product Cost', main: v('[Sold Product Cost]', 'money'), sub: v(share('[Sold Product Cost]', '[Net Sales]'), 'pct'), description: 'Product cost of the orders that did not come back. Under it: % of net sales.', show: 'pnl' },
  { name: 'Other Office Exp', main: v('[Dispatched Office Expense]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Office expense of the dispatched orders. Under it: dispatched orders.', show: 'pnl' },
  { name: 'P&L Before Exp', main: v('[P&L Before EXP]', 'money'), sub: v(share('[P&L Before EXP]', '[Net Sales]'), 'pct'), description: 'Settlement − product cost. Under it: % of net sales.', show: 'pnl' },
  { name: 'P&L Before Tax', main: v('[P&L Before Tax]', 'money'), sub: v(share('[P&L Before Tax]', '[Net Sales]'), 'pct'), description: 'P&L Before Exp − office expense. Under it: % of net sales.', show: 'pnl' },
  { name: 'Tax Ledger', from: ['Tax ladger'], main: v('[Tax Ledger]', 'money'), sub: v(share('[Tax Ledger]', '[Net Sales]'), 'pct'), description: 'TCS, TDS and GST you get back, less GST on sales. Plus = money back to you. Under it: % of net sales.', show: 'pnl' },
  { name: 'P&L', main: v('[P&L]', 'money'), sub: v(share('[P&L]', '[Net Sales]'), 'pct'), description: 'P&L Before Tax + Tax Ledger. Under it: % of net sales.', show: 'pnl' },
  { name: 'Final P&L', main: v('[Final P&L]', 'money'), sub: v(share('[Final P&L]', '[Net Sales]'), 'pct'), description: 'Profit / loss of the orders. Under it: margin — % of net sales.', show: 'pnl' },
  { name: 'AD Cost', main: v('[Ads Cost]', 'money'), sub: v(share('[Ads Cost]', '[Net Sales]'), 'pct'), description: 'Ads spend shared onto the orders. Under it: % of net sales.', show: 'pnl' },
  { name: 'Final P&L After Ads', main: v('[Final P&L After Ads]', 'money'), sub: v(share('[Final P&L After Ads]', '[Net Sales]'), 'pct'), description: 'Final P&L minus the ads spend. Under it: margin after ads — % of net sales.', show: 'pnl' },
  { name: 'Avg P&L / Order', main: v('[Final P&L]/[Dispatch Order]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Final P&L per dispatched order. Under it: dispatched orders.', show: 'pnl' },
  { name: 'TCS & TDS Credit', main: v('0-[TCS In]-[TDS In]', 'money'), sub: v('', 'int'), description: 'TCS + TDS the marketplaces cut — you claim it back.', show: 'pnl' },
  { name: 'Bank Settlement', main: v('[Order Wise Settlement]-[Ads Cost]', 'money'), sub: v('', 'int'), description: 'Settlement minus the ads cut from the payout (and any Ads % set on the dashboard).', show: 'pnl' },
  { name: 'Unsettled Amount', from: ['Unsettle Amount'], main: v('[Unsettled Amount]', 'money'), sub: v('', 'int'), description: 'Amount not paid yet by the marketplace.', show: 'pnl' },
  // ── order counts ──
  { name: 'All Orders', main: v('[All Orders]', 'int'), sub: v('[Qty]', 'int'), description: 'Every order. Under it: units.', show: 'orders' },
  { name: 'Cancelled', main: v('[Cancelled]', 'int'), sub: v(share('[Cancelled]', '[All Orders]'), 'pct'), description: 'Cancelled before dispatch. Under it: % of all orders.', show: 'orders' },
  { name: 'Dispatch Order', main: v('[Dispatch Order]', 'int'), sub: v(share('[Dispatch Order]', '[All Orders]'), 'pct'), description: 'Orders that left the godown. Under it: % of all orders.', show: 'orders' },
  { name: 'RTO', main: v('[RTO]', 'int'), sub: v(share('[RTO]', '[Dispatch Order]'), 'pct'), description: 'Brought back by the courier. Under it: % of dispatched.', show: 'orders' },
  { name: 'Delivered', main: v('[Delivered]', 'int'), sub: v(share('[Delivered]', '[Dispatch Order]'), 'pct'), description: 'Reached the customer. Under it: % of dispatched.', show: 'orders' },
  { name: 'Customer Return', main: v('[Customer Return]', 'int'), sub: v(share('[Customer Return]', '[Delivered]'), 'pct'), description: 'Sent back by the customer. Under it: % of delivered.', show: 'orders' },
  { name: 'Exchange', main: v('[Exchange]', 'int'), sub: v(share('[Exchange]', '[Delivered]'), 'pct'), description: 'Exchanged by the customer. Under it: % of delivered.', show: 'orders' },
  { name: 'Lost', main: v('[Lost]', 'int'), sub: v(share('[Lost]', '[Dispatch Order]'), 'pct'), description: 'Lost by the courier / marketplace. Under it: % of dispatched.', show: 'orders' },
  { name: 'Net Order', main: v('[Net Order]', 'int'), sub: v(share('[Net Order]', '[All Orders]'), 'pct'), description: 'Orders that stayed sold. Under it: % of all orders.', show: 'orders' },
  { name: 'Dispatch To RTO %', main: v(share('[RTO]', '[Dispatch Order]'), 'pct'), sub: v('[RTO]', 'int'), description: 'RTO out of dispatched orders. Under it: RTO orders.', show: 'orders' },
  { name: 'Dispatch Cust Return %', main: v(share('[Customer Return]', '[Dispatch Order]'), 'pct'), sub: v('[Customer Return]', 'int'), description: 'Customer returns out of dispatched orders. Under it: returns.', show: 'orders' },
  { name: 'Delivered Cust Return %', main: v(share('[Customer Return]', '[Delivered]'), 'pct'), sub: v('[Delivered]', 'int'), description: 'Customer returns out of delivered orders. Under it: delivered.', show: 'orders' },
  { name: 'Total Return %', main: v(share('([RTO]+[Customer Return])', '[Dispatch Order]'), 'pct'), sub: v('[RTO]+[Customer Return]', 'int'), description: 'RTO + customer returns out of dispatched orders. Under it: how many came back.', show: 'orders' },
  { name: 'Qty', main: v('[Qty]', 'int'), sub: v('', 'int'), description: 'Units ordered.', show: 'orders' },
  { name: 'Unsettled Order', from: ['Unsettle Order'], main: v('COUNT([Order-Id])-COUNT([Transaction-Id])-[Cancelled]', 'int'), sub: v('', 'int'), description: 'Orders with no payment yet (no Transaction-Id), cancelled ones left out.', show: 'orders' },
];
// Which Overview each band is, and its cards in order.
const BANDS = {
  pnl: { overview: 'Quick P&L', title: 'Quick P&L' },
  orders: { overview: 'Quick Order Analysis', title: 'Quick Order Analysis' },
};
// Cards that only show something nothing fills any more.
const CARD_CLEANUP = [
  { name: 'Other MP Fees', why: 'It would show Other MP Fees Order Wise, which nothing fills — every fee is in MP Fees.' },
];

// ── Overview Tabs ─────────────────────────────────────────────────────────
// Two general Overviews over every marketplace, with every Our Header as a
// column (`levels` = the unique-value hierarchy, by header name):
const OVERVIEWS = [
  { name: 'General Order Wise', levels: ['Order-Id', 'Transaction-Id'], icon: 'ListOrdered' },
  { name: 'General SKU Wise', levels: ['SKU ID', 'Order-Id', 'Transaction-Id'], icon: 'Boxes' },
];
// The order Our Headers are put in as columns: who / what / when, the
// counts, the amounts and the P&L step by step, the %, the review — then
// every other Our Header as the config lists them.
const COLUMN_ORDER = [
  'Account Name', 'SKU ID', 'Size', 'Master SKU', 'Status', 'Return Type', 'Order Date', 'Settlement Date', 'Pending Duration', 'State', 'Qty',
  'All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Customer Return', 'Exchange', 'Lost', 'Net Order',
  'Dispatch Amount', 'Return Amount', 'Net Sales', 'Order Wise Settlement', 'MP Fees Order Wise', 'Shipping Cost', 'Forward Shipping Cost', 'Return Shipping Cost', 'Claim Amount',
  'Product Cost', 'Sold Product Cost', 'Final Product Cost', 'Product GST %', 'Office Expense (Per Order)', 'Dispatched Office Expense', 'P&L Before EXP', 'P&L Before Tax',
  'TCS In', 'TDS In', 'Marketplace GST In', 'Product GST In', 'Sold Product GST In', 'Selling GST Out', 'Tax Ledger', 'P&L', 'Final P&L', 'Claim P&L', 'Ads Cost', 'Final P&L After Ads',
  'FP&L Per Order (Dispatched)', 'Profit Contribution %', 'Dispatch Contribution %', 'Dispatch To RTO %', 'Dispatch to Cust Return %', 'Delivered Cust Return %',
  'Unsettled Amount', 'Bank Settlement', 'Review', 'Reason',
];
const rankOf = (name) => {
  const i = COLUMN_ORDER.findIndex((n) => norm(n) === norm(name));
  return i === -1 ? COLUMN_ORDER.length : i;
};
// Headers in column order (a stable sort — the rest keep the config's order).
const inColumnOrder = (list, nameOf = (h) => h.name) => list.map((h, i) => ({ h, i })).sort((a, b) => rankOf(nameOf(a.h)) - rankOf(nameOf(b.h)) || a.i - b.i).map((x) => x.h);
// Names Clean Up lists — never made into columns (a column would count as
// "used" and keep them off Clean Up's list).
const junkOf = (config) => new Set(cleanupList(config).remove.map((e) => norm(e.name)));

// Every Our Header to show as a column of a general Overview, in column order.
function ourColumns(config, levelIds) {
  const junk = junkOf(config);
  const list = (config.headers || []).filter((h) => isOurHeader(h) && !linkOf(h) && !levelIds.includes(h.id) && !junk.has(norm(h.name)) && !isAmazonName(h.name));
  return inColumnOrder(list).map((h) => h.id);
}
// A marketplace's own headers not yet in its Overview, in column order of
// their Our Header (those of a header on Clean Up's list left out).
function marketplaceColumnsMissing(config, mpId, overview) {
  const junk = junkOf(config);
  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  const have = new Set([...(overview.headerIds || []), ...(overview.hierarchyHeaderIds || [])]);
  const baseName = (h) => byId.get(linkOf(h).headerId)?.name || h.name;
  const list = (config.headers || []).filter((h) => linkOf(h)?.marketplaceId === mpId && !have.has(h.id) && !junk.has(norm(baseName(h))));
  return inColumnOrder(list, baseName).map((h) => h.id);
}

// Format of a non-formula Our Header, by what it holds.
const COUNT_NAMES = ['All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Exchange', 'Customer Return', 'Net Order', 'Qty'];
const TEXT_NAMES = ['Status', 'State', 'Order Source', 'AD Order', 'Claim Status', 'Compensation Reason', 'Claims Reason', 'Recovery Reason', 'Return Type'];
const MONEY_WORDS = /amount|cost|fees?|settlement|p&l|gst (in|out)|\btcs\b|\btds\b|ledger|\blost\b|claim|compensation|recovery|waivers|price|net sales/i;
// `name` = the Our Header's name (for a marketplace header, its Our Header's).
function formatFor(h, name) {
  if (h.type === 'date') return null; // a date shows as a date
  if (COUNT_NAMES.some((n) => norm(n) === norm(name))) return 'int';
  if (TEXT_NAMES.some((n) => norm(n) === norm(name)) || h.type === 'text' || h.type === 'alphanumeric') return 'text';
  if (/%$/.test(name.trim())) return 'pct';
  if (MONEY_WORDS.test(name)) return 'money';
  return null;
}
// Amazon is left out everywhere: "Amazon_X", "&AMA X", "AMA_X", "AMA+X", "AMA X".
function isAmazonName(name) { return /^(&?ama(?![a-z0-9])|&?ama_|amazon)/i.test(String(name ?? '').trim()); }
const isAmazon = (h) => isAmazonName(h?.name);

// Plain descriptions for the P&L headers.
const DESCRIPTIONS = {
  'Net Sales': 'Sale amount of the orders minus the amount of the returned orders (Meesho and Flipkart write returns as a minus).',
  'MP Fees Order Wise': 'Every marketplace fee on the order — commission, fixed, warehousing, platform and other charges — without shipping. A minus.',
  'Marketplace GST In': 'GST charged on the marketplace’s fees (a minus — cut from the payout). You claim it back as Input Tax Credit.',
  'TCS In': 'TCS cut by the marketplace (a minus). You claim it back.',
  'TDS In': 'TDS cut by the marketplace (a minus). You claim it back.',
  'Selling GST Out': 'GST inside the net sales, at the product’s GST % — what you pay.',
  'Tax Ledger': 'TCS + TDS + GST on fees (all cut by the marketplace, so turned to plus) + GST paid on sold products − GST on sales. Plus = money back to you.',
  'P&L Before EXP': 'Order Wise Settlement − product cost of the orders that did not come back.',
  'P&L Before Tax': 'P&L Before EXP − office expense of the dispatched orders (before the Tax Ledger).',
  'P&L': 'P&L Before Tax + Tax Ledger.',
  'Final P&L': 'P&L per order. Claims, compensation and recoveries are already inside the settlement; ads are in Final P&L After Ads.',
  'FP&L Per Order (Dispatched)': 'Final P&L ÷ dispatched orders.',
  'Dispatch to Cust Return %': 'Customer returns ÷ dispatched orders × 100.',
  'Dispatch To RTO %': 'RTO ÷ dispatched orders × 100.',
  'Pending Duration': 'Days since the order date.',
  'Product GST %': 'GST rate of the product, from the marketplace file.',
};

// Our Header names to put in Title Case (the rule: every word capitalised).
const RENAMES = [['Dispatch to Cust Return %', 'Dispatch To Cust Return %']];

// ── reading the config ────────────────────────────────────────────────────

const cardNamed = (config, name) => (config.titleCards || []).find((c) => norm(c.name) === norm(name)) || null;
// The card a CARDS line is about: by its name, else by an older name of it.
const cardFor = (config, spec) => cardNamed(config, spec.name) || (spec.from || []).map((n) => cardNamed(config, n)).find(Boolean) || null;
const ourNamed = (config, name) => (config.headers || []).find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;
const subOf = (config, baseName, mp) => {
  const base = ourNamed(config, baseName);
  return base ? linkedHeadersOf(config.headers, base.id).get(mp.id) || null : null;
};
const headerFor = (config, ref, mp) => (ref.startsWith('@') ? subOf(config, ref.slice(1), mp) : ourNamed(config, ref));

// The file columns of `mp` a mapping line names (by name — "Bank Settlement
// Value (Rs.) \n= SUM(J:R)" is "Bank Settlement Value (Rs.)" — and sheet).
function columnsFor(config, mp, line) {
  const entry = (config.marketplaces || []).find((m) => m.id === mp.id);
  const all = entry ? marketplaceColumns(marketplaceConfigOf(entry)) : [];
  const want = new Set(line.columns.map(key));
  return all.filter((c) => want.has(key(splitHeaderNote(c.name).label)) && (!line.sheets || line.sheets.some((s) => key(s) === key(c.sheet))));
}
// Which of `columns` the header already reads (that file, that sheet or any sheet).
function unmapped(config, mp, headerId, columns) {
  const entry = (config.marketplaces || []).find((m) => m.id === mp.id);
  const slots = new Map((entry?.fileSlots || []).map((s) => [s.id, s]));
  return columns.filter((c) => !(slots.get(c.slotId)?.mappings || []).some((m) => m.headerId === headerId
    && key(m.sheetHeader) === key(c.name) && (m.sheet == null || m.sheet === c.sheet)));
}

// ── applying ──────────────────────────────────────────────────────────────

const patchHeader = (config, id, patch) => ({ ...config, headers: config.headers.map((h) => (h.id === id ? { ...h, ...patch } : h)) });

function ensureSub(config, baseName, mp) {
  const base = ourNamed(config, baseName);
  if (!base) return { config, header: null };
  const have = linkedHeadersOf(config.headers, base.id).get(mp.id);
  if (have) return { config, header: have };
  return withMarketplaceHeaderAdded(config, base.id, mp.id, { description: base.description || '' });
}

function setSubFormula(config, baseName, mp, formula) {
  const made = ensureSub(config, baseName, mp);
  if (!made.header) return config;
  const base = ourNamed(made.config, baseName);
  const sub = made.config.headers.find((h) => h.id === made.header.id);
  return patchHeader(made.config, sub.id, marketplaceHeaderPatch(sub, base, { formula, description: sub.description || base.description || '', details: sub.details || '' }));
}

function addMapping(config, mp, line) {
  let next = config;
  let header = headerFor(next, line.header, mp);
  if (!header && line.header.startsWith('@')) {
    const made = ensureSub(next, line.header.slice(1), mp);
    next = made.config;
    header = made.header;
  }
  if (!header) return config;
  const cols = unmapped(next, mp, header.id, columnsFor(next, mp, line));
  if (!cols.length) return next;
  return withMarketplaceConfig(next, mp.id, (mc) => withAddedMappings(mc, header.id, cols));
}

function addNewHeader(config, spec, mps) {
  if (ourNamed(config, spec.name)) return config;
  const form = {
    ...makeHeader({ name: spec.name, type: spec.type, source: 'manual' }),
    format: spec.format,
    description: capWords(spec.description || ''),
    ...(spec.primitive ? { primitive: spec.primitive } : {}),
    ...(spec.formula ? { formula: spec.formula } : {}),
  };
  const ids = spec.subs.map((k) => mps[k]?.id).filter(Boolean);
  const out = withOurHeaderAdded(config, form, ids);
  return out.problem ? config : out.config;
}

// ── the plan ──────────────────────────────────────────────────────────────

// `filled` = Our Header names a suggestion of this plan fills (a column, a
// formula) — never listed here as doing nothing.
function cleanupList(config, filled = new Set()) {
  const headers = config.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  const used = new Map(); // id → where
  const note = (id, w) => used.set(id, [...new Set([...(used.get(id) || []), w])]);
  const names = new Map(headers.map((h) => [norm(h.name), h.id]));
  const refs = (f) => [...String(f || '').matchAll(/\[([^[\]]+)\]/g)].map((m) => names.get(norm(m[1]))).filter(Boolean);
  for (const h of headers) if (h.type === 'formula') for (const id of refs(h.formula)) if (id !== h.id) note(id, `formula of ${h.name}`);
  for (const c of config.titleCards || []) for (const v of [c.mainValue, c.subValue]) for (const id of refs(v?.formula)) note(id, `Title Card ${c.name}`);
  for (const t of config.tabs || []) for (const id of t.headerIds || []) note(id, `Tab ${t.name}`);
  for (const o of config.overviewTabs || []) for (const id of [...(o.headerIds || []), ...(o.hierarchyHeaderIds || [])]) note(id, `Overview ${o.name}`);
  const mapped = new Map();
  for (const m of config.marketplaces || []) for (const s of m.fileSlots || []) for (const x of s.mappings || []) mapped.set(x.headerId, (mapped.get(x.headerId) || 0) + 1);

  const out = [];
  const add = (h, why) => {
    if (!h || h.reserved || h.fixedKey || filled.has(norm(h.name)) || out.some((x) => x.id === h.id)) return;
    const subs = [...linkedHeadersOf(headers, h.id).values()];
    const family = [h, ...subs];
    out.push({
      id: h.id,
      name: h.name,
      subs: subs.map((s) => s.name),
      why,
      usedIn: [...new Set(family.flatMap((x) => used.get(x.id) || []))].filter((w) => !family.some((x) => w === `formula of ${x.name}`)),
      mapped: family.reduce((n, x) => n + (mapped.get(x.id) || 0), 0),
    });
  };
  const named = (n) => ourNamed(config, n);
  add(named('Satyam'), 'A test name — nothing fills it, nothing uses it.');
  add(named('1'), 'A test name — nothing fills it, nothing uses it.');
  const mix = named('Meesho Mix');
  if (mix) add(mix, `A Number header reading ${[...linkedHeadersOf(headers, mix.id).values()].reduce((n, s) => n + (mapped.get(s.id) || 0), 0)} unrelated Meesho columns (Catalog ID, Price Type, Product Name, Dispatch Date…) — it shows the first one with a value.`);
  const gst = named('GST CHECK');
  if (gst) add(gst, 'A check formula — AVG([Product GST %]) — and Product GST % is mapped to read it, so it reads itself.');
  for (const n of ['&MS Dispatch To RTO %', '&FL Dispatch To RTO %', '&MYN Dispatch To RTO %']) add(named(n), 'Dispatch To RTO % is a Formula header — it never reads these. With its formula fixed (P&L Check › All marketplaces) they are not needed.');
  for (const n of ['MS_Pending Duration', 'FL_Pending Duration', 'MYN_Pending Duration']) add(named(n), 'Pending Duration works itself out (TODAY() − Order Date) once its formula is fixed — not needed then.');
  add(named('Total Cost'), 'Nothing fills it; only the old Claim P&L formula read it.');
  add(named('Cancelled Amount'), 'A Number header with a formula it never uses (SUM([MS.Order Wise Settlement]… names a header that isn’t there).');
  add(named('AVG AD Cost'), 'Nothing fills it; only a formula that is never used (on a Number header) named it.');
  add(named('Claim Status'), 'Nothing fills it.');
  add(named('Other MP Fees Order Wise'), 'Nothing fills it — every fee is in MP Fees Order Wise.');
  const ad = named('AD Order');
  const src = named('Order Source');
  if (ad && src) add(ad, 'Reads the same Meesho column (Order source) as Order Source — the same thing twice.');
  add(named('P&L Per Order (Dispatched)'), 'Nothing fills it — FP&L Per Order (Dispatched) is the same idea and has its formulas.');
  add(named('Minimum Profit'), 'Nothing fills it (no formula, no column) — give it one, or delete it.');
  // Anything else that does nothing at all: no formula, no column, used nowhere — itself and every sub header.
  for (const h of headers) {
    if (linkOf(h) || h.reserved || h.fixedKey || h.primitive || isAmazon(h)) continue;
    const family = [h, ...linkedHeadersOf(headers, h.id).values()];
    const busy = family.some((x) => (x.type === 'formula' && String(x.formula || '').trim()) || mapped.get(x.id) || used.get(x.id)?.length);
    if (!busy) add(h, 'Nothing fills it and nothing uses it.');
  }
  // Links to headers that are gone (an Our Header's mapped sub headers).
  const dead = headers.filter((h) => (h.fromHeaders || []).some((id) => !byId.has(id)));
  // Title Cards that show something nothing fills.
  const shownWhere = (id) => [...(config.tabs || []), ...(config.overviewTabs || [])].filter((t) => (t.titleCardIds || []).includes(id)).map((t) => t.name);
  const cards = CARD_CLEANUP.map((x) => ({ ...x, card: cardNamed(config, x.name) })).filter((x) => x.card)
    .map((x) => ({ id: x.card.id, name: x.card.name, why: x.why, usedIn: shownWhere(x.card.id).map((n) => `shown in ${n}`) }));
  return {
    remove: out,
    deadLinks: dead.map((h) => ({ id: h.id, name: h.name, count: h.fromHeaders.filter((id) => !byId.has(id)).length })),
    cards,
  };
}

const NOTES = [
  { title: 'Myntra P&L', text: 'The Myntra reports in payment tamplate/ have no settlement amounts, so Myntra gets its counts, Net Sales and costs — not P&L Before EXP onwards. Add Myntra’s payment / settlement report as a file and the same P&L formulas as Flipkart’s can be written.' },
  { title: 'Unsettled Amount and Bank Settlement', text: 'Nothing fills them yet. Unsettled could be the Order File’s “Supplier Discounted Price” of orders with no Transaction-Id yet; Bank Settlement the payout per NEFT after ads. Tell me which you want.' },
  { title: 'Lost — a count or an amount?', text: 'Lost is formatted as money and described as a “value”, but its Meesho formula counts orders and Net Order subtracts it as a count. The counts here keep it a count — tell me if it should be an amount.' },
  { title: 'Marketplace header names', text: 'The app names a marketplace header “Meesho_<Our Header>” by itself after every edit, so a name like “MS. Order Date” would be put back. Changing that is a code change — tell me if you want it.' },
  { title: 'AD_ headers', text: 'AD_Views, AD_Clicks… — the rule says AD-Clicks, but a “-” in a name puts the header on Clean Up’s list. Left as they are.' },
  { title: 'Products returned damaged', text: 'Returned orders’ product cost is taken as stock back. Damaged / wrong returns show in Claim P&L (claim received − their product cost).' },
];

// → { marketplaces, batches: [{ key, title, text, items: [{ id, kind, title, current, next, why, needs: [ids] }] }], cleanup: { remove, deadLinks }, notes }
export function planPnlReview(config) {
  const mps = marketplacesOf(config);
  const live = PNL_MARKETPLACES.filter((k) => mps[k]);
  const items = new Map(); // id → item with apply()
  const batches = [];
  const batch = (k, title, text) => {
    const b = { key: k, title, text, items: [] };
    batches.push(b);
    return b;
  };
  const put = (b, item) => {
    items.set(item.id, item);
    b.items.push(item);
  };
  const newId = (name) => `new:${name}`;

  // New Our Headers first — the formulas below name them.
  const nb = batch('new', 'New headers the P&L needs', 'Each made as an Our Header with its marketplace headers, like Add Header does. Their formulas are in each marketplace’s batch below.');
  for (const spec of NEW_HEADERS) {
    if (ourNamed(config, spec.name)) continue;
    const subs = spec.subs.filter((k) => mps[k]);
    put(nb, {
      id: newId(spec.name),
      kind: 'new',
      title: spec.name,
      current: '—',
      next: `${spec.type === 'formula' ? `Formula: ${spec.formula}` : spec.primitive ? 'Number — filled by the dashboard (ads share)' : `${spec.type === 'text' ? 'Text' : 'Number'}`}${subs.length ? ` · with ${subs.map((k) => finalHeaderName(mps[k].name, spec.name)).join(', ')}` : ''}`,
      why: spec.why,
      needs: (spec.needsNew || []).filter((n) => !ourNamed(config, n)).map(newId),
      apply: (c) => addNewHeader(c, spec, marketplacesOf(c)),
    });
  }
  const needNew = (names) => names.filter((n) => !ourNamed(config, n) && items.has(newId(n))).map(newId);

  for (const k of live) {
    const mp = mps[k];
    const mapB = batch(`${k}-columns`, `${mp.name} — columns to read`, `Sheet columns of ${mp.name}’s files mapped into its headers — what the counts and amounts below read.`);
    for (const line of MAPPINGS[k]) {
      const baseName = line.header.replace(/^@/, '');
      const header = headerFor(config, line.header, mp);
      const isNewBase = line.header.startsWith('@') && !ourNamed(config, baseName);
      const cols = columnsFor(config, mp, line);
      const todo = header ? unmapped(config, mp, header.id, cols) : cols;
      if (!todo.length) continue;
      const target = line.header.startsWith('@') ? finalHeaderName(mp.name, baseName) : baseName;
      put(mapB, {
        id: `map:${k}:${line.header}`,
        kind: 'mapping',
        base: baseName,
        title: target,
        current: header ? `reads ${cols.length - todo.length ? `${cols.length - todo.length} of these` : 'none of these'}` : 'header not made yet',
        next: `read ${todo.map((c) => `${c.slotLabel} › ${c.sheet ?? 'any sheet'} › ${splitHeaderNote(c.name).label}`).join(' · ')}`,
        why: line.why || '',
        needs: isNewBase ? needNew([baseName]) : [],
        apply: (c) => addMapping(c, marketplacesOf(c)[k], line),
      });
    }

    // Mapping items of this marketplace by the header they fill — a formula
    // reading that header ticks its mapping too.
    const mapItemOf = new Map(mapB.items.map((it) => [norm(it.title), it.id]));
    const countB = batch(`${k}-counts`, `${mp.name} — order counts`, `Counted on ${mp.name}’s rows only, so the shared header shows each marketplace’s own count.`);
    const moneyB = batch(`${k}-money`, `${mp.name} — amounts and P&L`, k === 'myntra' ? 'Myntra’s files have no settlement amounts — its P&L steps wait for a Myntra payment report (see Open questions).' : `The P&L chain, step by step, from ${mp.name}’s settlement.`);
    for (const spec of SUB_FORMULAS) {
      if (spec.when && !spec.when.includes(k)) continue;
      const formula = at(mp, spec.f(mp, WORDS[k]));
      const sub = subOf(config, spec.base, mp);
      const baseExists = !!ourNamed(config, spec.base);
      if (sub && sub.type === 'formula' && sameFormula(sub.formula, formula)) continue;
      // The headers this formula names that P&L Check makes.
      const named = [...formula.matchAll(/\[([^[\]]+)\]/g)].map((m) => m[1]);
      const newBases = NEW_HEADERS.map((s) => s.name).filter((n) => n === spec.base || named.some((x) => norm(x) === norm(finalHeaderName(mp.name, n)) || norm(x) === norm(n)));
      if (!baseExists && !items.has(newId(spec.base))) continue;
      const isCount = COUNT_NAMES.includes(spec.base) || ['Lost', 'Dispatch to Cust Return %', 'Delivered Cust Return %', 'Dispatch Contribution %'].includes(spec.base);
      const mapNeeds = named.map((n) => mapItemOf.get(norm(n))).filter(Boolean);
      put(isCount ? countB : moneyB, {
        id: `f:${k}:${spec.base}`,
        kind: 'formula',
        base: spec.base,
        title: finalHeaderName(mp.name, spec.base),
        current: !sub ? 'not made yet' : sub.type === 'formula' ? sub.formula || '(empty formula)' : `${sub.type} — no formula`,
        next: formula,
        why: typeof spec.why === 'function' ? spec.why(mp) : spec.why,
        needs: [...new Set([...needNew(newBases), ...mapNeeds])],
        apply: (c) => setSubFormula(c, spec.base, marketplacesOf(c)[k], at(marketplacesOf(c)[k], spec.f(marketplacesOf(c)[k], WORDS[k]))),
      });
    }
  }

  const sb = batch('shared', 'All marketplaces — shared formulas', 'Our Headers that work themselves out the same way for every marketplace.');
  for (const s of SHARED_FORMULAS) {
    const h = ourNamed(config, s.name);
    if (!h || h.type !== 'formula' || sameFormula(h.formula, s.formula)) continue;
    put(sb, { id: `shared:${s.name}`, kind: 'shared', title: s.name, current: h.formula || '(empty)', next: s.formula, why: s.why, needs: [], apply: (c) => { const x = ourNamed(c, s.name); return x ? patchHeader(c, x.id, { formula: s.formula }) : c; } });
  }

  const fb = batch('format', 'Formats', 'Counts as whole numbers, amounts as money, text as text. Formula headers are left as they are.');
  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  for (const h of config.headers || []) {
    if (h.type === 'formula' || h.primitive || h.reserved || h.fixedKey || isAmazon(h)) continue;
    const want = formatFor(h, linkOf(h) ? byId.get(linkOf(h).headerId)?.name || h.name : h.name);
    if (!want || want === h.format) continue;
    put(fb, { id: `format:${h.id}`, kind: 'format', title: h.name, current: h.format || '—', next: want, why: '', needs: [], apply: (c) => withHeaderUpdate(c, h.id, { format: want }) });
  }

  const db = batch('descriptions', 'Descriptions', 'The ⓘ text on each column — said the way its formula now works it out.');
  for (const [name, text] of Object.entries(DESCRIPTIONS)) {
    const h = ourNamed(config, name);
    if (!h || String(h.description || '').trim() === text) continue;
    put(db, { id: `desc:${name}`, kind: 'description', title: name, current: h.description || '—', next: text, why: '', needs: [], apply: (c) => { const x = ourNamed(c, name); return x ? withHeaderUpdate(c, x.id, { description: capWords(text) }) : c; } });
  }

  const rb = batch('names', 'Names', 'Title Case — every word starts with a capital letter. Formulas that name the header and its marketplace headers follow.');
  for (const [from, to] of RENAMES) {
    const h = ourNamed(config, from);
    if (!h || h.name === to || ourNamed(config, to) && ourNamed(config, to).id !== h.id) continue;
    put(rb, { id: `rename:${from}`, kind: 'rename', title: from, current: from, next: to, why: '', needs: [], apply: (c) => { const x = ourNamed(c, from); return x ? withHeaderUpdate(c, x.id, { name: to }) : c; } });
  }

  // ── Title Cards ──
  const headerNames = new Set([...(config.headers || []).map((h) => norm(h.name)), ...AGGREGATE_BUILTIN_NAMES.map(norm)]);
  const madeHere = new Set(NEW_HEADERS.filter((s) => items.has(newId(s.name))).map((s) => norm(s.name)));
  const cardRefs = (spec) => [...refsIn(spec.main.formula), ...refsIn(spec.sub.formula)];
  const cardOk = (spec) => cardRefs(spec).every((r) => headerNames.has(norm(r)) || madeHere.has(norm(r)));
  const cardNeeds = (spec) => needNew([...new Set(cardRefs(spec))].filter((r) => !headerNames.has(norm(r))));
  const valueText = (x) => `${String(x?.formula || '').trim() || '(empty)'} · ${x?.format || '—'}`;
  const sameValue = (a, b) => sameFormula(a?.formula, b.formula) && (a?.format || '') === b.format && (a?.type || 'formula') === 'formula';
  const cardNewId = (name) => `cardnew:${name}`;

  const fixB = batch('cards-fix', 'Title Cards — the ones you have', 'Each card’s formula, format, the line under it and its ⓘ text. A % card divides two totals — adding up a % column would mean nothing.');
  const newB = batch('cards-new', 'Title Cards — new for the P&L', 'Made and put in their Overview’s card band.');
  for (const spec of CARDS) {
    if (!cardOk(spec)) continue; // names a header that isn't there and nothing here makes
    const card = cardFor(config, spec);
    const next = `${valueText(spec.main)}  |  under it: ${valueText(spec.sub)}`;
    if (card) {
      const same = card.name === spec.name && sameValue(card.mainValue, spec.main) && sameValue(card.subValue, spec.sub)
        && String(card.description || '').trim() === spec.description;
      if (same) continue;
      put(fixB, {
        id: `card:${spec.name}`,
        kind: 'card',
        title: card.name === spec.name ? spec.name : `${card.name} → ${spec.name}`,
        current: `${valueText(card.mainValue)}  |  under it: ${valueText(card.subValue)}`,
        next,
        why: spec.description,
        needs: cardNeeds(spec),
        apply: (c) => {
          const have = cardFor(c, spec);
          if (!have) return c;
          return { ...c, titleCards: c.titleCards.map((x) => (x.id !== have.id ? x : { ...x, name: spec.name, mainValue: { ...(x.mainValue || {}), ...spec.main }, subValue: { ...(x.subValue || {}), ...spec.sub }, description: capWords(spec.description) })) };
        },
      });
    } else {
      put(newB, {
        id: cardNewId(spec.name),
        kind: 'cardNew',
        title: spec.name,
        current: '—',
        next: `${next}  ·  shown in ${BANDS[spec.show].title}`,
        why: spec.description,
        needs: cardNeeds(spec),
        apply: (c) => {
          if (cardFor(c, spec)) return c;
          const made = { ...makeTitleCard(spec.name), mainValue: { ...spec.main }, subValue: { ...spec.sub }, description: capWords(spec.description) };
          const band = BANDS[spec.show].overview;
          return {
            ...c,
            titleCards: [...(c.titleCards || []), made],
            overviewTabs: (c.overviewTabs || []).map((o) => (norm(o.name) === norm(band) ? { ...o, titleCardIds: [...(o.titleCardIds || []), made.id] } : o)),
          };
        },
      });
    }
  }

  // Each band in P&L order, with every card of it shown (the cards of yours
  // not in it stay, after them).
  const bandB = batch('cards-band', 'Title Cards — order in the Overviews', 'The cards each P&L Overview shows, in the order the P&L is worked out.');
  for (const [key, band] of Object.entries(BANDS)) {
    const ov = (config.overviewTabs || []).find((o) => norm(o.name) === norm(band.overview));
    if (!ov) continue;
    const specs = CARDS.filter((s) => s.show === key && cardOk(s));
    const want = (c) => {
      const ids = specs.map((s) => cardFor(c, s)?.id).filter(Boolean);
      const o = (c.overviewTabs || []).find((x) => x.id === ov.id);
      return [...ids, ...(o?.titleCardIds || []).filter((id) => !ids.includes(id))];
    };
    const now = ov.titleCardIds || [];
    const wantNames = [...specs.map((s) => s.name), ...now.map((id) => (config.titleCards || []).find((x) => x.id === id)).filter((x) => x && !specs.some((s) => cardFor(config, s)?.id === x.id)).map((x) => x.name)];
    const nameOfCard = (id) => (config.titleCards || []).find((x) => x.id === id)?.name || '?';
    if (now.map(nameOfCard).join('|') === wantNames.join('|')) continue;
    put(bandB, {
      id: `band:${key}`,
      kind: 'band',
      title: band.title,
      current: now.length ? now.map(nameOfCard).join(' · ') : '(no cards)',
      next: wantNames.join(' · '),
      why: '',
      needs: specs.filter((s) => !cardFor(config, s) && items.has(cardNewId(s.name))).map((s) => cardNewId(s.name)),
      apply: (c) => ({ ...c, overviewTabs: (c.overviewTabs || []).map((o) => (o.id === ov.id ? { ...o, titleCardIds: want(c) } : o)) }),
    });
  }

  // ── Overview Tabs ──
  const ovB = batch('overviews', 'Overview Tabs', 'Two general Overviews over every marketplace with every Our Header as a column, and each marketplace’s Overview with all of its own headers. Columns are worked out when applied — headers made in the same Apply are in them; headers on Clean Up’s list are not.');
  const ovNamed = (c, name) => (c.overviewTabs || []).find((o) => norm(o.name) === norm(name)) || null;
  for (const spec of OVERVIEWS) {
    const levelIds = spec.levels.map((n) => ourNamed(config, n)?.id);
    if (levelIds.some((id) => !id)) continue; // a level header isn't there
    const ov = ovNamed(config, spec.name);
    const cols = ourColumns(config, levelIds);
    const levelsText = spec.levels.join(' › ');
    if (!ov) {
      put(ovB, {
        id: `overview:${spec.name}`,
        kind: 'overview',
        title: spec.name,
        current: '—',
        next: `New Overview Tab · levels ${levelsText} · columns: every Our Header (${cols.length} now, in P&L order)`,
        why: spec.levels.length === 2 ? 'Every order of every marketplace, one row each, with its payments under it.' : 'Every SKU of every marketplace, its orders under it and their payments under those.',
        needs: [],
        apply: (c) => {
          if (ovNamed(c, spec.name)) return c;
          const ids = spec.levels.map((n) => ourNamed(c, n)?.id).filter(Boolean);
          const order = Math.max(-1, ...(c.overviewTabs || []).map((o) => Number(o.order) || 0)) + 1;
          const made = { ...makeOverviewTab(spec.name, order), icon: spec.icon, hierarchyHeaderIds: ids, fixedHeaderId: ids[0], headerIds: ourColumns(c, ids) };
          return { ...c, overviewTabs: [...(c.overviewTabs || []), made] };
        },
      });
    } else {
      const missing = cols.filter((id) => !(ov.headerIds || []).includes(id) && !(ov.hierarchyHeaderIds || []).includes(id));
      if (!missing.length) continue;
      put(ovB, {
        id: `overviewCols:${spec.name}`,
        kind: 'overviewCols',
        title: spec.name,
        current: `${(ov.headerIds || []).length} columns`,
        next: `+ ${missing.length} Our Header${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 6).map((id) => config.headers.find((h) => h.id === id)?.name).join(', ')}${missing.length > 6 ? '…' : ''}`,
        why: 'Every Our Header as a column.',
        needs: [],
        apply: (c) => {
          const o = ovNamed(c, spec.name);
          if (!o) return c;
          const add = ourColumns(c, o.hierarchyHeaderIds || []).filter((id) => !(o.headerIds || []).includes(id));
          return { ...c, overviewTabs: c.overviewTabs.map((x) => (x.id === o.id ? { ...x, headerIds: [...(x.headerIds || []), ...add] } : x)) };
        },
      });
    }
  }
  for (const k of live) {
    const mp = mps[k];
    const ov = ovNamed(config, mp.name);
    if (!ov) continue;
    const missing = marketplaceColumnsMissing(config, mp.id, ov);
    // headers P&L Check makes for this marketplace count too
    const comingNew = NEW_HEADERS.filter((s) => s.subs.includes(k) && items.has(newId(s.name))).map((s) => finalHeaderName(mp.name, s.name));
    if (!missing.length && !comingNew.length) continue;
    const names = [...missing.map((id) => config.headers.find((h) => h.id === id)?.name), ...comingNew];
    put(ovB, {
      id: `overviewCols:${mp.name}`,
      kind: 'overviewCols',
      title: `${mp.name} Overview`,
      current: `${(ov.headerIds || []).length} columns`,
      next: `+ ${names.length} ${mp.name} header${names.length === 1 ? '' : 's'}: ${names.slice(0, 6).join(', ')}${names.length > 6 ? '…' : ''}`,
      why: `Every header of ${mp.name}’s own, as a column.`,
      needs: [],
      apply: (c) => {
        const m = marketplacesOf(c)[k];
        const o = ovNamed(c, mp.name);
        if (!m || !o) return c;
        const add = marketplaceColumnsMissing(c, m.id, o);
        return add.length ? { ...c, overviewTabs: c.overviewTabs.map((x) => (x.id === o.id ? { ...x, headerIds: [...(x.headerIds || []), ...add] } : x)) } : c;
      },
    });
  }

  return {
    marketplaces: mps,
    batches: batches.filter((b) => b.items.length),
    cleanup: cleanupList(config, new Set([...items.values()].filter((it) => it.base).map((it) => norm(it.base)))),
    notes: NOTES,
    items,
  };
}

// Every id `ids` needs, and theirs, in plan order.
export function withNeeds(plan, ids) {
  const out = new Set();
  const visit = (id) => {
    if (out.has(id) || !plan.items.has(id)) return;
    out.add(id);
    for (const n of plan.items.get(id).needs || []) visit(n);
  };
  for (const id of ids) visit(id);
  return out;
}

// The config with the ticked items (and what they need) applied — new
// headers first, then column mappings, then the formulas and the rest, in
// the plan's order. Pure.
export function withPnlChanges(config, ids) {
  const plan = planPnlReview(config);
  const picked = withNeeds(plan, ids);
  const order = ['new', 'mapping', 'formula', 'shared', 'format', 'description', 'rename', 'card', 'cardNew', 'band', 'overview', 'overviewCols'];
  const list = [...plan.items.values()].filter((it) => picked.has(it.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return list.reduce((c, it) => it.apply(c), config);
}

// Clean up: one header (with its marketplace headers and their column
// mappings) deleted — what its Delete button does. Pure.
export const withPnlCleanup = (config, id) => withCleanup(config, [id]);

// Clean Up: one Title Card deleted (off every Tab / Overview too). Pure.
export const withPnlCardCleanup = (config, id) => withoutTitleCard(config, id);

// Links from an Our Header to sub headers that are gone, dropped. Pure.
export function withoutDeadLinks(config, id) {
  const ids = new Set((config.headers || []).map((h) => h.id));
  return patchHeader(config, id, { fromHeaders: ((config.headers || []).find((h) => h.id === id)?.fromHeaders || []).filter((x) => ids.has(x)) });
}
