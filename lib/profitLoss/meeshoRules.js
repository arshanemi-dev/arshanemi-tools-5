import { accountInMarketplace } from './brands';
import { sourceValue, sourcesOf } from './rowSources';

// ── Meesho rules ──────────────────────────────────────────────────────────
// Rules that apply to Meesho only. Every other marketplace is left as it is.
// Each rule here is also shown on the dashboard's Rules page (rulesInfo.js
// tabRules), so nothing is hidden. Pure.
//
// Rule 1 — Upload File & Cost Sheet tab (asked on 2026-12-22):
//   Meesho's SKU list (Account Name → SKU → Size) is built ONLY from the
//   Order File's rows, never from the Payment File's. A payment that joined
//   its order row is part of that order line, so it stays; a payment row
//   with no order row of its own makes no line.
//   And a row with no Size never makes a line of its own ("SKU, no size").
//   The same rows make the SKU Cost sheet download (skuCosts.js
//   marketplaceCostSheet). Only that tab's table and that sheet — Title
//   Cards and every other tab still count every row.
//
// Rule 2 — Lost in the Order File (asked on 2026-12-23):
//   An order whose Order File line says LOST is a Lost order. Every row of
//   it reads Meesho_Status = Lost — its Payment File's RTO / Cancelled is
//   not used. (Order 337001592883442688_1: Order File LOST; Payment File RTO
//   in October, Cancelled in November — it was counted as RTO and Cancelled.)
//
// Rule 3 — RTO / Cancelled but paid (asked on 2026-12-23):
//   An order whose Order File line says RTO (RTO_COMPLETE…) or CANCELLED,
//   and whose Payment File rows with status RTO or Cancelled add up to more
//   than 0 (Meesho paid for it — it was lost on the way back), is a Lost
//   order too: every row of it reads Lost.
//
// Rule 4 — Exchange (asked on 2026-12-23), the Meesho Exchange header only:
//   An order is an Exchange when its Payment File status is Exchange OR its
//   Order File status is DOOR_STEP_EXCHANGED (any of its rows). Meesho_Status
//   is not changed — Customer Return and every other count stay as they are.
//   Done with a hidden value, "Meesho Exchange Order" (Yes on every row of
//   such an order), which Meesho's Exchange header counts:
//   COUNTUNIQUE([Order-Id], [Meesho Exchange Order], "Yes") — in place of the
//   template's formula for it, while the numbers are worked out
//   (withMeeshoHeaders).
//
// Rule 5 — Customer Return (asked on 2026-12-23), the Meesho Customer
//   Return header only: a row's status for it is its Payment File status
//   FIRST; only a row with no Payment File status uses its Order File
//   status. An order is a Customer Return when one of its rows says Return.
//   No other rule changes it — a Lost order (Rules 2, 3) whose payment says
//   Return is still a Customer Return. Done with a hidden value, "Meesho
//   Return Order" (Yes on such a row), which Meesho's Customer Return header
//   counts: COUNTUNIQUE([Order-Id], [Meesho Return Order], "Yes").
//
// Rule 6 — Unsettled (asked on 2026-12-23), the Meesho Unsettled Amount and
//   Unsettled Order headers only: a line not paid yet (no Transaction-Id)
//   counts only when its Meesho_Status is not Cancelled, RTO (RTO,
//   RTO_COMPLETE…) or Return — those are settled. Before, only Cancelled
//   was left out:
//   And by the WHOLE order (asked on 2026-12-23): when any row of the order
//   (same account + Order-Id) has a Transaction-Id, Meesho paid it, so none
//   of its rows is unsettled — an Order File line saved apart from its
//   payment (no Transaction-Id of its own) was counted as unpaid. Done with
//   a hidden value, "Meesho Paid Order" (Yes on every row of such an order):
//     SUM([Meesho_Listing Price], [Transaction-Id], "=", [Meesho Paid Order], "=", [Meesho_Status], "<>Cancelled", "<>rto*", "<>Return")
//     COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Meesho Paid Order], "=", [Meesho_Status], "<>Cancelled", "<>rto*", "<>Return")
//
// Rules 2 and 3 change only what Meesho_Status reads (and so "Status" and
// every count by it): `row.fixedValues` (resolveTemplate.js readHeaderValue),
// put on the rows when the numbers are worked out (calculationTasks.js
// pricedOptions). The rows saved in the account stay as uploaded.

