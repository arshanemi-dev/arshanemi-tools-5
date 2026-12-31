import { accountInMarketplace } from './brands';
import { isNonOrderRow } from './nonOrderRows';

// ── Myntra rules ──────────────────────────────────────────────────────────
// Rules that apply to Myntra only. Every other marketplace is left as it is.
// Each rule here is also shown on the dashboard's Rules page (rulesInfo.js
// FILTER_RULES.myntra), so nothing is hidden. Pure.
//
// Myntra's files: the Seller Orders Report (one line per order item — the
// only one with a "size" column, filled on every line), the Return Delivery
// Report and Seller Returns Report (a SKU, no size), and the Payment file
// (no SKU, no size).
//
// Rule 1 — Upload File & Cost Sheet tab and the SKU Cost sheet download
//   (asked on 2026-12-29): a SKU line comes from Seller Orders Report rows
//   only. A return or payment whose order is not in an uploaded Orders
//   Report (placed in an earlier month) made a line with a blank Size. Told
//   by the Size: a row has one only when its order's Orders Report line is
//   in it. Only that tab's table and that sheet — Title Cards and every
//   other tab still count every row.
//
// Rule 2 — Unsettled by the WHOLE order (asked on 2026-12-29), the Myntra
//   Unsettled Amount and Unsettled Order headers only — the same as Meesho's
//   Rule 6: when any row of the order (same account + Order-Id) has a
//   Transaction-Id (the Payment file's NEFT_Ref), Myntra paid it, so none of
//   its rows is unsettled. Before, an Orders Report line not joined with its
//   payment (no Transaction-Id of its own) was counted as unpaid. Done with
//   a hidden value, "Myntra Paid Order" (Yes on every row of such an order),
//   which the two formulas also ask to be blank — the rest of each formula
//   stays as Template Settings has it. Worked out with the numbers, never
//   saved.
//   And (asked on 2026-12-30) only a DELIVERED order can be unsettled: the
//   template's "every status but F" (finalPlFix.js, 2026-12-08) also counted
//   RTO orders, which Myntra never pays — read here as Status C with no
//   Return Type. An order with two items (two SKUs) was counted once per
//   SKU: a second hidden value, "Myntra Same Order", marks the lines after
//   the first, and Unsettled Order leaves them out (Unsettled Amount still
//   adds every line). Pending Order Id — what the Pending Settlement tab lists
//   — goes by the same orders.
//
// Rule 3 — NEFT_Ref is the Transaction-Id (asked on 2026-12-30): the common
//   Transaction-Id header has no Myntra column of its own, only
//   Myntra_Transaction-Id does. The upload merge and the save read the common
//   one, so every Myntra payment looked like it had no payment id, and an
//   order paid in two Payment files kept only the last file's payment.
//   withMyntraTransactionId gives the common header Myntra's own mapping —
//   only while Template Settings maps none for Myntra (effectiveConfig.js
//   readingConfig).
//
// Rule 4 — an older saved copy goes once a fuller one holds all of it (asked
//   on 2026-12-30): the Payment file has no SKU and no Size, so a payment
//   uploaded before its Orders Report was saved under another key than the
//   joined row, and both came back on refresh — counted twice
//   (myntraStaleCopies, used by mergeRows.js withoutStaleCopies).
//   The other way round too: a line uploaded again that an earlier row
//   already holds in full adds nothing and is left out (myntraRepeatedRows,
//   used by mergeRows.js replaceEarlierCopies). Matched by SKU + Size, a
//   payment (it has neither) never found the row it had been joined to.

// Rule 5 — Exchange, Lost and Net Order (asked on 2026-12-30): the formulas
//   looked for "exchange" in Return Type and "Lost" in Status, which Myntra
//   never writes there — always 0. An exchange is `comments` = exchange in the
//   Payment file, or a filled `exchange_id` in the Seller Returns Report; a
//   lost order has a `lost date` in the Seller Orders Report. Read off the
//   rows' own columns (they keep every one), so saved rows are read too, and
//   counted with hidden values (withMyntraExchangeLost). Net Order takes off
//   only those not already out of it (RTO, F, Customer Return).

// Rule 6 — fees, GST, TCS and TDS from the Payment file's own columns (asked
//   on 2026-12-30): the formulas added a refund's line (Order_Type Reverse)
//   like one more sale, so the fees, and the GST / TCS / TDS credit in Tax
//   Ledger, came out far too big and P&L stood above the settlement. Every
//   payment line adds up as
//     Settled_Amount = ±(customer_paid_amt − Commission − TCS − TDS) − logistics
//   (− for a Reverse line), so each one is read off the row that way, as
//   hidden values the five formulas add up (withMyntraTaxLines). The rest —
//   Tax Ledger — reads those headers as before.

// Rule 7 — an order of several products (asked on 2026-12-30): Myntra's Order-Id
//   is the whole order, so costsOncePerOrder kept one product's cost and
//   dropped the others'. And its payment (no SKU) joins none of them, so the
//   row with the cost had no Transaction-Id and the cost formulas left it
//   out: such an order had no product cost at all. Now each SKU of it is
//   priced by itself (myntraItemReader), Office Expense stays once per order
//   (withMyntraOfficeOnce), and Sold Product Cost and Dispatched Office Expense
//   ask for "Myntra Paid Order" (Rule 2) in place of a Transaction-Id on the
//   row itself (myntraCostFormula).

// Rule 8 — product cost on delivered items only (asked on 2026-12-30): the
//   Product Cost column also showed the cost of cancelled (F) and returned
//   items — withoutCameBackCosts doesn't know Myntra's "F", nor its Return
//   Type. Their Product Cost, Product GST In and Final Product Cost are blank
//   now (withMyntraDeliveredCosts), by item. The Sold Product Cost formula
//   left them out already.

// Rule 9 — no Tax Ledger in P&L (asked on 2026-12-30): Myntra_Order Wise P&L
//   is P&L Before Tax alone. Account Level P&L, Avg P&L / Order and the other
//   P&L headers read it, so they follow. The Tax Ledger header and card stay.

