import { accountInMarketplace } from './brands';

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
//
// Rule 6 — Shipping Cost (asked on 2026-12-30): Myntra's shipping headers are
//   mapped to nothing, so it was always 0. Myntra charges shipping on the
//   Reverse line of a returned order only: `Shipping_Fee` up to October 2026,
//   `delivery_charges` since — two names, so a mapping to one would refuse
//   the other files at upload. Worked out here instead, with its GST, as a
//   minus like Meesho's and Flipkart's. The settlement is already less this
//   money: it only moves out of Total MP Fees, P&L stays the same. An order
//   with a return shipping charge has no Forward Shipping Cost.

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

// ── Rule 6: Shipping Cost ─────────────────────────────────────────────────
export const MYNTRA_SHIPPING_RULE = 'Myntra: Return Shipping Cost is the shipping charge on the Payment file’s line of a returned order — “Shipping_Fee” in files up to October 2026, “delivery_charges” in later ones — with its GST (from Logistics_Commission / total_convenience_commission), as a minus amount. If an order has a Return Shipping Cost, its Forward Shipping Cost is not counted. Myntra’s files have no forward shipping charge, so Shipping Cost = Return Shipping Cost.';
export const MYNTRA_SHIPPING_PL_RULE = 'Myntra takes the shipping charge off before it pays, so it is already inside Order Wise Settlement. It is shown in Shipping Cost and no longer in Total MP Fees; P&L does not change.';

const amountIn = (row, ...columns) => {
  for (const c of columns) {
    const n = Number(String(row?.meta?.[c] ?? '').replace(/,/g, '').trim() || NaN);
    if (Number.isFinite(n)) return n;
  }
  return 0;
};

// A Payment file line's shipping charge with GST, as a plus number (0 = none).
// The fee total holds every fee with GST; when the line has other fees too,
// shipping's share of it. A copy of the line on another item of the order has
// no Settled_Amount (mergeRows.js spreads no amount) — its charge is counted
// on the line itself.
export function myntraReturnShipping(row) {
  if (String(row?.meta?.Settled_Amount ?? '').trim() === '') return 0;
  const ship = amountIn(row, 'Shipping_Fee', 'delivery_charges');
  if (!ship) return 0;
  const withGst = amountIn(row, 'Logistics_Commission', 'total_convenience_commission');
  const others = ['fixed_fee', 'Payment_Gateway_Fee', 'pick_and_pack_fee', 'convenience_fee'].reduce((a, c) => a + amountIn(row, c), 0);
  const share = withGst * (ship / (ship + others));
  return Math.round((share > ship ? share : ship) * 1000) / 1000;
}

// The two Myntra shipping headers this rule fills: not one Template Settings
// maps to a column or gives a formula — that one is read as it is set.
export function myntraShippingSetup(headers = []) {
  const named = (name) => headers.find((h) => letters(h?.name) === name && h.type !== 'formula') || null;
  const back = named('myntrareturnshippingcost');
  if (!back || back.marketplaceReading || back.mappedFrom?.sheetHeaders?.length || back.fromHeaders?.length) return null;
  return { returnId: back.id, forwardId: named('myntraforwardshippingcost')?.id || null };
}

export function withMyntraShipping(rows, setup, { orderIdOf } = {}) {
  if (!setup || !Array.isArray(rows) || typeof orderIdOf !== 'function') return rows;
  const keyOf = (r) => `${String(r.company ?? '').trim().toLowerCase()}\u0000${String(orderIdOf(r) ?? '').trim()}`;
  const charges = new Map(); // row → its charge
  const returned = new Set(); // orders with one
  for (const r of rows) {
    const charge = isMyntraRow(r) ? myntraReturnShipping(r) : 0;
    if (!charge) continue;
    charges.set(r, charge);
    returned.add(keyOf(r));
  }
  if (!charges.size) return rows;
  return rows.map((r) => {
    if (!isMyntraRow(r) || !returned.has(keyOf(r))) return r;
    const values = {};
    if (charges.has(r)) values[setup.returnId] = -charges.get(r);
    if (setup.forwardId) values[setup.forwardId] = ''; // not counted next to a return charge
    return { ...r, fixedValues: { ...(r.fixedValues || {}), ...values } };
  });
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
  const headers = config.headers.map((h) => {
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
  const out = changed || marked ? { ...config, headers } : config;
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