export const MEESHO = 'Meesho';

export const MEESHO_UPLOAD_RULE = 'Meesho: the SKU lines come only from Order File rows that have a Size. Payment File rows with no order row, and rows with no Size, make no line. Other marketplaces: every row.';

// Is this a Meesho row? By its Account Name ("Meesho_<Brand>"), else — a row
// saved before rows had one — by its platform.
export function isMeeshoRow(row) {
  const company = String(row?.company ?? '').trim();
  if (company) return accountInMarketplace(company, MEESHO);
  return String(row?.platform ?? '').trim().toLowerCase() === MEESHO.toLowerCase();
}

// Is a file button an orders file? Its name says "Order" (Meesho's
// "Order File"; its "Payment File" doesn't).
export const isOrderSlotLabel = (label) => /order/i.test(String(label ?? ''));

// Meesho's Order File button ids, from the dashboard's marketplaces
// (`templates` — [{ name | marketplaceName, fileSlots | config.fileSlots }]).
export function meeshoOrderSlots(templates) {
  const ids = [];
  for (const t of templates || []) {
    const name = String(t?.marketplaceName ?? t?.name ?? t?.config?.marketplace?.name ?? '').trim().toLowerCase();
    if (name !== MEESHO.toLowerCase()) continue;
    for (const slot of t.fileSlots || t.config?.fileSlots || []) {
      if (slot?.id && isOrderSlotLabel(slot.label)) ids.push(slot.id);
    }
  }
  return ids;
}

// Did the row come from (or take in) an Order File sheet? true / false; null
// when the row can't say — saved before rows kept their file (rowSources.js).
export function fromOrderSheet(row, orderSlots) {
  const srcs = [...sourcesOf(row), ...Object.keys(row?.bySource || {})];
  if (!srcs.length) return null;
  return srcs.some((src) => orderSlots.has(String(src).split('::')[0]));
}

// Rule 1: the rows the Upload tab's table (and the SKU Cost sheet) is built
// from. `orderSlots` = meeshoOrderSlots (none set up → only the Size check),
// `sizeOf(row)` = the row's Size ('' when none). Same array back when no row
// is left out.
export function meeshoUploadRows(rows, { orderSlots = [], sizeOf } = {}) {
  if (!Array.isArray(rows) || typeof sizeOf !== 'function') return rows;
  const slots = new Set(orderSlots || []);
  const kept = rows.filter((r) => {
    if (!isMeeshoRow(r)) return true;
    if (!String(sizeOf(r) ?? '').trim()) return false;
    return !slots.size || fromOrderSheet(r, slots) !== false;
  });
  return kept.length === rows.length ? rows : kept;
}

// ── Rules 2 and 3: Lost orders ────────────────────────────────────────────
export const MEESHO_LOST = 'Lost';
export const MEESHO_LOST_RULE = 'Meesho: an order the Order File says is LOST is Lost — its Payment File RTO / Cancelled is not used. An order the Order File says is RTO or Cancelled, whose RTO / Cancelled payments add up to more than 0, is Lost too.';