// Rule 10 — a date range counts only orders placed in it (asked on
//   2026-12-31): the Payment file has no order date, so a payment of an order
//   that is in no uploaded Seller Orders Report went by the day it was paid —
//   September's orders paid in October came into October's Settlement and P&L,
//   with no product cost (no SKU). Such a row is marked `olderOrder`
//   (withMyntraOrderDates), which resolveTemplate.js filterDateOf puts before
//   every range. A payment row that joined no product of its order (Rule 7)
//   takes its order's date. Banking still goes by the payment date.

// Rule 11 — each product of an order by itself (asked on 2026-12-31, checking
//   October's P&L against the files): in an order of several products a payment
//   line had no SKU, or another product's, and one product's return was joined
//   to every line of the order. Each line's product is read from its order line
//   id, and a Return Type stays only on the product its seller_sku_code names
//   (withMyntraOrderLines). P&L Before EXP was blank — its cost not taken off —
//   on a line with no settlement of its own; it asks for a paid order now.
//
// Rule 12 — Dispatch Amount once per product (asked on 2026-12-31): every
//   payment line of a product carried the sale amount again, so Dispatch
//   Amount, Return Amount and Net Sales came out far too high
//   (withMyntraSaleOnce).

export const MYNTRA = 'Myntra';
export const MYNTRA_UPLOAD_RULE = 'Myntra: a SKU line on the Upload File & Cost Sheet tab, and in the SKU Cost sheet download, comes from the Seller Orders Report only — the one Myntra file with a Size. A return or payment whose order is not in an uploaded Seller Orders Report makes no line there.';

export const MYNTRA_PAYMENT_RULE = 'Myntra: the Payment file’s NEFT_Ref is the Transaction-Id. An order paid in two or more Payment files (different NEFT_Ref) keeps every payment, and its settlement is their sum. The same payment uploaded again replaces its earlier copy. It does not matter if the files are uploaded together or one by one.';
export const MYNTRA_COPY_RULE = 'Myntra: the Payment file has no SKU and no Size. When a payment or return is uploaded before its Seller Orders Report, it is saved alone first, and saved again once joined with its order. The older copy is then left out, so its money is counted once. A line uploaded again that a saved row already holds in full adds nothing. A row is an older copy only when a fuller row of the same Account Name + Order-Id holds every value it has. The files can be uploaded in any order.';

// Is this a Myntra row? By its Account Name ("Myntra_<Brand>"), else — a row
// saved before rows had one — by its platform.
export function isMyntraRow(row) {
  const company = String(row?.company ?? '').trim();
  if (company) return accountInMarketplace(company, MYNTRA);
  return String(row?.platform ?? '').trim().toLowerCase() === MYNTRA.toLowerCase();
}

// Rule 1: the rows that table and sheet are built from. `sizeOf(row)` = the
// row's Size ('' when none). Same array back when no row is left out.
export function myntraUploadRows(rows, { sizeOf } = {}) {
  if (!Array.isArray(rows) || typeof sizeOf !== 'function') return rows;
  const kept = rows.filter((r) => !isMyntraRow(r) || String(sizeOf(r) ?? '').trim() !== '');
  return kept.length === rows.length ? rows : kept;
}

// ── Rule 3: NEFT_Ref is the Transaction-Id ────────────────────────────────
const TRANSACTION_ID = 'hdr_transaction_id'; // templateSchema.js RESERVED_HEADER_IDS.transactionId

// `byHeader` = header id → { [marketplace id]: { exact, sources } }
// (readingConfig). Myntra's own mapping(s) for the common Transaction-Id
// header, taken from the marketplace header(s) that feed it — or null when it
// has one already, or there is none to take.
export function myntraTransactionReading(byHeader, { marketplaceId, fromHeaderIds = [] } = {}) {
  if (!marketplaceId || byHeader.get(TRANSACTION_ID)?.[marketplaceId]) return null;
  const found = fromHeaderIds.map((id) => byHeader.get(id)?.[marketplaceId]).filter(Boolean);
  if (!found.length) return null;
  return { exact: found.every((r) => r.exact), sources: found.flatMap((r) => r.sources) };
}
export const isMyntraMarketplace = (name) => String(name ?? '').trim().toLowerCase() === MYNTRA.toLowerCase();

// One Myntra row, listed under its account + Order-Id. → { list, item }, or
// null for another marketplace's row / one with no Order-Id.
function addToOrder(byOrder, row, { orderIdOf, txnOf, sizeOf }, extra = {}) {
  const id = isMyntraRow(row) ? String(orderIdOf(row) ?? '').trim() : '';
  if (!id) return null;
  const key = `${String(row.company ?? '').trim().toLowerCase()}\u0000${id}`;
  if (!byOrder.has(key)) byOrder.set(key, []);
  const list = byOrder.get(key);
  const sku = String(row.sku ?? '').trim().toLowerCase();
  const item = { ...extra, row, sku: sku === '—' ? '' : sku, size: String(sizeOf(row) ?? '').trim().toLowerCase(), txn: String(txnOf(row) ?? '').trim() };
  list.push(item);
  return { list, item };
}
const fits = (small, big) => !small || small === big;
const couldHold = (big, small) => fits(small.sku, big.sku) && fits(small.size, big.size) && fits(small.txn, big.txn);

// ── Rule 4: an older saved copy goes ──────────────────────────────────────
// `rows` = the rows saved in the account. `orderIdOf` / `txnOf` / `sizeOf`
// read a row; `holdsAll(big, small)` = big has every sheet value small has.
// → Map(older copy → the fuller row that stands for it). SKU, Size and
// Transaction-Id must each be the same, or blank on the older copy; two rows
// holding the same as each other are both kept.
export function myntraStaleCopies(rows, readers) {
  const { holdsAll } = readers;
  const byOrder = new Map();
  for (const row of rows) addToOrder(byOrder, row, readers);
  const out = new Map();
  for (const list of byOrder.values()) {
    if (list.length < 2) continue;
    const fuller = (a, b) => a !== b && couldHold(a, b)
      && holdsAll(a.row, b.row) && !holdsAll(b.row, a.row);
    for (const small of list) {
      // The fullest one: a row that is itself an older copy stands for nothing.
      const big = list.find((e) => fuller(e, small) && !list.some((x) => fuller(x, e)));
      if (big) out.set(small.row, big.row);
    }
  }
  return out;
}

