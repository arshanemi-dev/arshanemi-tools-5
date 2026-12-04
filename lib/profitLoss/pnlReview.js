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
import { canCombine, defaultCombine } from './combineMode';

// Template Settings › Header › P&L Check — what to change in the headers so
// the profit & loss works on Meesho, Flipkart and Myntra (Amazon is left
// out), worked out against the config being edited, by header name:
//
//   formula      a marketplace header's formula — a count, an amount, a P&L step
//   mapping      a sheet column a header should read
//   new          an Our Header (and its marketplace headers) the P&L needs
//   shared       an Our Header's own formula (one for every marketplace)
//   combine      an Our Header's Sum / Avg — how it adds up its marketplaces
//                (combineMode.js)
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

// `paid` = its files say which orders are paid: a column is mapped into
// Transaction-Id (Meesho's Transaction ID, Flipkart's NEFT ID).
function marketplacesOf(config) {
  const out = {};
  const txnId = (config?.headers || []).find((h) => norm(h.name) === 'transaction-id' && !linkOf(h))?.id;
  for (const k of PNL_MARKETPLACES) {
    const m = (config?.marketplaces || []).find((x) => key(x.name).startsWith(k));
    const slots = m ? marketplaceConfigOf(m).fileSlots || [] : [];
    const paid = !!txnId && slots.some((s) => (s.mappings || []).some((x) => x.headerId === txnId));
    out[k] = m ? { key: k, id: m.id, name: m.name, paid } : null;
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
// `paid` = what an order the marketplace will pay for says (delivered — an
// exchange is the same order on a second line, paid as the first) — one not
// paid yet is unsettled.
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
    paid: [['Status', 'Delivered']],
  },
  flipkart: {
    cancelled: [['Status', 'Cancelled']],
    rto: [['Return Type', 'Logistics Return']],
    customerReturn: [['Return Type', 'Customer Return']],
    exchange: [['Return Type', '*replace*', '*exchange*']],
    lost: [['Status', 'Lost']],
    cameBack: [['Status', 'Cancelled'], ['Return Type', 'Customer Return', 'Logistics Return']],
    notDispatched: [['Status', 'Cancelled']],
    paid: [['Status', 'Delivered']],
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
// One more condition of a SUM / COUNT, from one line: `[@Status], "A", "B"`.
const whereOf = ([col, ...v]) => `[@${col}], ${v.map(q).join(', ')}`;
// Orders, not rows: an order can be on 2 rows (a payment and its later
// adjustment, an exchange) — COUNTUNIQUE counts it once.
const countOf = (lines) => lines.map((line) => `COUNTUNIQUE([Order-Id], ${whereOf(line)})`).join('+');
// Only the paid orders (a Transaction-Id) of a marketplace whose files say
// which are paid — cost and settlement are then of the same orders.
const paidOnly = (mp) => (mp.paid ? ', [Transaction-Id], "<>"' : '');
// Once per order: on its sale row (a Dispatch Amount that isn't 0) — not on
// a later payment adjustment of it, which has no sale.
const SALE_ROW = ', [@Dispatch Amount], "<>0"';
const sumWhere = (header, lines, mp) => lines.map((line) => `-SUM([${header}]${paidOnly(mp)}${SALE_ROW}, ${whereOf(line)})`).join('');
// Sum of a column on the kept orders: all of them less the ones that came back.
const keptSum = (header, lines, mp) => `SUM([${header}]${paidOnly(mp)}${SALE_ROW})${sumWhere(header, lines, mp)}`;
const COST_WHY = (mp) => ` Counted once per order, on its sale row — Meesho sends a second payment row (an adjustment, no sale) for some orders, and the cost was counted on both.${mp.paid ? ' Only the paid orders:' : ''}${mp.paid ? ` one delivered but not paid yet comes in with its payment (until then it is in Unsettled), so the cost and the settlement are of the same orders.` : ''}`;

// What each Our Header is on each marketplace. `when` = the marketplaces it is
// written for (all three when left out); a function gets (mp, words, config)
// — `config` to leave out a header the admin's setup doesn't have.
const SUB_FORMULAS = [
  // ── order counts ──
  {
    base: 'All Orders',
    // Myntra's returns reports also hold returns of last month's orders,
    // which are not in this month's Seller Orders report — only rows with an
    // order status are this month's orders.
    f: (mp) => only(mp, mp.key === 'myntra' ? 'COUNTUNIQUE([Order-Id], [@Status])' : 'COUNTUNIQUE([Order-Id])'),
    why: (mp) => (mp.key === 'myntra'
      ? 'Counts only Myntra’s orders — the ones with an order status (the returns reports also hold returns of earlier orders) — each once.'
      : `Counts only ${mp.name}’s orders, each once: an order can be on 2 rows (a payment and its later adjustment, an exchange) — COUNT counted it twice.`),
  },
  { base: 'Cancelled', f: (mp, w) => only(mp, countOf(w.cancelled)), why: 'Cancelled orders, in this marketplace’s own status words.' },
  { base: 'Qty', when: ['myntra'], f: () => '[@All Orders]', why: 'Myntra’s reports have one line per unit and no quantity column — so Qty was 0.' },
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
    f: (mp) => {
      if (mp.key === 'myntra') return only(mp, 'SUM([@Dispatch Amount], [@Status], "C")-SUM([@Dispatch Amount], [@Return Type], "Return")');
      // Flipkart's Bank Settlement = Sale + Offer + My Share + Add-ons + MP Fee
      // + Taxes + Offer Adjustments + Protection Fund + Refund, and Taxes = TCS
      // + TDS + GST on MP Fees (every row of the July sample). The sale side of
      // it is the settlement less the fees, the taxes and the claim money.
      if (mp.key === 'flipkart') return only(mp, 'SUM([@Order Wise Settlement])-SUM([@Total MP Fees])-SUM([@TCS In])-SUM([@TDS In])-SUM([@Marketplace GST In])-SUM([@Claim Amount])');
      return only(mp, 'SUM([@Dispatch Amount])+SUM([@Return Amount])');
    },
    why: (mp) => {
      if (mp.key === 'myntra') return 'Myntra: amount of delivered orders (C) minus customer returns.';
      if (mp.key === 'flipkart') return 'Flipkart pays part of a customer offer itself (Total Offer Amount, a plus) and cuts your share of it (My share, a minus) — Sale + Refund left both out: ₹264 sale + ₹51 offer − ₹31.62 your share is ₹283.38 earned, not ₹264. Worked out from the settlement: Bank Settlement − Marketplace Fee − TCS − TDS − GST on fees − Protection Fund = sale + offers − your share − refunds (checked on all 928 rows of the sample).';
      return `${mp.name} writes the return amount as a minus (−341.6), so it is ADDED: sale + return. Dispatch − Return counted every return twice.`;
    },
  },
  {
    base: 'Return Amount',
    when: ['myntra'],
    f: (mp) => only(mp, '0-SUM([@Dispatch Amount], [@Return Type], "Return")'),
    why: 'Amount of the orders customers sent back, as a minus like Meesho and Flipkart write it — Myntra has no refund column, so it was 0.',
  },
  { base: 'Shipping Cost', f: (mp) => only(mp, 'SUM([@Forward Shipping Cost])+SUM([@Return Shipping Cost])'), why: (mp) => (mp.key === 'myntra' ? 'It asked whether the rows are Meesho’s — on Myntra’s rows always no, so it was always blank. (Myntra’s files have no shipping column yet: 0.)' : 'Forward + return shipping (a minus — charged to you).') },
  {
    base: 'MP Fees Order Wise',
    when: ['meesho', 'flipkart'],
    // Meesho's Recovery (money taken back — a claim or compensation reversed)
    // is not a fee: it is left out here when the setup has the header for it.
    f: (mp, w, cfg) => (mp.key === 'meesho'
      ? only(mp, `SUM([@Order Wise Settlement])-SUM([@Dispatch Amount])-SUM([@Return Amount])-SUM([@TCS In])-SUM([@TDS In])-SUM([@Claim Amount])-SUM([@Compensation])${cfg && ourNamed(cfg, 'Recovery') ? '-SUM([@Recovery])' : ''}-SUM([@Forward Shipping Cost])-SUM([@Return Shipping Cost])`)
      : only(mp, 'SUM([@Total MP Fees])-SUM([@Forward Shipping Cost])-SUM([@Return Shipping Cost])')),
    why: (mp) => (mp.key === 'meesho'
      ? 'Every Meesho fee on the order (commission, fixed, warehousing, gold / mall, return premium, other charges): the settlement minus sale, return, TCS, TDS, claims, compensation, recovery and shipping — Meesho’s own Final Settlement formula (B + C + G + H + I + L + Q + R + S + T + U + V + W + Y + AA + AD + AF + AX), turned round. Recovery is money taken back, not a fee — it shows on its own (Claim & Low Settlement).'
      : 'Flipkart’s Marketplace Fee without its shipping fees (those are in Shipping Cost).'),
  },
  { base: 'Marketplace GST In', when: ['meesho'], f: () => '([@MP Fees Order Wise]+[@Shipping Cost])*18/118', why: 'Meesho’s fees include 18% GST — this is that GST (a minus), which you claim back. Flipkart gives it as its own column.' },
  {
    base: 'Selling GST Out',
    f: () => 'IF(COUNT([Product GST %]) > 0, [@Net Sales]*(SUM([Product GST %])/COUNT([Product GST %]))/(100+SUM([Product GST %])/COUNT([Product GST %])), 0)',
    why: 'The GST inside the net sales, at the product’s GST %. Where no row has a GST % it is 0 — it was blank, and a blank Selling GST Out made that SKU’s Tax Ledger and P&L blank, so its costs fell out of the P&L.',
  },
  { base: 'Sold Product Cost', f: (mp, w) => only(mp, keptSum('Product Cost', w.cameBack, mp)), why: (mp) => `Product Cost of the orders that did not come back — cancelled, RTO and returned stock comes back, so it is not a cost.${COST_WHY(mp)}` },
  { base: 'Dispatched Office Expense', f: (mp, w) => only(mp, keptSum('Office Expense (Per Order)', w.notDispatched, mp)), why: (mp) => `Office Expense (Per Order) of the dispatched orders only — a cancelled order was never packed.${COST_WHY(mp)}` },
  { base: 'Sold Product GST In', f: (mp, w) => only(mp, keptSum('Product GST In', w.cameBack, mp)), why: (mp) => `GST paid on the products that were sold — the purchase GST you claim back.${COST_WHY(mp)}` },
  {
    base: 'Tax Ledger',
    when: ['meesho', 'flipkart'],
    f: (mp) => (mp.key === 'meesho'
      ? '[@Sold Product GST In]-SUM([@TCS In])-SUM([@TDS In])-[@Marketplace GST In]-[@Selling GST Out]'
      : '[@Sold Product GST In]-SUM([@TCS In])-SUM([@TDS In])-SUM([@Marketplace GST In])-[@Selling GST Out]'),
    why: 'TCS, TDS and the GST on fees are cut as minus amounts — you get them back, so they are turned to plus; add the GST on sold products, take off the GST on sales. Plus = money back to you.',
  },
  {
    base: 'P&L Before EXP',
    f: () => 'IF(COUNT([@Order Wise Settlement]) > 0, SUM([@Order Wise Settlement])-[@Sold Product Cost], 1/0)',
    why: (mp) => (mp.key === 'myntra'
      ? 'Myntra’s files have no settlement, so it showed the product cost as a loss — −₹1 lakh that isn’t real. Blank until a settlement is read; then it works like the others.'
      : 'Settlement minus the cost of what was sold — not of cancelled / RTO / returned orders. Blank where no order has a settlement yet.'),
  },
  { base: 'P&L Before Tax', f: () => '[@P&L Before EXP]-[@Dispatched Office Expense]', why: 'Minus the office expense of dispatched orders.' },
  {
    base: 'Tax Ledger',
    when: ['myntra'],
    f: () => '[@Sold Product GST In]-SUM([@TCS In])-SUM([@TDS In])-SUM([@Marketplace GST In])-[@Selling GST Out]',
    why: 'The same Tax Ledger as Flipkart’s, ready for when a Myntra settlement is read.',
  },
  { base: 'P&L', f: () => '[@P&L Before Tax]+[@Tax Ledger]', why: 'Plus the Tax Ledger (TCS, TDS, GST you get back, less GST you pay).' },
  { base: 'Final P&L', f: () => '[@P&L]', why: (mp) => (mp.key === 'myntra' ? 'It read P&L Before Tax — no Tax Ledger, and a loss of the full product cost with no settlement.' : 'Claims, compensation and recoveries are already inside the settlement — nothing more to add per order. Ads: see Final P&L After Ads.') },
  { base: 'FP&L Per Order (Dispatched)', f: () => '[@Final P&L]/[@Dispatch Order]', why: 'This row’s Final P&L per dispatched order. TOTAL([Final P&L]) divided the WHOLE table’s P&L by one row’s orders.' },
  { base: 'Profit Contribution %', f: () => '([@Final P&L]*100)/TOTAL([@Final P&L])', why: 'This row’s share of the table’s Final P&L.' },
  // ── money still to come ──
  {
    base: 'Unsettled Order',
    when: ['meesho', 'flipkart'],
    f: (mp, w) => only(mp, `COUNTUNIQUE([Order-Id], [Transaction-Id], "=", ${whereOf(w.paid[0])})`),
    why: 'Delivered orders with no payment yet (no Transaction-Id). Cancelled, RTO and returned orders are never paid, so they are left out.',
  },
  {
    base: 'Unsettled Amount',
    when: ['meesho'],
    f: (mp, w) => only(mp, `SUM([@Listing Price], [Transaction-Id], "=", ${whereOf(w.paid[0])})`),
    why: 'Price of the delivered orders Meesho has not paid yet — the Order File’s Supplier Discounted Price. It read IF([Transaction-Id]="", [Dispatch Amount], ""), which is always blank: an unpaid order has no Dispatch Amount. (Flipkart’s Order report has no price.)',
  },
  {
    base: 'Bank Settlement',
    when: ['meesho', 'flipkart'],
    // SUM([Ads Cost]), not [Ads Cost]: on one sheet row the ads share has no
    // value yet, and a blank there would keep Bank Settlement from reading it.
    f: (mp) => only(mp, 'SUM([@Order Wise Settlement])-SUM([Ads Cost])'),
    why: 'What reaches the bank: the settlement minus the ads cut from the payout. Nothing filled it, so Banking showed nothing.',
  },
  { base: 'Claim P&L', when: ['meesho'], f: (mp) => only(mp, 'SUM([@Claim Amount])-SUM([Product Cost], [@Claims Reason])'), why: 'Claims received minus the product cost of the claimed orders (their stock came back damaged / wrong). It read “Total Cost”, which nothing fills — always blank.' },
];

// ── column mappings (sheet column → header), per marketplace ──────────────
// `header` '@X' = the marketplace's own header for X; else an Our Header.
// `sheets` = the sheet names a column may come from (any when left out).
// A line whose header isn't in the admin's setup (and isn't made here) is
// skipped; one already read is not listed — so every column the P&L reads
// is here, and only what is still missing shows.
const MAPPINGS = {
  meesho: [
    { header: '@Status', columns: ['Reason for Credit Entry', 'Live Order Status'], sheets: ['Sheet1', 'Order Payments'], why: 'Cancelled orders are only in the Order File (342 in the sample, 3 in the Payment file) — without this they have no status and are never counted as cancelled. A paid order’s Delivered / Return / RTO / Exchange / Lost is the Payment File’s Live Order Status.' },
    { header: '@Order Wise Settlement', columns: ['Final Settlement Amount'], sheets: ['Order Payments'], why: 'Mapped only to the Our Header today, so Meesho_Order Wise Settlement is blank and every Meesho P&L formula after it is blank too.' },
    { header: '@Commission Fees', columns: ['Meesho Commission (Incl. GST)'], sheets: ['Order Payments'], why: 'Meesho_Commission Fees reads nothing yet.' },
    { header: '@Waivers', columns: ['Waivers (Excl. GST)'], sheets: ['Order Payments'], why: 'Meesho_Waivers reads nothing yet.' },
    { header: '@Listing Price', columns: ['Supplier Discounted Price (Incl GST and Commision)'], sheets: ['Sheet1'], why: 'The price of an order not paid yet is only in the Order File — Unsettled Amount adds these up.' },
    { header: 'Order-Id', columns: ['Sub Order No'], why: 'One order = one Sub Order No, in the Payment File and the Order File — what joins a payment to its order.' },
    { header: 'Transaction-Id', columns: ['Transaction ID'], sheets: ['Order Payments'], why: 'The payout each order was paid in — an order without one is not paid yet (Unsettled).' },
    { header: '@SKU ID', columns: ['Supplier SKU', 'SKU'], why: 'Payment File: Supplier SKU; Order File: SKU.' },
    { header: '@Qty', columns: ['Quantity'] },
    { header: '@Order Date', columns: ['Order Date'] },
    { header: '@Settlement Date', columns: ['Payment Date'], sheets: ['Order Payments'] },
    { header: '@State', columns: ['Customer State'], sheets: ['Sheet1'] },
    { header: 'Size', columns: ['Size'], sheets: ['Sheet1'], why: 'Only the Order File has the size — SKU + Size keep every row apart.' },
    { header: 'Product GST %', columns: ['Product GST %'], sheets: ['Order Payments'], why: 'For Selling GST Out.' },
    { header: '@Order Source', columns: ['Order source'] },
    { header: '@Dispatch Amount', columns: ['Total Sale Amount (Incl. Shipping & GST)'], sheets: ['Order Payments'] },
    { header: '@Return Amount', columns: ['Total Sale Return Amount (Incl. Shipping & GST)'], sheets: ['Order Payments'], why: 'Meesho writes it as a minus.' },
    { header: '@Forward Shipping Cost', columns: ['Shipping Charge (Incl. GST)'], sheets: ['Order Payments'] },
    { header: '@Return Shipping Cost', columns: ['Return Shipping Charge (Incl. GST)'], sheets: ['Order Payments'] },
    { header: '@Fixed Fees', columns: ['Fixed Fee (Incl. GST)'], sheets: ['Order Payments'] },
    { header: '@Warehouse Fees', columns: ['Warehousing fee (inc Gst)'], sheets: ['Order Payments'] },
    { header: '@Meesho Gold', columns: ['Meesho gold platform fee (Incl. GST)'], sheets: ['Order Payments'] },
    { header: '@Meesho Mall', columns: ['Meesho mall platform fee (Incl. GST)'], sheets: ['Order Payments'] },
    { header: '@Other Support Service Charges (Excl. GST)', columns: ['Other Support Service Charges (Excl. GST)'], sheets: ['Order Payments'] },
    { header: '@GST Compensation (PRP Shipping)', columns: ['GST Compensation (PRP Shipping)'], sheets: ['Order Payments'] },
    { header: '@TCS In', columns: ['TCS'], sheets: ['Order Payments'], why: 'A minus — cut from the payout, claimed back in the Tax Ledger.' },
    { header: '@TDS In', columns: ['TDS'], sheets: ['Order Payments'], why: 'A minus — cut from the payout, claimed back in the Tax Ledger.' },
    { header: '@Claim Amount', columns: ['Claims'], sheets: ['Order Payments'] },
    { header: '@Compensation', columns: ['Compensation'], sheets: ['Order Payments'] },
    { header: '@Recovery', columns: ['Recovery'], sheets: ['Order Payments'] },
    { header: '@Claims Reason', columns: ['Claims Reason'], sheets: ['Order Payments'] },
    { header: '@Compensation Reason', columns: ['Compensation Reason'], sheets: ['Order Payments'] },
    { header: '@Recovery Reason', columns: ['Recovery Reason'], sheets: ['Order Payments'] },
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
    { header: '@Commission Fees', columns: ['Commission (Rs.)'], sheets: ['Orders'] },
    { header: '@Fixed Fees', columns: ['Fixed Fee  (Rs.)'], sheets: ['Orders'] },
  ],
  myntra: [
    { header: 'Order-Id', columns: ['seller order id', 'seller_order_id'], why: 'The Seller Orders report’s “seller order id” and the returns reports’ “seller_order_id” — so a return joins its order.' },
    { header: '@Status', columns: ['order status'], why: 'C = delivered, F = cancelled, RTO — checked in the sample (every C has a delivered date, every F a cancel date).' },
    { header: '@Return Type', columns: ['type'], why: 'Return / RTO, from the returns reports.' },
    { header: '@Dispatch Amount', columns: ['final amount'] },
    { header: '@Order Date', columns: ['created on'], why: '“packed on” is mapped as the order date today — “created on” is when the order was placed.' },
    { header: '@SKU ID', columns: ['seller sku code', 'seller_sku_code'], why: 'In the returns reports too — so a return is on its SKU, not a blank one.' },
    { header: 'Size', columns: ['size'], why: 'SKU + Size keep every row apart.' },
    { header: '@State', columns: ['state'] },
  ],
};

// ── new Our Headers ───────────────────────────────────────────────────────
const NEW_HEADERS = [
  { name: 'Sold Product Cost', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'Product Cost of the orders that did not come back — cancelled, RTO and returned orders are left out, because their stock comes back.', why: 'P&L Before EXP took the Product Cost of EVERY order — cancelled, RTO and returned ones too.' },
  { name: 'Dispatched Office Expense', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'Office Expense (Per Order) of the dispatched orders — cancelled orders are left out.', why: 'P&L Before Tax took the office expense of every order, cancelled ones too.' },
  { name: 'Sold Product GST In', type: 'number', format: 'money', subs: PNL_MARKETPLACES, description: 'GST paid on the products that were sold (cancelled, RTO and returned orders left out) — claimed back in the Tax Ledger.', why: 'For the Tax Ledger.' },
  { name: 'Return Type', type: 'text', format: 'text', subs: ['flipkart', 'myntra'], description: 'Why an order came back — Flipkart: Customer Return / Logistics Return (RTO); Myntra: Return / RTO.', why: 'Flipkart and Myntra say RTO and customer return in their own column, not in the status.' },
  { name: 'Unsettled Order', type: 'number', format: 'int', subs: ['meesho', 'flipkart'], description: 'Delivered orders the marketplace has not paid yet — no Transaction-Id.', why: 'Pending Settlement needs how many orders are still to be paid; the card worked it out from row counts, with RTO and returns in it.' },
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
// card's older names (it is renamed). Which tab shows which card: TABS.
const share = (x, of) => `(${x}*100)/${of}`;
const absShare = (x, of) => `(ABS(${x})*100)/${of}`;
const v = (formula, format) => ({ type: 'formula', formula, format });
const CARDS = [
  // ── amounts, in P&L order ──
  { name: 'Net Sales', main: v('[Net Sales]', 'money'), sub: v('[Net Order]', 'int'), description: 'Sale amount minus returned amount. Under it: orders that stayed sold.' },
  { name: 'Dispatch Amount', main: v('[Dispatch Amount]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Sale amount of the orders. Under it: dispatched orders.' },
  { name: 'Return Amount', main: v('[Return Amount]', 'money'), sub: v(absShare('[Return Amount]', '[Dispatch Amount]'), 'pct'), description: 'Amount of the returned orders (a minus). Under it: % of the sale amount.' },
  { name: 'Order Wise Settlement', main: v('[Order Wise Settlement]', 'money'), sub: v(share('[Order Wise Settlement]', '[Net Sales]'), 'pct'), description: 'What the marketplace pays for the orders. Under it: % of net sales.' },
  { name: 'MP Fees', main: v('[MP Fees Order Wise]', 'money'), sub: v(absShare('[MP Fees Order Wise]', '[Net Sales]'), 'pct'), description: 'Every marketplace fee on the orders, without shipping (a minus). Under it: % of net sales.' },
  { name: 'Shipping Fees', main: v('[Shipping Cost]', 'money'), sub: v(absShare('[Shipping Cost]', '[Net Sales]'), 'pct'), description: 'Forward + return shipping (a minus). Under it: % of net sales.' },
  { name: 'Product Cost', main: v('[Sold Product Cost]', 'money'), sub: v(share('[Sold Product Cost]', '[Net Sales]'), 'pct'), description: 'Product cost of the orders that did not come back. Under it: % of net sales.' },
  { name: 'Other Office Exp', main: v('[Dispatched Office Expense]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Office expense of the dispatched orders. Under it: dispatched orders.' },
  { name: 'P&L Before Exp', main: v('[P&L Before EXP]', 'money'), sub: v(share('[P&L Before EXP]', '[Net Sales]'), 'pct'), description: 'Settlement − product cost. Under it: % of net sales.' },
  { name: 'P&L Before Tax', main: v('[P&L Before Tax]', 'money'), sub: v(share('[P&L Before Tax]', '[Net Sales]'), 'pct'), description: 'P&L Before Exp − office expense. Under it: % of net sales.' },
  { name: 'Tax Ledger', from: ['Tax ladger'], main: v('[Tax Ledger]', 'money'), sub: v(share('[Tax Ledger]', '[Net Sales]'), 'pct'), description: 'TCS, TDS and GST you get back, less GST on sales. Plus = money back to you. Under it: % of net sales.' },
  { name: 'P&L', main: v('[P&L]', 'money'), sub: v(share('[P&L]', '[Net Sales]'), 'pct'), description: 'P&L Before Tax + Tax Ledger. Under it: % of net sales.' },
  { name: 'Final P&L', main: v('[Final P&L]', 'money'), sub: v(share('[Final P&L]', '[Net Sales]'), 'pct'), description: 'Profit / loss of the orders. Under it: margin — % of net sales.' },
  { name: 'AD Cost', main: v('[Ads Cost]', 'money'), sub: v(share('[Ads Cost]', '[Net Sales]'), 'pct'), description: 'Ads spend shared onto the orders. Under it: % of net sales.' },
  { name: 'Final P&L After Ads', main: v('[Final P&L After Ads]', 'money'), sub: v(share('[Final P&L After Ads]', '[Net Sales]'), 'pct'), description: 'Final P&L minus the ads spend. Under it: margin after ads — % of net sales.' },
  { name: 'Avg P&L / Order', main: v('[Final P&L]/[Dispatch Order]', 'money'), sub: v('[Dispatch Order]', 'int'), description: 'Final P&L per dispatched order. Under it: dispatched orders.' },
  { name: 'TCS & TDS Credit', main: v('0-[TCS In]-[TDS In]', 'money'), sub: v('', 'int'), description: 'TCS + TDS the marketplaces cut — you claim it back.' },
  { name: 'Bank Settlement', main: v('[Bank Settlement]', 'money'), sub: v('[Ads Cost]', 'money'), description: 'What reaches the bank: settlement minus the ads cut from the payout. Under it: the ads cut.' },
  { name: 'Unsettled Amount', from: ['Unsettle Amount'], main: v('[Unsettled Amount]', 'money'), sub: v('[Unsettled Order]', 'int'), description: 'Price of the delivered orders not paid yet. Under it: how many.' },
  // ── claims ──
  { name: 'Claim Amount', main: v('[Claim Amount]', 'money'), sub: v(share('[Claim Amount]', '[Net Sales]'), 'pct'), description: 'Claims the marketplace paid (damaged, lost, wrong returns). Under it: % of net sales.' },
  { name: 'Claim P&L', main: v('[Claim P&L]', 'money'), sub: v('[Claim Amount]', 'money'), description: 'Claims received minus the product cost of the claimed orders. Under it: claims received.' },
  { name: 'Compensation', main: v('[Compensation]', 'money'), sub: v(share('[Compensation]', '[Net Sales]'), 'pct'), description: 'Compensation the marketplace paid. Under it: % of net sales.' },
  { name: 'Recovery', main: v('[Recovery]', 'money'), sub: v(absShare('[Recovery]', '[Net Sales]'), 'pct'), description: 'Amount the marketplace took back (a minus). Under it: % of net sales.' },
  // ── order counts ──
  { name: 'All Orders', main: v('[All Orders]', 'int'), sub: v('[Qty]', 'int'), description: 'Every order. Under it: units.' },
  { name: 'Cancelled', main: v('[Cancelled]', 'int'), sub: v(share('[Cancelled]', '[All Orders]'), 'pct'), description: 'Cancelled before dispatch. Under it: % of all orders.' },
  { name: 'Dispatch Order', main: v('[Dispatch Order]', 'int'), sub: v(share('[Dispatch Order]', '[All Orders]'), 'pct'), description: 'Orders that left the godown. Under it: % of all orders.' },
  { name: 'RTO', main: v('[RTO]', 'int'), sub: v(share('[RTO]', '[Dispatch Order]'), 'pct'), description: 'Brought back by the courier. Under it: % of dispatched.' },
  { name: 'Delivered', main: v('[Delivered]', 'int'), sub: v(share('[Delivered]', '[Dispatch Order]'), 'pct'), description: 'Reached the customer. Under it: % of dispatched.' },
  { name: 'Customer Return', main: v('[Customer Return]', 'int'), sub: v(share('[Customer Return]', '[Delivered]'), 'pct'), description: 'Sent back by the customer. Under it: % of delivered.' },
  { name: 'Exchange', main: v('[Exchange]', 'int'), sub: v(share('[Exchange]', '[Delivered]'), 'pct'), description: 'Exchanged by the customer. Under it: % of delivered.' },
  { name: 'Lost', main: v('[Lost]', 'int'), sub: v(share('[Lost]', '[Dispatch Order]'), 'pct'), description: 'Lost by the courier / marketplace. Under it: % of dispatched.' },
  { name: 'Net Order', main: v('[Net Order]', 'int'), sub: v(share('[Net Order]', '[All Orders]'), 'pct'), description: 'Orders that stayed sold. Under it: % of all orders.' },
  { name: 'Dispatch To RTO %', main: v(share('[RTO]', '[Dispatch Order]'), 'pct'), sub: v('[RTO]', 'int'), description: 'RTO out of dispatched orders. Under it: RTO orders.' },
  { name: 'Dispatch Cust Return %', main: v(share('[Customer Return]', '[Dispatch Order]'), 'pct'), sub: v('[Customer Return]', 'int'), description: 'Customer returns out of dispatched orders. Under it: returns.' },
  { name: 'Delivered Cust Return %', main: v(share('[Customer Return]', '[Delivered]'), 'pct'), sub: v('[Delivered]', 'int'), description: 'Customer returns out of delivered orders. Under it: delivered.' },
  { name: 'Total Return %', main: v(share('([RTO]+[Customer Return])', '[Dispatch Order]'), 'pct'), sub: v('[RTO]+[Customer Return]', 'int'), description: 'RTO + customer returns out of dispatched orders. Under it: how many came back.' },
  { name: 'Qty', main: v('[Qty]', 'int'), sub: v('', 'int'), description: 'Units ordered.' },
  { name: 'Unsettled Order', from: ['Unsettle Order'], main: v('[Unsettled Order]', 'int'), sub: v('[Unsettled Amount]', 'money'), description: 'Delivered orders not paid yet (no Transaction-Id). Under it: their price.' },
];
// Cards that only show something nothing fills any more.
const CARD_CLEANUP = [
  { name: 'Other MP Fees', why: 'It would show Other MP Fees Order Wise, which nothing fills — every fee is in MP Fees.' },
];

// ── Tabs and Overview Tabs ────────────────────────────────────────────────
// What each tab of the P&L shows: its columns (Our Headers, by name, in the
// order they read best — a column of yours not in the list stays where it
// is, a new one goes beside its neighbour in the list), its Title Cards (in
// this order, yours not listed after them) and, for an Overview made here,
// its hierarchy (`create.levels`). `columns: 'all'` = every Our Header. Each
// marketplace's own Overview (by its name) gets its own headers + MP_COLUMNS
// and the HEADLINE cards. Amazon's is left as it is.
const PNL_CARDS = ['Net Sales', 'Dispatch Amount', 'Return Amount', 'Order Wise Settlement', 'MP Fees', 'Shipping Fees', 'Product Cost', 'Other Office Exp', 'P&L Before Exp', 'P&L Before Tax', 'Tax Ledger', 'P&L', 'Final P&L', 'AD Cost', 'Final P&L After Ads', 'Avg P&L / Order', 'TCS & TDS Credit', 'Bank Settlement', 'Unsettled Amount'];
const ORDER_CARDS = ['All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Customer Return', 'Exchange', 'Lost', 'Net Order', 'Dispatch To RTO %', 'Dispatch Cust Return %', 'Delivered Cust Return %', 'Total Return %', 'Qty', 'Unsettled Order'];
const HEADLINE_CARDS = ['Net Sales', 'Order Wise Settlement', 'Final P&L', 'Final P&L After Ads', 'All Orders', 'Dispatch Order', 'Net Order', 'Total Return %'];
const ORDER_COLUMNS = ['Size', 'Account Name', 'All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Customer Return', 'Exchange', 'Lost', 'Net Order', 'Qty', 'Unsettled Order', 'Dispatch Contribution %', 'Dispatch To RTO %', 'Dispatch To Cust Return %', 'Delivered Cust Return %'];
const PNL_COLUMNS = ['Size', 'Account Name', 'Dispatch Order', 'Net Order', 'Dispatch Amount', 'Return Amount', 'Net Sales', 'Order Wise Settlement', 'MP Fees Order Wise', 'Shipping Cost', 'Sold Product Cost', 'P&L Before EXP', 'Dispatched Office Expense', 'P&L Before Tax', 'Tax Ledger', 'P&L', 'Final P&L', 'Ads Cost', 'Final P&L After Ads', 'FP&L Per Order (Dispatched)', 'Profit Contribution %', 'Unsettled Amount', 'Bank Settlement'];
const MP_COLUMNS = [...new Set([...ORDER_COLUMNS, ...PNL_COLUMNS])];
const TABS = [
  { name: 'Quick Order Analysis', columns: ORDER_COLUMNS, cards: ORDER_CARDS, why: 'Order counts per SKU, from all orders down to net orders, with the return %.' },
  { name: 'Quick P&L', columns: PNL_COLUMNS, cards: PNL_CARDS, why: 'The P&L step by step per SKU — the same headers the P&L is worked out with (sold product cost, dispatched office expense, ads).' },
  {
    name: 'Banking',
    columns: ['Account Name', 'Settlement Date', 'All Orders', 'Dispatch Amount', 'Return Amount', 'Order Wise Settlement', 'MP Fees Order Wise', 'Shipping Cost', 'TCS In', 'TDS In', 'Claim Amount', 'Compensation', 'Recovery', 'Ads Cost', 'Bank Settlement'],
    cards: ['Order Wise Settlement', 'AD Cost', 'Bank Settlement', 'TCS & TDS Credit', 'Unsettled Amount'],
    why: 'Each payout (Transaction-Id) and what it is made of: sales, returns, fees, shipping, TCS / TDS, claims, ads — down to what reached the bank.',
  },
  {
    name: 'Claim & Low Settlement',
    columns: ['Order Date', 'Account Name', 'SKU ID', 'Status', 'Dispatch Amount', 'Return Amount', 'Order Wise Settlement', 'MP Fees Order Wise', 'Shipping Cost', 'Claim Amount', 'Claims Reason', 'Compensation', 'MS_Compensation Reason', 'Recovery', 'MS_Recovery Reason', 'Sold Product Cost', 'Claim P&L', 'Final P&L', 'Review', 'Reason'],
    cards: ['Claim Amount', 'Claim P&L', 'Compensation', 'Recovery', 'Final P&L'],
    why: 'Per order: what was paid, cut and claimed back, with the reasons — to find a low settlement and raise a claim.',
  },
  {
    name: 'Pending Settlement',
    columns: ['Order Date', 'Account Name', 'SKU ID', 'Status', 'Pending Duration', 'Qty', 'Unsettled Order', 'Unsettled Amount', 'Product Cost'],
    cards: ['Unsettled Amount', 'Unsettled Order', 'Order Wise Settlement'],
    why: 'Per order: delivered but not paid yet, and for how many days.',
  },
  {
    name: 'General Order Wise',
    create: { levels: ['Order-Id', 'Transaction-Id'], icon: 'ListOrdered', why: 'Every order of every marketplace, one row each, with its payments under it.' },
    columns: 'all',
    cards: HEADLINE_CARDS,
  },
  {
    name: 'General SKU Wise',
    create: { levels: ['SKU ID', 'Order-Id', 'Transaction-Id'], icon: 'Boxes', why: 'Every SKU of every marketplace, its orders under it and their payments under those.' },
    columns: 'all',
    cards: HEADLINE_CARDS,
  },
  { name: 'Upload File & Cost Sheet', regular: true, columns: ['SKU ID', 'Size', 'Master SKU', 'Account Name', 'Product Cost', 'Product GST %', 'Product GST In', 'Final Product Cost', 'Office Expense (Per Order)'], why: 'Product GST In is typed here too — the GST paid on the product, which the Tax Ledger claims back.' },
];
// A tab's Total row for a % column: the % of the totals, not the average of
// the rows (`@X` = X, or the marketplace's own X in its Overview).
// Contribution shares add up to 100.
const TOTAL_RULES = {
  'Dispatch To Cust Return %': { mode: 'formula', formula: '([@Customer Return]*100)/[@Dispatch Order]' },
  'Delivered Cust Return %': { mode: 'formula', formula: '([@Customer Return]*100)/[@Delivered]' },
  'Dispatch To RTO %': { mode: 'formula', formula: '([@RTO]*100)/[@Dispatch Order]' },
  'FP&L Per Order (Dispatched)': { mode: 'formula', formula: '[@Final P&L]/[@Dispatch Order]' },
  'Profit Contribution %': { mode: 'sum' },
  'Dispatch Contribution %': { mode: 'sum' },
  'Pending Duration': { mode: 'avg' },
  'Product Cost': { mode: 'sum', overviewOnly: true },
};

// The order Our Headers are put in as columns of a general Overview: who /
// what / when, the counts, the amounts and the P&L step by step, the %, the
// review — then every other Our Header as the config lists them.
const COLUMN_ORDER = [
  'Account Name', 'SKU ID', 'Size', 'Master SKU', 'Status', 'Return Type', 'Order Date', 'Settlement Date', 'Pending Duration', 'State', 'Qty',
  'All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Customer Return', 'Exchange', 'Lost', 'Net Order', 'Unsettled Order',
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
// A marketplace's own Overview: its own headers and the P&L's Our Headers
// (MP_COLUMNS), in column order of their Our Header (those of a header on
// Clean Up's list left out).
function marketplaceOverviewColumns(config, mpId, levelIds) {
  const junk = junkOf(config);
  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  const baseName = (h) => (linkOf(h) ? byId.get(linkOf(h).headerId)?.name || h.name : h.name);
  const own = (config.headers || []).filter((h) => linkOf(h)?.marketplaceId === mpId && !junk.has(norm(baseName(h))));
  const ours = MP_COLUMNS.map((n) => ourNamed(config, n)).filter(Boolean);
  return inColumnOrder([...ours, ...own], baseName).map((h) => h.id).filter((id) => !levelIds.includes(id));
}
// The Our Headers a TABS line names, the ones that are there.
const namedColumns = (config, names, levelIds) => names.map((n) => ourNamed(config, n)?.id).filter((id) => id && !levelIds.includes(id));

// `existing` with every id of `wanted` it lacks put in beside its neighbour
// in `wanted` — after the nearest earlier one that's there, else before the
// nearest later one, else at the end. The ones there never move.
function insertInOrder(existing, wanted) {
  const out = [...existing];
  wanted.forEach((id, i) => {
    if (out.includes(id)) return;
    let at = -1;
    for (let j = i - 1; j >= 0 && at === -1; j -= 1) { const k = out.indexOf(wanted[j]); if (k !== -1) at = k + 1; }
    for (let j = i + 1; j < wanted.length && at === -1; j += 1) { const k = out.indexOf(wanted[j]); if (k !== -1) at = k; }
    out.splice(at === -1 ? out.length : at, 0, id);
  });
  return out;
}

// Format of a non-formula Our Header, by what it holds.
const COUNT_NAMES = ['All Orders', 'Cancelled', 'Dispatch Order', 'RTO', 'Delivered', 'Exchange', 'Customer Return', 'Net Order', 'Qty', 'Unsettled Order'];
// Formats of Our Headers that are formulas (the rest is left as it is).
const FORMULA_FORMATS = { 'Pending Duration': 'int' };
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
// Sum / Avg — how each main header adds up its marketplaces (and its Total
// row / Title Cards add up the rows — lib/profitLoss/combineMode.js). Counts
// and amounts are added up; a %, an average, a per-order value, an ROI or a
// number of days is averaged — adding the marketplaces' 10% and 20% up to
// 30% means nothing.
const AVG_NAME = /%\s*$|\bavg\b|average|per order|duration|\broi\b/i;
const combineWanted = (h) => (AVG_NAME.test(String(h?.name ?? '').trim()) || h?.format === 'pct' ? 'avg' : 'sum');
const COMBINE_LABEL = { sum: 'Sum', avg: 'Avg' };

// Amazon is left out everywhere: "Amazon_X", "&AMA X", "AMA_X", "AMA+X", "AMA X".
function isAmazonName(name) { return /^(&?ama(?![a-z0-9])|&?ama_|amazon)/i.test(String(name ?? '').trim()); }
const isAmazon = (h) => isAmazonName(h?.name);

// Plain descriptions for the P&L headers.
const DESCRIPTIONS = {
  'Net Sales': 'Sale amount of the orders minus the amount of the returned orders. Flipkart: plus the offer Flipkart pays, minus your share of it (from the settlement).',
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
  'Unsettled Amount': 'Price of the delivered orders not paid yet (no Transaction-Id) — Meesho: the Order File’s price. What you get is this less the fees.',
  'Bank Settlement': 'What reaches the bank: Order Wise Settlement minus the ads cut from the payout.',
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
    ...(spec.type === 'text' ? {} : { combine: combineWanted(spec) }),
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
  // A marketplace's own header as a column of a tab for every marketplace:
  // it shows on that marketplace only — its Our Header shows each one's.
  const mpName = (id) => (config.marketplaces || []).find((m) => m.id === id)?.name || 'one marketplace';
  const columns = [];
  for (const spec of TABS) {
    const key = spec.regular ? 'tabs' : 'overviewTabs';
    const tab = (config[key] || []).find((t) => norm(t.name) === norm(spec.name));
    for (const id of tab?.headerIds || []) {
      const h = byId.get(id);
      const link = h && linkOf(h);
      if (!link || isAmazon(h)) continue;
      const base = byId.get(link.headerId);
      const baseShown = base && (tab.headerIds || []).includes(base.id);
      columns.push({
        key, tabId: tab.id, tabName: tab.name, id, name: h.name,
        why: `${mpName(link.marketplaceId)}’s own header in a tab for every marketplace — it is blank on the others.${base ? ` ${base.name}${baseShown ? ', a column here too,' : ''} shows each marketplace’s.` : ''}`,
      });
    }
  }
  return {
    remove: out,
    deadLinks: dead.map((h) => ({ id: h.id, name: h.name, count: h.fromHeaders.filter((id) => !byId.has(id)).length })),
    cards,
    columns,
  };
}

const NOTES = [
  { title: 'Sum / Avg on every main header', text: 'Each main header now has two buttons, Sum and Avg. Where one row holds orders of more than one marketplace (the same SKU on Meesho and Flipkart), each marketplace’s sub header is worked out on its own orders and the main header adds them up (Sum) or averages them (Avg). The Total row and Title Cards use the same choice. The “Sum / Avg” batch sets every main header: counts and amounts Sum; %, averages, per-order values and days Avg.' },
  { title: 'Flipkart Net Sales', text: 'Flipkart pays part of some customer offers itself (Total Offer Amount) and takes your share back (My share). Net Sales is now worked out from the settlement, so it holds those too — Sale + Refund alone left them out.' },
  { title: 'Myntra P&L', text: 'The Myntra reports in payment tamplate/ have no settlement amounts, so Myntra gets its counts, Net Sales and costs, and its P&L steps stay blank (they showed the whole product cost as a loss). Add Myntra’s payment / settlement report as a file, map its settlement into Myntra_Order Wise Settlement and its payment id into Transaction-Id — the P&L then works like Flipkart’s.' },
  { title: 'Flipkart GST %', text: 'Flipkart’s Settled Transactions sample has Item GST Rate (%) = 0 on every row, so Selling GST Out is 0 on Flipkart and its Tax Ledger is too high. If your real reports have the rate, nothing to do; if not, tell me the rate to use.' },
  { title: 'Unsettled Amount and Bank Settlement', text: 'Nothing fills them yet. Unsettled could be the Order File’s “Supplier Discounted Price” of orders with no Transaction-Id yet; Bank Settlement the payout per NEFT after ads. Tell me which you want.' },
  { title: 'Lost — a count or an amount?', text: 'Lost is formatted as money and described as a “value”, but its Meesho formula counts orders and Net Order subtracts it as a count. The counts here keep it a count — tell me if it should be an amount.' },
  { title: 'Marketplace header names', text: 'The app names a marketplace header “Meesho_<Our Header>” by itself after every edit, so a name like “MS. Order Date” would be put back. Changing that is a code change — tell me if you want it.' },
  { title: 'AD_ headers', text: 'AD_Views, AD_Clicks… — the rule says AD-Clicks, but a “-” in a name puts the header on Clean Up’s list. Left as they are.' },
  { title: 'A Status Wise Overview', text: 'One Overview with Status › SKU › Order would show what each outcome earned or lost — but today Meesho writes a status two ways ("Delivered" from the Payment file, "DELIVERED" from the Order File, "RTO" and "RTO_COMPLETE"), Flipkart’s Order report sample is empty and Myntra writes C / F. Each spelling would be its own row. Tell me if you want it anyway.' },
  { title: 'Banking rows', text: 'Banking is Transaction-Id › Order-Id. The dashboard never puts two SKUs in one row, so a payout shows one row per SKU in it (its Total row is the whole payout).' },
  { title: 'Product GST In', text: 'The Tax Ledger takes back the GST you paid on what was sold only from Product GST In, typed per SKU in Upload File & Cost Sheet (now a column there). Left empty, the Tax Ledger is lower than it should be.' },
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
      if (isNewBase && !items.has(newId(baseName))) continue; // no Our Header for it, and none made here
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
      const formula = at(mp, spec.f(mp, WORDS[k], config));
      const sub = subOf(config, spec.base, mp);
      const baseExists = !!ourNamed(config, spec.base);
      if (sub && sub.type === 'formula' && sameFormula(sub.formula, formula)) continue;
      // The headers this formula names that P&L Check makes.
      const named = [...formula.matchAll(/\[([^[\]]+)\]/g)].map((m) => m[1]);
      const newBases = NEW_HEADERS.map((s) => s.name).filter((n) => n === spec.base || named.some((x) => norm(x) === norm(finalHeaderName(mp.name, n)) || norm(x) === norm(n)));
      if (!baseExists && !items.has(newId(spec.base))) continue;
      // every marketplace header it reads must have its Our Header (there, or made here)
      const reads = [...spec.f(mp, WORDS[k], config).matchAll(/\[@([^[\]]+)\]/g)].map((m) => m[1]);
      if (reads.some((b) => !ourNamed(config, b) && !items.has(newId(b)))) continue;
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
        apply: (c) => setSubFormula(c, spec.base, marketplacesOf(c)[k], at(marketplacesOf(c)[k], spec.f(marketplacesOf(c)[k], WORDS[k], c))),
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
  for (const [name, want] of Object.entries(FORMULA_FORMATS)) {
    const h = ourNamed(config, name);
    if (!h || h.format === want) continue;
    put(fb, { id: `format:${h.id}`, kind: 'format', title: h.name, current: h.format || '—', next: want, why: want === 'int' ? 'A number of days, not money.' : '', needs: [], apply: (c) => withHeaderUpdate(c, h.id, { format: want }) });
  }

  const cb = batch('combine', 'Sum / Avg — how each main header adds up its marketplaces', 'Where one row holds several marketplaces’ orders (the same SKU on Meesho and Flipkart), each marketplace’s sub header is worked out on its own orders, then the main header adds them up (Sum) or averages them (Avg). Its Total row and Title Cards add the rows up the same way. Counts and amounts: Sum. A %, an average, a per-order value, days: Avg. The two buttons beside every main header.');
  // (filled in at the end — a header Clean Up lists, once every suggestion
  // here is known, gets none)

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
  const newB = batch('cards-new', 'Title Cards — new for the P&L', 'Made here; each tab’s cards are put in place in Tabs and Overview Tabs below.');
  // The tabs a card is listed for.
  const shownIn = (name) => [...TABS, ...live.map((k) => ({ name: mps[k].name, cards: HEADLINE_CARDS }))].filter((t) => (t.cards || []).includes(name)).map((t) => t.name);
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
        next: `${next}${shownIn(spec.name).length ? `  ·  shown in ${shownIn(spec.name).join(', ')}` : ''}`,
        why: spec.description,
        needs: cardNeeds(spec),
        apply: (c) => {
          if (cardFor(c, spec)) return c;
          const made = { ...makeTitleCard(spec.name), mainValue: { ...spec.main }, subValue: { ...spec.sub }, description: capWords(spec.description) };
          return { ...c, titleCards: [...(c.titleCards || []), made] };
        },
      });
    }
  }

  // ── Tabs and Overview Tabs ──
  // A card spec by name (only the ones that can be shown); the card ids a
  // tab should show — its list first, in order, then the cards of yours
  // already there.
  const cardSpec = (name) => CARDS.find((s) => s.name === name && cardOk(s)) || null;
  const cardIdsFor = (c, names, have = []) => {
    const ids = names.map((n) => cardSpec(n) && cardFor(c, cardSpec(n))?.id).filter(Boolean);
    return [...new Set([...ids, ...have.filter((id) => !ids.includes(id))])];
  };
  const cardNeedsOf = (names) => names.map(cardSpec).filter((s) => s && !cardFor(config, s) && items.has(cardNewId(s.name))).map((s) => cardNewId(s.name));
  const nameOfCard = (c, id) => (c.titleCards || []).find((x) => x.id === id)?.name || '?';
  const headerName = (c, id) => (c.headers || []).find((h) => h.id === id)?.name || '?';
  const listOf = (c, key) => (key === 'tabs' ? c.tabs : c.overviewTabs) || [];
  const tabNamed = (c, key, name) => listOf(c, key).find((t) => norm(t.name) === norm(name)) || null;
  const withTab = (c, key, id, patch) => ({ ...c, [key]: listOf(c, key).map((t) => (t.id === id ? { ...t, ...patch(t) } : t)) });
  const madeNames = NEW_HEADERS.filter((s) => items.has(newId(s.name))).map((s) => s.name);
  const short = (names) => `${names.slice(0, 7).join(', ')}${names.length > 7 ? `… (${names.length})` : ''}`;
  // A tab's columns as they should be (its own kept where they are). `spec`
  // = a TABS line, or { mp } for a marketplace's own Overview.
  const wantedOf = (c, spec, tab) => {
    const levels = tab?.hierarchyHeaderIds || [];
    if (spec.mp) {
      const m = marketplacesOf(c)[spec.mp];
      return m ? marketplaceOverviewColumns(c, m.id, levels) : [];
    }
    return spec.columns === 'all' ? ourColumns(c, levels) : namedColumns(c, spec.columns, levels);
  };
  const columnsAfter = (c, spec, tab) => insertInOrder(tab.headerIds || [], wantedOf(c, spec, tab));
  // Its Total row rules for the % columns it shows.
  const totalsAfter = (c, tab, columnIds, key = 'overviewTabs') => {
    const byId = new Map((c.headers || []).map((h) => [h.id, h]));
    const shown = new Set(columnIds.map((id) => norm(byId.get(id)?.name)));
    const out = {};
    for (const id of columnIds) {
      const h = byId.get(id);
      if (!h) continue;
      const base = linkOf(h) ? byId.get(linkOf(h).headerId) : h;
      const rule = base && Object.entries(TOTAL_RULES).find(([n]) => norm(n) === norm(base.name))?.[1];
      if (!rule || (rule.overviewOnly && key !== 'overviewTabs')) continue;
      const mpName = linkOf(h) ? (c.marketplaces || []).find((m) => m.id === linkOf(h).marketplaceId)?.name : null;
      const formula = rule.formula ? rule.formula.replace(/\[@([^[\]]+)\]/g, (_, n) => `[${mpName ? finalHeaderName(mpName, n) : n}]`) : null;
      if (formula && !refsIn(formula).every((r) => shown.has(norm(r)))) continue; // its inputs aren't columns here
      const want = formula ? { mode: 'formula', formula } : { mode: rule.mode };
      const now = tab.totals?.[id];
      if (now && now.mode === want.mode && (!formula || sameFormula(now.formula, formula))) continue;
      out[id] = want;
    }
    return out;
  };
  const ruleText = (c, rules) => Object.entries(rules).map(([id, r]) => `${headerName(c, id)} → ${r.mode === 'formula' ? r.formula : r.mode}`);

  const tabB = batch('tabs', 'Tabs and Overview Tabs', 'Every tab with the headers and Title Cards its part of the P&L needs. Your own columns and cards stay where they are; the new ones go beside their neighbours. Worked out when applied — headers made in the same Apply are in them; headers on Clean Up’s list are not.');
  const specs = [
    ...TABS.map((t) => ({ ...t, key: t.regular ? 'tabs' : 'overviewTabs' })),
    ...live.map((k) => ({ name: mps[k].name, mp: k, key: 'overviewTabs', cards: HEADLINE_CARDS, why: `Every header of ${mps[k].name}’s own, and the P&L’s Our Headers.` })),
  ];
  for (const spec of specs) {
    const tab = tabNamed(config, spec.key, spec.name);
    const what = spec.key === 'tabs' ? 'Tab' : 'Overview';
    if (!tab) {
      if (!spec.create) continue; // only the tabs P&L Check makes are made
      const levelIds = spec.create.levels.map((n) => ourNamed(config, n)?.id);
      if (levelIds.some((id) => !id)) continue; // a level header isn't there
      const cols = wantedOf(config, spec, { hierarchyHeaderIds: levelIds });
      put(tabB, {
        id: `overview:${spec.name}`,
        kind: 'overview',
        title: spec.name,
        current: '—',
        next: `New Overview Tab · levels ${spec.create.levels.join(' › ')} · ${spec.columns === 'all' ? `every Our Header (${cols.length} now)` : `${cols.length} columns`} · cards: ${(spec.cards || []).filter(cardSpec).join(', ') || '—'}`,
        why: spec.create.why,
        needs: cardNeedsOf(spec.cards || []),
        apply: (c) => {
          if (tabNamed(c, 'overviewTabs', spec.name)) return c;
          const ids = spec.create.levels.map((n) => ourNamed(c, n)?.id).filter(Boolean);
          const order = Math.max(-1, ...(c.overviewTabs || []).map((o) => Number(o.order) || 0)) + 1;
          const made = { ...makeOverviewTab(spec.name, order), icon: spec.create.icon, hierarchyHeaderIds: ids, fixedHeaderId: ids[0], titleCardIds: cardIdsFor(c, spec.cards || []) };
          const headerIds = columnsAfter(c, spec, made);
          return { ...c, overviewTabs: [...(c.overviewTabs || []), { ...made, headerIds, totals: totalsAfter(c, made, headerIds) }] };
        },
      });
      continue;
    }
    // columns
    const now = tab.headerIds || [];
    const after = columnsAfter(config, spec, tab);
    const added = after.filter((id) => !now.includes(id)).map((id) => headerName(config, id));
    // what this Apply makes that the tab will show too
    const coming = madeNames.filter((n) => (spec.mp
      ? NEW_HEADERS.find((s) => s.name === n).subs.includes(spec.mp) || MP_COLUMNS.includes(n)
      : spec.columns === 'all' || (spec.columns || []).includes(n)));
    if (added.length || coming.length) {
      const names = [...added, ...coming.filter((n) => !added.includes(n))];
      put(tabB, {
        id: `tabCols:${spec.key}:${spec.name}`,
        kind: 'tabCols',
        title: `${spec.name} ${what}`,
        current: `${now.length} columns`,
        next: `+ ${names.length}: ${short(names)}`,
        why: spec.why || '',
        needs: [],
        apply: (c) => {
          const t = tabNamed(c, spec.key, spec.name);
          return t ? withTab(c, spec.key, t.id, (x) => ({ headerIds: columnsAfter(c, spec, x) })) : c;
        },
      });
    }
    // Title Cards
    if (spec.cards?.length) {
      const have = tab.titleCardIds || [];
      const wantNames = [...spec.cards.filter(cardSpec), ...have.map((id) => nameOfCard(config, id)).filter((n) => !spec.cards.some((x) => norm(x) === norm(n) || (cardSpec(x)?.from || []).some((f) => norm(f) === norm(n))))];
      if (have.map((id) => nameOfCard(config, id)).join('|') !== wantNames.join('|')) {
        put(tabB, {
          id: `tabCards:${spec.key}:${spec.name}`,
          kind: 'tabCards',
          title: `${spec.name} ${what}`,
          current: have.length ? have.map((id) => nameOfCard(config, id)).join(' · ') : '(no cards)',
          next: wantNames.join(' · '),
          why: 'Title Cards in the order the P&L is worked out.',
          needs: cardNeedsOf(spec.cards),
          apply: (c) => {
            const t = tabNamed(c, spec.key, spec.name);
            return t ? withTab(c, spec.key, t.id, (x) => ({ titleCardIds: cardIdsFor(c, spec.cards, x.titleCardIds || []) })) : c;
          },
        });
      }
    }
    // Total row
    const rules = totalsAfter(config, tab, after, spec.key);
    if (Object.keys(rules).length) {
      put(tabB, {
        id: `totals:${spec.key}:${spec.name}`,
        kind: 'totals',
        title: `${spec.name} ${what}`,
        current: Object.keys(rules).map((id) => `${headerName(config, id)}: ${tab.totals?.[id]?.mode || 'auto'}`).join(' · '),
        next: ruleText(config, rules).join(' · '),
        why: 'A % column’s Total is the % of the totals — the average of the rows’ % is not the table’s %. Contribution shares add up to 100.',
        needs: [],
        apply: (c) => {
          const t = tabNamed(c, spec.key, spec.name);
          if (!t) return c;
          return withTab(c, spec.key, t.id, (x) => ({ totals: { ...(x.totals || {}), ...totalsAfter(c, x, x.headerIds || [], spec.key) } }));
        },
      });
    }
  }

  const cleanup = cleanupList(config, new Set([...items.values()].filter((it) => it.base).map((it) => norm(it.base))));

  // Sum / Avg on every main header — not on one Clean Up lists.
  const junk = new Set(cleanup.remove.map((e) => e.id));
  for (const h of config.headers || []) {
    if (!canCombine(h) || isAmazon(h) || junk.has(h.id)) continue;
    const want = combineWanted(h);
    if (h.combine === want) continue;
    put(cb, {
      id: `combine:${h.id}`,
      kind: 'combine',
      title: h.name,
      current: h.combine ? COMBINE_LABEL[h.combine] || h.combine : `not set (${COMBINE_LABEL[defaultCombine(h)]} by default)`,
      next: COMBINE_LABEL[want],
      why: want === 'avg' ? 'A rate / average / per-order value — the marketplaces’ values averaged, never added up.' : 'A count or an amount — the marketplaces’ values added up.',
      needs: [],
      apply: (c) => patchHeader(c, h.id, { combine: want }),
    });
  }

  return {
    marketplaces: mps,
    batches: batches.filter((b) => b.items.length),
    cleanup,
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
  const order = ['new', 'mapping', 'formula', 'shared', 'format', 'combine', 'description', 'rename', 'card', 'cardNew', 'overview', 'tabCols', 'tabCards', 'totals'];
  const list = [...plan.items.values()].filter((it) => picked.has(it.id)).sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return list.reduce((c, it) => it.apply(c), config);
}

// Clean up: one header (with its marketplace headers and their column
// mappings) deleted — what its Delete button does. Pure.
export const withPnlCleanup = (config, id) => withCleanup(config, [id]);

// Clean Up: one column taken off one Tab / Overview Tab (`key` 'tabs' /
// 'overviewTabs') with its Total row rule — the header itself stays. Pure.
export function withPnlColumnOff(config, key, tabId, headerId) {
  return {
    ...config,
    [key]: (config[key] || []).map((t) => {
      if (t.id !== tabId) return t;
      const totals = { ...(t.totals || {}) };
      delete totals[headerId];
      return { ...t, headerIds: (t.headerIds || []).filter((id) => id !== headerId), ...(t.totals ? { totals } : {}) };
    }),
  };
}

// Clean Up: one Title Card deleted (off every Tab / Overview too). Pure.
export const withPnlCardCleanup = (config, id) => withoutTitleCard(config, id);

// Links from an Our Header to sub headers that are gone, dropped. Pure.
export function withoutDeadLinks(config, id) {
  const ids = new Set((config.headers || []).map((h) => h.id));
  return patchHeader(config, id, { fromHeaders: ((config.headers || []).find((h) => h.id === id)?.fromHeaders || []).filter((x) => ids.has(x)) });
}