const letters = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const isLost = (s) => letters(s) === 'lost';
const isRto = (s) => letters(s).startsWith('rto');
const isCancelled = (s) => letters(s).includes('cancel');
const amount = (v) => {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

// Meesho's own status header (Meesho_Status) in the reading config
// (effectiveConfig.js readingConfig) and its sources, split into the Order
// File's and the Payment File's. null when Meesho, its status header or its
// Order File isn't set up.
export function meeshoStatusSetup(config, orderSlots = []) {
  const headers = config?.headers || [];
  const mpId = Object.entries(config?.marketplaceNames || {}).find(([, n]) => String(n).trim().toLowerCase() === MEESHO.toLowerCase())?.[0];
  if (!mpId) return null;
  const byId = new Map(headers.map((h) => [h.id, h]));
  const header = headers.find((h) => h?.marketplaceLink?.marketplaceId === mpId && letters(byId.get(h.marketplaceLink.headerId)?.name) === 'status')
    || headers.find((h) => letters(h?.name) === 'meeshostatus');
  const sources = header?.marketplaceReading?.byMarketplace?.[mpId]?.sources || [];
  const slots = new Set(orderSlots || []);
  const order = sources.filter((s) => slots.has(s.slot));
  const payment = sources.filter((s) => !slots.has(s.slot));
  if (!header || !order.length) return null;
  return { header, order, payment };
}

const valueIn = (row, s) => (s.src ? sourceValue(row, s.src, s.column) : row?.meta?.[s.column]);
const firstIn = (row, list) => {
  for (const s of list) {
    const v = valueIn(row, s);
    if (v != null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
};

// The Meesho orders that are Lost by Rule 2 or 3 → Set of their keys.
// `orderIdOf(row)` = its Order Id; `settlementOf(row)` = its Final
// Settlement Amount (the money of the payment on that row).
export function meeshoLostOrders(rows, setup, { orderIdOf, settlementOf }) {
  if (!setup || typeof orderIdOf !== 'function') return new Set();
  const orders = new Map(); // key → { lost, rtoOrCancelled, paid, paidSum }
  for (const r of rows || []) {
    if (!isMeeshoRow(r)) continue;
    const id = String(orderIdOf(r) ?? '').trim();
    if (!id) continue;
    const key = `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}`;
    const o = orders.get(key) || { lost: false, rtoOrCancelled: false, paid: false, paidSum: 0 };
    const own = firstIn(r, setup.order);
    if (isLost(own)) o.lost = true;
    if (isRto(own) || isCancelled(own)) o.rtoOrCancelled = true;
    const pay = firstIn(r, setup.payment);
    if (isRto(pay) || isCancelled(pay)) {
      o.paid = true;
      o.paidSum += amount(settlementOf?.(r));
    }
    orders.set(key, o);
  }
  const lost = new Set();
  for (const [key, o] of orders) {
    if (o.lost || (o.rtoOrCancelled && o.paid && o.paidSum > 0.005)) lost.add(key);
  }
  return lost;
}

// Rules 2 and 3 on the rows: every row of a Lost order reads Meesho_Status =
// Lost (`fixedValues`). New row objects for those only; the same array back
// when no order is Lost.
export function withMeeshoLost(rows, setup, readers) {
  if (!Array.isArray(rows) || !setup) return rows;
  const lost = meeshoLostOrders(rows, setup, readers);
  if (!lost.size) return rows;
  return rows.map((r) => {
    if (!isMeeshoRow(r)) return r;
    const id = String(readers.orderIdOf(r) ?? '').trim();
    if (!id || !lost.has(`${String(r.company ?? '').trim().toLowerCase()}\u0000${id}`)) return r;
    return { ...r, fixedValues: { ...(r.fixedValues || {}), [setup.header.id]: MEESHO_LOST } };
  });
}

// ── Rule 4: Exchange ──────────────────────────────────────────────────────
export const MEESHO_EXCHANGE_FLAG = { id: 'hdr_meesho_exchange_order', name: 'Meesho Exchange Order' };
export const MEESHO_EXCHANGE_FORMULA = `IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id], [${MEESHO_EXCHANGE_FLAG.name}], "Yes"), 1/0)`;
export const MEESHO_EXCHANGE_RULE = 'Meesho: an order is an Exchange when its Payment File status is Exchange or its Order File status is DOOR_STEP_EXCHANGED. Only the Exchange header counts it this way; Status, Customer Return and every other header stay as they are.';

const isExchange = (s) => letters(s).includes('exchange');
const orderKeyOf = (r, id) => `${String(r.company ?? '').trim().toLowerCase()}\u0000${id}`;

// ── Rule 5: Customer Return ───────────────────────────────────────────────
export const MEESHO_RETURN_FLAG = { id: 'hdr_meesho_return_order', name: 'Meesho Return Order' };
export const MEESHO_RETURN_FORMULA = `IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id], [${MEESHO_RETURN_FLAG.name}], "Yes"), 1/0)`;
export const MEESHO_RETURN_RULE = 'Meesho: Customer Return reads the Payment File status first; only when a row has no Payment File status is the Order File status used. An order is a Customer Return when one of its rows says Return. Only the Customer Return header works this way.';

const isReturn = (s) => letters(s) === 'return';
// Rule 5: does this row say Return — its Payment File status, else its
// Order File status?
export const meeshoReturnRow = (row, setup) => isReturn(firstIn(row, setup.payment) || firstIn(row, setup.order));

// Meesho's own header linked to the common header named `common`
// (letters only: "exchange", "customerreturn"), else the one named
// "Meesho_<common>"; or null.
function meeshoHeaderFor(config, common) {
  const headers = config?.headers || [];
  const mpId = Object.entries(config?.marketplaceNames || {}).find(([, n]) => String(n).trim().toLowerCase() === MEESHO.toLowerCase())?.[0];
  if (!mpId) return null;
  const byId = new Map(headers.map((h) => [h.id, h]));
  return headers.find((h) => h?.marketplaceLink?.marketplaceId === mpId && letters(byId.get(h.marketplaceLink.headerId)?.name) === common)
    || headers.find((h) => letters(h?.name) === `meesho${common}`) || null;
}

// ── Rule 6: Unsettled ─────────────────────────────────────────────────────
export const MEESHO_PAID_FLAG = { id: 'hdr_meesho_paid_order', name: 'Meesho Paid Order' };
const NOT_PAID_OPEN = `[Transaction-Id], "=", [${MEESHO_PAID_FLAG.name}], "=", [Meesho_Status], "<>Cancelled", "<>rto*", "<>Return"`;
const PAID_ABOUT = 'Yes on every row of an order that has a Transaction-Id on any of its rows (Meesho paid it).';
export const MEESHO_UNSETTLED_AMOUNT_FORMULA = `IF(COUNT([Account Name], "Meesho*") > 0, SUM([Meesho_Listing Price], ${NOT_PAID_OPEN}), 1/0)`;
export const MEESHO_UNSETTLED_ORDER_FORMULA = `IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id], ${NOT_PAID_OPEN}), 1/0)`;

// What each Meesho header is worked out with (Rules 4–6): the header it
// replaces → its formula, and the hidden value it counts (when it has one).
const HEADER_RULES = [
  { common: 'exchange', flag: MEESHO_EXCHANGE_FLAG, formula: MEESHO_EXCHANGE_FORMULA, about: 'Yes on every row of an Exchange order.' },
  { common: 'customerreturn', flag: MEESHO_RETURN_FLAG, formula: MEESHO_RETURN_FORMULA, about: 'Yes on a row whose Payment File status (else Order File status) is Return.' },
  { common: 'unsettledamount', flag: MEESHO_PAID_FLAG, formula: MEESHO_UNSETTLED_AMOUNT_FORMULA, about: PAID_ABOUT },
  { common: 'unsettledorder', flag: MEESHO_PAID_FLAG, formula: MEESHO_UNSETTLED_ORDER_FORMULA, about: PAID_ABOUT },
];

// The config the numbers are worked out with: Meesho's Exchange and
// Customer Return headers count their hidden values (Rules 4 and 5), each
// added as a hidden header; its Unsettled Amount / Order headers leave out
// Cancelled, RTO and Return lines (Rule 6). The same config back when it has none
// of these headers. Kept per config, so its caches still hit.
const MEESHO_CONFIGS = new WeakMap();
export function withMeeshoHeaders(config) {
  if (!config || typeof config !== 'object') return config;
  if (MEESHO_CONFIGS.has(config)) return MEESHO_CONFIGS.get(config);
  let out = config;
  for (const rule of HEADER_RULES) {
    const target = meeshoHeaderFor(out, rule.common);
    if (!target || target.formula === rule.formula) continue;
    // Two headers can count one hidden value (Unsettled Amount and Order) —
    // it is added once.
    const addFlag = rule.flag && !out.headers.some((h) => h.id === rule.flag.id);
    out = {
      ...out,
      headers: [
        ...out.headers.map((h) => (h.id === target.id ? { ...h, type: 'formula', formula: rule.formula } : h)),
        ...(addFlag ? [{ id: rule.flag.id, name: rule.flag.name, type: 'text', format: 'text', isHidden: true, showInTable: false, description: `Worked out by the dashboard (Meesho rules): ${rule.about}` }] : []),
      ],
    };
  }
  MEESHO_CONFIGS.set(config, out);
  return out;
}

// The Meesho orders that are an Exchange by Rule 4 → Set of their keys.
export function meeshoExchangeOrders(rows, setup, { orderIdOf }) {
  if (!setup || typeof orderIdOf !== 'function') return new Set();
  const out = new Set();
  for (const r of rows || []) {
    if (!isMeeshoRow(r)) continue;
    const id = String(orderIdOf(r) ?? '').trim();
    if (!id) continue;
    if (isExchange(firstIn(r, setup.payment)) || isExchange(firstIn(r, setup.order))) out.add(orderKeyOf(r, id));
  }
  return out;
}

// The Meesho orders with a Transaction-Id on any of their rows (Rule 6) →
// Set of their keys. `txnOf(row)` = its Transaction-Id.
export function meeshoPaidOrders(rows, { orderIdOf, txnOf } = {}) {
  const out = new Set();
  if (typeof orderIdOf !== 'function' || typeof txnOf !== 'function') return out;
  for (const r of rows || []) {
    if (!isMeeshoRow(r)) continue;
    const id = String(orderIdOf(r) ?? '').trim();
    if (id && String(txnOf(r) ?? '').trim()) out.add(orderKeyOf(r, id));
  }
  return out;
}

// Rules 2–6 on the rows: a Lost order's rows read Meesho_Status = Lost, an
// Exchange order's rows read Meesho Exchange Order = Yes, a Return row reads
// Meesho Return Order = Yes, every row of a paid order reads Meesho Paid
// Order = Yes. New row objects for those only; the same array
// back when nothing changes.
export function withMeeshoRules(rows, setup, readers) {
  if (!Array.isArray(rows) || !setup) return rows;
  const lost = meeshoLostOrders(rows, setup, readers);
  const exchange = meeshoExchangeOrders(rows, setup, readers);
  const paid = meeshoPaidOrders(rows, readers);
  let changed = false;
  const out = rows.map((r) => {
    if (!isMeeshoRow(r)) return r;
    const id = String(readers.orderIdOf(r) ?? '').trim();
    if (!id) return r;
    const key = orderKeyOf(r, id);
    const isLostOrder = lost.has(key);
    const isExchangeOrder = exchange.has(key);
    const isReturnRow = meeshoReturnRow(r, setup);
    const isPaidOrder = paid.has(key);
    if (!isLostOrder && !isExchangeOrder && !isReturnRow && !isPaidOrder) return r;
    changed = true;
    return {
      ...r,
      fixedValues: {
        ...(r.fixedValues || {}),
        ...(isLostOrder ? { [setup.header.id]: MEESHO_LOST } : {}),
        ...(isExchangeOrder ? { [MEESHO_EXCHANGE_FLAG.id]: 'Yes' } : {}),
        ...(isReturnRow ? { [MEESHO_RETURN_FLAG.id]: 'Yes' } : {}),
        ...(isPaidOrder ? { [MEESHO_PAID_FLAG.id]: 'Yes' } : {}),
      },
    };
  });
  return changed ? out : rows;
}