// The lines of `uploads` (oldest first) that a row of an EARLIER upload
// already holds in full → Set of rows to leave out. Lines of one file never
// stand for each other.
export function myntraRepeatedRows(uploads, readers) {
  const byOrder = new Map();
  const repeated = new Set();
  uploads.forEach((u, from) => {
    for (const row of u.rows || []) {
      const added = addToOrder(byOrder, row, readers, { from });
      if (!added) continue;
      const { list, item } = added;
      if (!list.some((e) => e.from < from && couldHold(e, item) && readers.holdsAll(e.row, row))) continue;
      repeated.add(row);
      list.pop();
    }
  });
  return repeated;
}

// ── Rule 2: Unsettled by the whole order ──────────────────────────────────
export const MYNTRA_PAID_FLAG = { id: 'hdr_myntra_paid_order', name: 'Myntra Paid Order' };
export const MYNTRA_UNSETTLED_RULE = 'Myntra: if any row of the order (same Account Name + Order-Id) has a Transaction-Id (the Payment file’s NEFT_Ref), Myntra paid it, so no row of that order is unsettled — even an Orders Report line saved apart from its payment. Only the Unsettled Order, Unsettled Amount and Pending Order Id headers work this way.';

export const MYNTRA_REPEAT_FLAG = { id: 'hdr_myntra_same_order', name: 'Myntra Same Order' };
export const MYNTRA_DELIVERED_RULE = 'Myntra: only a delivered order (Status C) with no Return Type can be unsettled. RTO, F (cancelled) and returned orders are not: Myntra does not pay for them. An order with two or more items is ONE unsettled order; the Dispatch Amount of each of its items goes into Unsettled Amount. The Pending Settlement tab lists the same orders (an order with two items on a line for each). Only the Unsettled Order, Unsettled Amount and Pending Order Id headers work this way.';

const NOT_CANCELLED = /\[\s*Myntra_Status\s*\]\s*,\s*"<>F"(?!\s*,\s*")/gi;
const NOT_PAID = /\[\s*Transaction-Id\s*\]\s*,\s*"="/gi;
const UNSETTLED_NAMES = new Set(['myntraunsettledorder', 'myntraunsettledamount', 'myntrapendingorderid']);
const letters = (v) => String(v ?? '').toLowerCase().replace(/[^a-z]/g, '');

// An Unsettled formula that also asks for no payment on any row of the
// order, and for a delivered order where it asked for "not F"; one that
// counts orders (COUNTUNIQUE) leaves out an order's further items too. The
// same formula back when it already does, or doesn't look for a blank
// Transaction-Id.
export const myntraUnsettledFormula = (formula) => {
  const text = String(formula ?? '');
  if (text.includes(`[${MYNTRA_PAID_FLAG.name}]`)) return formula;
  const once = /COUNTUNIQUE\(/i.test(text) ? `, [${MYNTRA_REPEAT_FLAG.name}], "="` : '';
  const paid = text.replace(NOT_PAID, (found) => `${found}, [${MYNTRA_PAID_FLAG.name}], "="${once}`);
  return paid === text ? formula : paid.replace(NOT_CANCELLED, '[Myntra_Status], "C", [Myntra_Return Type], "="');
};

// ── Rule 5: Exchange, Lost and Net Order ──────────────────────────────────
export const MYNTRA_EXCHANGE_FLAG = { id: 'hdr_myntra_exchange_order', name: 'Myntra Exchange Order' };
export const MYNTRA_LOST_FLAG = { id: 'hdr_myntra_lost_order', name: 'Myntra Lost Order' };
export const MYNTRA_OFF_FLAG = { id: 'hdr_myntra_take_off', name: 'Myntra Exchange Or Lost Left' };
export const MYNTRA_OFF_COUNT = { id: 'hdr_myntra_take_off_count', name: 'Myntra Exchange Or Lost To Take Off' };
const countOf = (flag) => `IF(COUNT([Account Name], "Myntra*") > 0, COUNTUNIQUE([Order-Id], [${flag.name}], "Yes"), 1/0)`;
export const MYNTRA_EXCHANGE_RULE = `Myntra: an order is an Exchange when a Payment file line of it has “exchange” in comments, or its Seller Returns Report line has an exchange_id. Return Type never says exchange. The order must be in an uploaded Seller Orders Report, and it counts once: ${countOf(MYNTRA_EXCHANGE_FLAG)}.`;
export const MYNTRA_LOST_RULE = `Myntra: an order is Lost when its Seller Orders Report line has a “lost date” (or its status is Lost). It counts once: ${countOf(MYNTRA_LOST_FLAG)}.`;
export const MYNTRA_NET_ORDER_RULE = `Myntra: Net Order = Delivered − Customer Return − the Exchange and Lost orders not already taken off. An exchange that is also in Customer Return (Return Type “Return”), or a lost order that is RTO or cancelled, is not taken off a second time. Myntra_Net Order reads [${MYNTRA_OFF_COUNT.name}] in place of [Myntra_Exchange] and [Myntra_Lost].`;

const LOOKS_FOR = {
  myntraexchange: [/COUNTUNIQUE\(\s*\[\s*Order-Id\s*\]\s*,\s*\[\s*Myntra_Return Type\s*\]\s*,\s*"\*?exchange\*?"\s*\)/i, MYNTRA_EXCHANGE_FLAG],
  myntralost: [/COUNTUNIQUE\(\s*\[\s*Order-Id\s*\]\s*,\s*\[\s*Myntra_Status\s*\]\s*,\s*"\*?lost\*?"\s*\)/i, MYNTRA_LOST_FLAG],
};
const NET_TAIL = /-\s*\[\s*Myntra_Exchange\s*\]\s*-\s*\[\s*Myntra_Lost\s*\]/i;

// ── Rule 10: a date range counts only orders placed in it ────────────────
export const MYNTRA_ORDER_DATE_RULE = 'Myntra: when dates are picked, only orders PLACED in those dates count — their settlement, refunds, costs and P&L, whichever month Myntra paid them in. The order date comes from the Seller Orders Report. A payment or return of an order that is in no uploaded Seller Orders Report has no known order date, so it is left out of every picked date range; it is not counted by its payment date. Example: 1–31 October: a September order paid in October is not counted; an October order paid in November is. To see an older month, upload that month’s Seller Orders Report: its orders then count in their own month, with their product cost. With no dates picked, every payment is counted. The Banking tab still goes by the payment date.';

// ── Rule 13: money of no order (NOD) ──────────────────────────────────────
export const MYNTRA_NOD = { id: 'hdr_myntra_nod', name: 'Myntra No Order Money' };
const BANK_USUAL = 'IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Order Wise Settlement]), 1/0)';
const BANK_OURS = `IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Order Wise Settlement])+SUM([${MYNTRA_NOD.name}]), 1/0)`;
export const MYNTRA_NOD_RULE = `Myntra: a line of the Payment file with no seller_order_id (Order_Type “NOD”) is money Myntra gives or cuts for the whole account, not for an order. Its Settled_Amount, plus or minus, goes into NEFT Wise Deductions, and so into Account Level P&L (= Order Wise P&L + NEFT Wise Deductions) and Bank/NEFT Settlement (read as ${BANK_OURS}). It is NOT in Order Wise Settlement, Order Wise P&L, P&L Before Tax or any order count. It has no order date, so in a date range it goes by its Payment_Date. Its NOD_Comment is shown as Deduction Id and NEFT Sheet/Id in the NEFT Wise Deductions tab. The same line uploaded again is counted once. Payment files uploaded before 31 Dec 2026 were saved without these lines: upload them again once.`;

// The headers those lines are read through, by name.
export function myntraNodHeaders(headers) {
  const ids = (...names) => (headers || []).filter((h) => names.includes(plain(h?.name))).map((h) => h.id);
  return {
    amountIds: ids('neft wise deductions', 'myntra_neft wise deductions'),
    noteIds: ids('deduction id', 'myntra_deduction id', 'neft sheet/id', 'myntra_neft sheet/id'),
    settlementIds: ids('order wise settlement', 'myntra_order wise settlement'),
  };
}
export function withMyntraNodLines(rows, { amountIds = [], noteIds = [], settlementIds = [] } = {}) {
  if (!Array.isArray(rows)) return rows;
  let changed = false;
  const out = rows.map((r) => {
    if (!isNonOrderRow(r) || !isMyntraRow(r)) return r;
    changed = true;
    const amount = num(r.meta?.Settled_Amount);
    const note = String(r.meta?.NOD_Comment ?? '').trim() || String(r.meta?.Order_Type ?? '').trim() || 'NOD';
    const each = (ids, v) => Object.fromEntries(ids.map((id) => [id, v]));
    return withFixed(r, { [MYNTRA_NOD.id]: amount, ...each(amountIds, amount), ...each(noteIds, note), ...each(settlementIds, '') }, { settlement: 0 });
  });
  return changed ? out : rows;
}

export function withMyntraOrderDates(rows, { orderIdOf } = {}) {
  if (!Array.isArray(rows)) return rows;
  const dates = new Map(); // order → its earliest Order Date
  for (const r of rows) {
    const key = r.orderDate ? orderOf(r, orderIdOf) : null;
    if (key && (!dates.has(key) || r.orderDate < dates.get(key))) dates.set(key, r.orderDate);
  }
  let changed = false;
  const out = rows.map((r) => {
    const key = r.orderDate ? null : orderOf(r, orderIdOf);
    if (!key) return r;
    changed = true;
    return dates.has(key) ? { ...r, orderDate: dates.get(key) } : { ...r, olderOrder: true };
  });
  return changed ? out : rows;
}

// ── Rule 11: each product of an order by itself ──────────────────────────
export const MYNTRA_LINE_RULE = 'Myntra: in an order with two or more products, each payment line goes to its own product, told by the order line id in the Payment file and the Seller Orders Report. A return counts only for the product it names (seller_sku_code), never for the other products of the order. P&L Before EXP takes the product cost off every product of a paid order, also one whose payment stands on another line.';
export const MYNTRA_SALE_RULE = 'Myntra: Dispatch Amount is the “final amount” of the Seller Orders Report, once for each product — not again for every payment or refund line of it. A cancelled product (F) has none: it was not sent. Return Amount is the Dispatch Amount of the returned products. Net Sales = Dispatch Amount of the delivered products (Status C) − Return Amount. The % under the P&L cards are of these Net Sales. An order in no uploaded Seller Orders Report shows what the customer paid (customer_paid_amt), without its refund lines.';
const PROFIT_COUNT = /COUNT\(\s*\[\s*Myntra_Order Wise Settlement\s*\]\s*\)\s*>\s*0/i;
export const myntraBeforeExpFormula = (h) => (h?.formula && letters(h.name) === 'myntraplbeforeexp'
  ? String(h.formula).replace(PROFIT_COUNT, `COUNT([${MYNTRA_PAID_FLAG.name}], "Yes") > 0`) : h?.formula);

const plain = (v) => String(v ?? '').trim().toLowerCase();
const withFixed = (r, values, more = {}) => ({ ...r, ...more, fixedValues: { ...(r.fixedValues || {}), ...values } });
const rowsByOrder = (rows, orderIdOf) => {
  const orders = new Map();
  for (const r of rows) {
    const key = orderOf(r, orderIdOf);
    if (!key) continue;
    if (!orders.has(key)) orders.set(key, []);
    orders.get(key).push(r);
  }
  return orders;
};

// `skuIds` / `returnIds` = the headers that show a row's SKU / Return Type.
export function withMyntraOrderLines(rows, { orderIdOf, skuIds = [], returnIds = [] } = {}) {
  if (!Array.isArray(rows)) return rows;
  const changes = new Map();
  for (const list of rowsByOrder(rows, orderIdOf).values()) {
    const skus = new Map(); // order line id → the SKU ordered on it
    for (const r of list) {
      const id = plain(r.meta?.['order line id']);
      if (id && skuOf(r)) skus.set(id, r.sku);
    }
    if (new Set([...skus.values()].map(plain)).size < 2) continue;
    for (const r of list) {
      const own = plain(r.meta?.['order line id']) || plain(r.meta?.order_line_id);
      const sku = skus.get(own);
      if (!sku) continue;
      const moved = plain(r.sku) !== plain(sku);
      const back = plain(r.meta?.seller_sku_code);
      const notItsReturn = back && back !== plain(sku);
      if (!moved && !notItsReturn) continue;
      changes.set(r, withFixed(r, {
        ...(moved ? Object.fromEntries(skuIds.map((id) => [id, sku])) : {}),
        ...(notItsReturn ? Object.fromEntries(returnIds.map((id) => [id, ''])) : {}),
      }, moved ? { sku } : {}));
    }
  }
  return changes.size ? rows.map((r) => changes.get(r) || r) : rows;
}

// ── Rule 12: Dispatch Amount once per product ─────────────────────────────
// `saleIds` = the headers that show the Dispatch Amount, `amountOf` reads it.
export function withMyntraSaleOnce(rows, { orderIdOf, statusOf, returnTypeOf, amountOf, itemOf, saleIds = [], returnIds = [] } = {}) {
  if (!Array.isArray(rows) || !statusOf || !amountOf || !saleIds.length) return rows;
  const changes = new Map();
  const set = (r, value, more = {}) => changes.set(r, withFixed(r, { ...Object.fromEntries(saleIds.map((id) => [id, value])), ...more }));
  for (const list of rowsByOrder(rows, orderIdOf).values()) {
    if (!list.some((r) => plain(statusOf(r)))) { // not in a Seller Orders Report
      for (const r of list) if (plain(r.meta?.Order_Type) === 'reverse') set(r, '');
      continue;
    }
    const items = new Map();
    for (const r of list) {
      const key = itemOf ? itemOf(r) : '';
      if (!items.has(key)) items.set(key, []);
      items.get(key).push(r);
    }
    for (const lines of items.values()) {
      const placed = lines.filter((r) => plain(statusOf(r)));
      const isReturn = (r) => !!returnTypeOf && plain(returnTypeOf(r)) === 'return';
      const keep = placed.find(isReturn) || placed[0];
      for (const r of lines) if (r !== keep || plain(statusOf(r)) === 'f') set(r, '');
      if (keep && !changes.has(keep) && !isReturn(keep) && lines.some(isReturn)) set(keep, amountOf(keep), Object.fromEntries(returnIds.map((id) => [id, 'Return'])));
    }
  }
  return changes.size ? rows.map((r) => changes.get(r) || r) : rows;
}

// ── Rule 7: an order of several products ──────────────────────────────────
export const MYNTRA_ITEM_COST_RULE = `Myntra: an order with two or more different products takes the Product Cost of EACH product. Only a product that is RTO, cancelled or returned takes none; the others in the order still do. Office Expense (Per Order) is taken once for the whole order. The Payment file has no SKU, so the payment of such an order stands on a line of its own: the cost is taken once any line of the order is paid. Sold Product Cost and Dispatched Office Expense read [${MYNTRA_PAID_FLAG.name}] = Yes in place of a filled [Transaction-Id].`;
const COST_NAMES = new Set(['myntrasoldproductcost', 'myntradispatchedofficeexpense']);
const HAS_PAYMENT = /\[\s*Transaction-Id\s*\]\s*,\s*"<>"/gi;
export const myntraCostFormula = (h) => (h?.formula && COST_NAMES.has(letters(h.name))
  ? String(h.formula).replace(HAS_PAYMENT, `[${MYNTRA_PAID_FLAG.name}], "Yes"`) : h?.formula);

const skuOf = (r) => { const s = String(r?.sku ?? '').trim().toLowerCase(); return s === '—' ? '' : s; };
const orderOf = (r, orderIdOf) => {
  const id = isMyntraRow(r) && !isNonOrderRow(r) ? String((orderIdOf ? orderIdOf(r) : null) ?? r.orderId ?? '').trim() : '';
  return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
};
// → (row) => its SKU when its Myntra order holds more than one, else ''.
// null when no order does.
export function myntraItemReader(rows, orderIdOf) {
  const skus = new Map(); // order → Set of SKUs
  for (const r of rows || []) {
    const sku = skuOf(r);
    const key = sku ? orderOf(r, orderIdOf) : null;
    if (!key) continue;
    if (!skus.has(key)) skus.set(key, new Set());
    skus.get(key).add(sku);
  }
  const several = new Set([...skus].filter(([, set]) => set.size > 1).map(([key]) => key));
  return several.size ? (r) => (skuOf(r) && several.has(orderOf(r, orderIdOf)) ? skuOf(r) : '') : null;
}

// Office Expense on one row of such an order — one that isn't cancelled when
// there is one. The same array back when there is nothing to take off.
export function withMyntraOfficeOnce(rows, { itemOf, orderIdOf, cancelledOf } = {}) {
  if (!itemOf) return rows;
  const orders = new Map(); // order → indexes of its rows with an office expense
  rows.forEach((r, i) => {
    if (!Number.isFinite(r.skuCost?.otherExpense) || !itemOf(r)) return;
    const key = orderOf(r, orderIdOf);
    if (!orders.has(key)) orders.set(key, []);
    orders.get(key).push(i);
  });
  let out = null;
  for (const list of orders.values()) {
    if (list.length < 2) continue;
    const keep = list.find((i) => !cancelledOf?.(rows[i])) ?? list[0];
    for (const i of list) {
      if (i === keep) continue;
      out ??= [...rows];
      const skuCost = { ...rows[i].skuCost };
      delete skuCost.otherExpense;
      out[i] = { ...rows[i], skuCost };
    }
  }
  return out || rows;
}

// ── Rule 8: product cost on delivered items only ─────────────────────────
export const MYNTRA_DELIVERED_COST_RULE = 'Myntra: only a delivered item (Status C) has a Product Cost, Product GST In and Final Product Cost. An item that is cancelled (F), RTO or returned (Return Type “Return”) has none — blank in the table and not in its total — because the product is with you. An item with another status (still on its way) has none until the order is paid. In an order of several products each one is looked at by itself. A Lost order keeps its cost: the product is gone. Office Expense (Per Order) is not changed. The Product Cost column also shows delivered items Myntra has not paid yet; Sold Product Cost, which P&L uses, counts them once paid.';
const PRODUCT_COSTS = ['cogs', 'costGst', 'finalCost'];

// `statusOf` / `returnTypeOf` / `txnOf` read a row; `itemOf` as in Rule 7.
// The same array back when there is nothing to take off.
export function withMyntraDeliveredCosts(rows, { orderIdOf, statusOf, returnTypeOf, txnOf, itemOf } = {}) {
  if (!Array.isArray(rows) || !statusOf) return rows;
  const text = (v) => String(v ?? '').trim().toLowerCase();
  const paid = new Set();
  const items = new Map(); // order + item → row indexes
  rows.forEach((r, i) => {
    const order = orderOf(r, orderIdOf);
    if (!order) return;
    if (txnOf && text(txnOf(r))) paid.add(order);
    const key = `${order}\u0000${itemOf ? itemOf(r) : ''}`;
    if (!items.has(key)) items.set(key, { order, list: [] });
    items.get(key).list.push(i);
  });
  let out = null;
  for (const { order, list } of items.values()) {
    const statuses = list.map((i) => text(statusOf(rows[i]))).filter(Boolean);
    const lost = statuses.includes('lost') || list.some((i) => columnValues(rows[i], 'lost date').length > 0);
    if (lost) continue;
    const back = statuses.some((s) => s === 'f' || s === 'rto') || (returnTypeOf && list.some((i) => text(returnTypeOf(rows[i])) === 'return'));
    const onItsWay = statuses.length > 0 && !statuses.includes('c') && !paid.has(order);
    if (!back && !onItsWay) continue;
    for (const i of list) {
      const has = PRODUCT_COSTS.filter((k) => rows[i].skuCost && k in rows[i].skuCost);
      if (!has.length && rows[i].costElsewhere) continue;
      const skuCost = { ...(rows[i].skuCost || {}) };
      for (const k of has) delete skuCost[k];
      out ??= [...rows];
      out[i] = { ...rows[i], skuCost, costElsewhere: true, cameBack: true };
    }
  }
  return out || rows;
}

// ── Rule 6: fees, GST, TCS and TDS from the Payment file ─────────────────
const lineFlag = (id, name, about) => ({ id: `hdr_myntra_line_${id}`, name: `Myntra Line ${name}`, about });
export const MYNTRA_TAX_LINES = {
  fees: lineFlag('fees', 'Fees', 'Commission (given back on a refund) + logistics charges of this payment line, GST included.'),
  feeGst: lineFlag('fee_gst', 'Fee GST', 'the GST inside those fees.'),
  tcs: lineFlag('tcs', 'TCS', 'the TCS Myntra cut on this payment line (minus on a refund).'),
  tds: lineFlag('tds', 'TDS', 'the TDS Myntra cut on this payment line (minus on a refund).'),
  saleGst: lineFlag('sale_gst', 'Sale GST', 'the GST inside customer_paid_amt (minus on a refund).'),
};
const { fees: FEES, feeGst: FEE_GST, tcs: TCS, tds: TDS, saleGst: SALE_GST } = MYNTRA_TAX_LINES;
export const MYNTRA_REFUND_RULE = 'Myntra: a refund line in the Payment file (Order_Type “Reverse”) is taken OFF the fees, GST, TCS and TDS — it is not one more sale. Each payment line adds up as: Settled_Amount = customer_paid_amt − Commission − TCS − TDS − logistics charges; on a Reverse line the first four are turned round (the customer’s money goes back, and so do the commission, TCS and TDS), and the logistics charges are still taken. Only the Total MP Fees, Marketplace GST In, TCS In, TDS In and Selling GST Out headers work this way; Tax Ledger adds those up as before.';
export const MYNTRA_TAX_RULE = 'Myntra: every tax is read from the Payment file. TCS = IGST_TCS + CGST_TCS + SGST_TCS. TDS = TDS. GST on the commission = Commission × 18 ÷ 118. GST on logistics = Logistics_Commission (or total_convenience_commission) less the charges it is made of (Shipping_Fee, delivery_charges, convenience_fee, pick_and_pack_fee, fixed_fee, Payment_Gateway_Fee), so 18% or 5% is as Myntra charged it. GST on sales = customer_paid_amt × Tax_Rate ÷ (100 + Tax_Rate).';
export const MYNTRA_TAX_FORMULAS = `Total MP Fees = 0 − SUM([${FEES.name}]) − Shipping Cost. Marketplace GST In = 0 − SUM([${FEE_GST.name}]). TCS In = 0 − SUM([${TCS.name}]). TDS In = 0 − SUM([${TDS.name}]). Selling GST Out = SUM([${SALE_GST.name}]). Tax Ledger = 0 − TCS In − TDS In − Marketplace GST In − Selling GST Out. The “Myntra Line …” values are hidden, worked out for each payment line. These are used in place of the usual formulas in Template Settings; a formula changed there to something else is used as it is.`;
export const MYNTRA_NO_TAX_RULE = 'Myntra: Tax Ledger is NOT part of P&L. Order Wise P&L = Settlement − Product Cost − Office Expense, the same as P&L Before Tax. Account Level P&L = Order Wise P&L + NEFT Wise Deductions. Avg P&L / Order and Profit Contribution % go by the same Order Wise P&L. The Tax Ledger header and card still show the GST, TCS and TDS, for information only. The formula [Myntra_P&L Before Tax]+[Myntra_Tax Ledger] in Template Settings is read as [Myntra_P&L Before Tax].';

const spaceless = (v) => String(v ?? '').replace(/\s+/g, '').toLowerCase();
const onlyMyntra = (value) => `IF(COUNT([Account Name], "Myntra*") > 0, ${value}, 1/0)`;
const WITHOUT_TAX = { myntraorderwisepl: ['[Myntra_P&L Before Tax]+[Myntra_Tax Ledger]', '[Myntra_P&L Before Tax]'] }; // Rule 9
// Header → [the usual formula Template Settings has, the one read instead].
const TAX_FORMULAS = {
  myntratotalmpfees: [onlyMyntra('SUM([Myntra_Order Wise Settlement])-SUM([Myntra_Dispatch Amount], [Myntra_Order Wise Settlement], "<>")-[Myntra_TCS In]-[Myntra_TDS In]-[Myntra_Shipping Cost]'), onlyMyntra(`0-SUM([${FEES.name}])-[Myntra_Shipping Cost]`)],
  myntramarketplacegstin: ['([Myntra_Total MP Fees]+[Myntra_Shipping Cost])*18/118', onlyMyntra(`0-SUM([${FEE_GST.name}])`)],
  myntratcsin: [onlyMyntra('0-SUM([Myntra_Taxable Amount])*0.005'), onlyMyntra(`0-SUM([${TCS.name}])`)],
  myntratdsin: [onlyMyntra('0-SUM([Myntra_Taxable Amount])*0.001'), onlyMyntra(`0-SUM([${TDS.name}])`)],
  myntrasellinggstout: [onlyMyntra('SUM([Myntra_Dispatch Amount], [Myntra_Taxable Amount], "<>")-SUM([Myntra_Taxable Amount])'), onlyMyntra(`SUM([${SALE_GST.name}])`)],
};
const inPlaceOf = (list, h) => {
  const [usual, ours] = list[letters(h?.name)] || [];
  return usual && spaceless(h.formula) === spaceless(usual) ? ours : h?.formula;
};
export const myntraProfitFormula = (h) => inPlaceOf(WITHOUT_TAX, h);
export function myntraTaxFormula(h) {
  return inPlaceOf(TAX_FORMULAS, h);
}

const LOGISTICS = ['Logistics_Commission', 'total_convenience_commission'];
const LOGISTICS_PARTS = ['Shipping_Fee', 'delivery_charges', 'convenience_fee', 'pick_and_pack_fee', 'fixed_fee', 'Payment_Gateway_Fee'];
const num = (v) => { const n = Number(String(v ?? '').replace(/[,₹\s]/g, '')); return Number.isFinite(n) ? n : 0; };
const filled = (v) => String(v ?? '').trim() !== '';

// One row's payment line → { fees, feeGst, tcs, tds, saleGst }, or null when
// it has none (no Settled_Amount, or no customer_paid_amt: a NOD line).
export function myntraTaxLine(row) {
  const m = [row?.meta, ...Object.values(row?.bySource || {})].find((x) => filled(x?.Settled_Amount) && filled(x?.customer_paid_amt));
  if (!m) return null;
  const add = (columns) => columns.reduce((sum, c) => sum + num(m[c]), 0);
  const way = String(m.Order_Type ?? '').trim().toLowerCase() === 'reverse' ? -1 : 1;
  const paid = num(m.customer_paid_amt);
  const commission = way * num(m.Commission);
  const logistics = add(LOGISTICS);
  const parts = add(LOGISTICS_PARTS);
  const gst = add(['igst_amount', 'cgst_amount', 'sgst_amount']);
  const rate = filled(m.Tax_Rate) ? num(m.Tax_Rate) : (num(m.taxable_amount) ? (gst / num(m.taxable_amount)) * 100 : 0);
  return {
    fees: commission + logistics,
    feeGst: (commission * 18) / 118 + (parts ? logistics - parts : (logistics * 18) / 118),
    tcs: way * add(['IGST_TCS', 'CGST_TCS', 'SGST_TCS']),
    tds: way * num(m.TDS),
    saleGst: (way * paid * rate) / (100 + rate),
  };
}

// Every Myntra payment row with those as hidden values. The same array back
// when there is none.
export function withMyntraTaxLines(rows) {
  if (!Array.isArray(rows)) return rows;
  let changed = false;
  const out = rows.map((r) => {
    const line = isMyntraRow(r) ? myntraTaxLine(r) : null;
    if (!line) return r;
    changed = true;
    const values = Object.fromEntries(Object.entries(line).map(([k, v]) => [MYNTRA_TAX_LINES[k].id, v]));
    return { ...r, fixedValues: { ...(r.fixedValues || {}), ...values } };
  });
  return changed ? out : rows;
}

// One Myntra header's formula by Rule 5 — the same one back for any other
// header, or when Template Settings has another formula than the usual one.
function myntraCountFormula(h) {
  const formula = h?.formula;
  if (!formula) return formula;
  const name = letters(h.name);
  if (name === 'myntranetorder') return String(formula).replace(NET_TAIL, `-[${MYNTRA_OFF_COUNT.name}]`);
  const [looks, flag] = LOOKS_FOR[name] || [];
  return looks ? String(formula).replace(looks, `COUNTUNIQUE([Order-Id], [${flag.name}], "Yes")`) : formula;
}

// A column of a row's own sheets, whichever of its files it came from.
function columnValues(row, column) {
  const all = [row?.meta, ...Object.values(row?.bySource || {})];
  return all.map((m) => String(m?.[column] ?? '').trim()).filter(Boolean);
}
const isExchangeRow = (r) => columnValues(r, 'comments').some((v) => v.toLowerCase() === 'exchange')
  || columnValues(r, 'exchange_id').some((v) => !/^(0|null|na|n\/a|-)$/i.test(v));

// Marks one line of each Exchange / Lost order (an order's SKUs are rows of
// their own in the tables, so marking every line counted it once per SKU).
// The line is one of its Seller Orders Report's — the exchanged item when
// that is known — so it falls in the month the order was placed.
export function withMyntraExchangeLost(rows, { orderIdOf, statusOf, returnTypeOf } = {}) {
  if (!Array.isArray(rows) || typeof orderIdOf !== 'function' || typeof statusOf !== 'function') return rows;
  const text = (v) => String(v ?? '').trim().toLowerCase();
  const orders = new Map();
  for (const r of rows) {
    const id = isMyntraRow(r) ? String(orderIdOf(r) ?? '').trim() : '';
    if (!id) continue;
    const key = `${text(r.company)}\u0000${id}`;
    if (!orders.has(key)) orders.set(key, []);
    orders.get(key).push(r);
  }
  const marks = new Map(); // row → flag ids
  const mark = (row, flag) => marks.set(row, [...(marks.get(row) || []), flag.id]);
  for (const list of orders.values()) {
    const placed = list.filter((r) => text(statusOf(r)));
    if (!placed.length) continue;
    const isLost = (r) => text(statusOf(r)) === 'lost' || columnValues(r, 'lost date').length > 0;
    const exchange = list.some(isExchangeRow) ? placed.find(isExchangeRow) || placed[0] : null;
    const lost = placed.find(isLost) || null;
    if (exchange) mark(exchange, MYNTRA_EXCHANGE_FLAG);
    if (lost) mark(lost, MYNTRA_LOST_FLAG);
    const line = exchange || lost;
    const alreadyOff = line && (['f', 'rto'].includes(text(statusOf(line))) || (returnTypeOf && list.some((r) => text(returnTypeOf(r)) === 'return')));
    if (line && !alreadyOff) mark(line, MYNTRA_OFF_FLAG);
  }
  if (!marks.size) return rows;
  return rows.map((r) => (marks.has(r)
    ? { ...r, fixedValues: { ...(r.fixedValues || {}), ...Object.fromEntries(marks.get(r).map((id) => [id, 'Yes'])) } }
    : r));
}

// The config the numbers are worked out with: the two headers with that
// formula, and the hidden value they read. The same config back when there
// is nothing to change. Kept per config, so its caches still hit.
const MYNTRA_CONFIGS = new WeakMap();
export function withMyntraHeaders(config) {
  if (!config || typeof config !== 'object' || !Array.isArray(config.headers)) return config;
  if (MYNTRA_CONFIGS.has(config)) return MYNTRA_CONFIGS.get(config);
  let changed = false;
  let marked = false;
  let taxed = false;
  let profit = false;
  let bank = false;
  const headers = config.headers.map((h) => {
    if (letters(h?.name) === 'myntrabankneftsettlement' && spaceless(h.formula) === spaceless(BANK_USUAL)) { bank = true; return { ...h, formula: BANK_OURS }; }
    const tax = myntraTaxFormula(h);
    if (tax !== h?.formula) { taxed = true; return { ...h, formula: tax }; }
    const noTax = myntraProfitFormula(h);
    if (noTax !== h?.formula) { profit = true; return { ...h, formula: noTax }; }
    const cost = myntraBeforeExpFormula({ ...h, formula: myntraCostFormula(h) });
    if (cost !== h?.formula) { changed = true; return { ...h, formula: cost }; }
    const counts = myntraCountFormula(h);
    if (counts !== h?.formula) { marked = true; return { ...h, formula: counts }; }
    if (!UNSETTLED_NAMES.has(letters(h?.name)) || !h.formula) return h;
    const formula = myntraUnsettledFormula(h.formula);
    if (formula === h.formula) return h;
    changed = true;
    return { ...h, formula };
  });
  if (changed && !headers.some((h) => h.id === MYNTRA_PAID_FLAG.id)) {
    headers.push({ id: MYNTRA_PAID_FLAG.id, name: MYNTRA_PAID_FLAG.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Myntra rules): Yes on every row of an order that has a Transaction-Id on any of its rows (Myntra paid it).' });
    headers.push({ id: MYNTRA_REPEAT_FLAG.id, name: MYNTRA_REPEAT_FLAG.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Myntra rules): Yes on each further item of an unpaid order, so the order counts once.' });
  }
  if (marked) {
    const about = {
      [MYNTRA_EXCHANGE_FLAG.id]: 'Yes on one line of every Exchange order.',
      [MYNTRA_LOST_FLAG.id]: 'Yes on one line of every Lost order.',
      [MYNTRA_OFF_FLAG.id]: 'Yes on one line of every Exchange or Lost order that Net Order still has to take off.',
    };
    for (const f of [MYNTRA_EXCHANGE_FLAG, MYNTRA_LOST_FLAG, MYNTRA_OFF_FLAG]) {
      if (!headers.some((h) => h.id === f.id)) headers.push({ id: f.id, name: f.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: `Worked out by the dashboard (Myntra rules): ${about[f.id]}` });
    }
    if (!headers.some((h) => h.id === MYNTRA_OFF_COUNT.id)) headers.push({ ...MYNTRA_OFF_COUNT, type: 'formula', format: 'int', isHidden: true, showInTable: false, formula: countOf(MYNTRA_OFF_FLAG), description: 'Worked out by the dashboard (Myntra rules): the Exchange and Lost orders not already taken off as RTO, Cancelled or Customer Return.' });
  }
  if (taxed) {
    for (const f of Object.values(MYNTRA_TAX_LINES)) {
      if (!headers.some((h) => h.id === f.id)) headers.push({ id: f.id, name: f.name, type: 'number', format: 'money', isHidden: true, showInTable: false, description: `Worked out by the dashboard (Myntra rules): ${f.about}` });
    }
  }
  if (bank && !headers.some((h) => h.id === MYNTRA_NOD.id)) headers.push({ ...MYNTRA_NOD, type: 'number', format: 'money', isHidden: true, showInTable: false, description: 'Worked out by the dashboard (Myntra rules): the money of a Payment file line with no order number (NOD).' });
  const out = changed || marked || taxed || profit || bank ? { ...config, headers } : config;
  MYNTRA_CONFIGS.set(config, out);
  return out;
}

// Every row of a paid order reads Myntra Paid Order = Yes (`fixedValues`,
// resolveTemplate.js readHeaderValue). `orderIdOf(row)` / `txnOf(row)` = its
// Order-Id / Transaction-Id. `deliveredOf(row)` = is it a delivered line with
// no return: of an unpaid order's such lines, every one after the first reads
// Myntra Same Order = Yes. The same array back when there is nothing to mark.
export function withMyntraPaidOrders(rows, { orderIdOf, txnOf, deliveredOf = null } = {}) {
  if (!Array.isArray(rows) || typeof orderIdOf !== 'function' || typeof txnOf !== 'function') return rows;
  const keyOf = (r) => {
    const id = String(orderIdOf(r) ?? '').trim();
    return id ? `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}` : null;
  };
  const paid = new Set();
  for (const r of rows) {
    if (!isMyntraRow(r) || !String(txnOf(r) ?? '').trim()) continue;
    const key = keyOf(r);
    if (key) paid.add(key);
  }
  const counted = new Set();
  let changed = false;
  const out = rows.map((r) => {
    if (!isMyntraRow(r)) return r;
    const key = keyOf(r);
    if (!key) return r;
    let flag = null;
    if (paid.has(key)) flag = MYNTRA_PAID_FLAG.id;
    else if (deliveredOf?.(r)) {
      if (counted.has(key)) flag = MYNTRA_REPEAT_FLAG.id;
      counted.add(key);
    }
    if (!flag) return r;
    changed = true;
    return { ...r, fixedValues: { ...(r.fixedValues || {}), [flag]: 'Yes' } };
  });
  return changed ? out : rows;
}
