import { makeHeader } from '@/data/templateSchema';
import { linkOf, linkedHeadersOf, withMarketplaceHeaderAdded } from './marketplaceHeaderLinks';
import { withMarketplaceConfig } from './versionMarketplaces';
import { withHeaderUpdate } from './headerUsage';

// A template update asked for on 2026-12-28 — Template Settings › Header
// shows it (FlipkartLostExchangeFixBanner.jsx) while there is something left
// to do, and "Apply" puts it in the editor. Flipkart only:
//
//  - Flipkart_Exchange counted Return Type "*replace*" / "*exchange*", but
//    Flipkart writes only NA, Customer Return and Logistics Return there —
//    always 0. A replacement is "REPLACEMENT_ITEM" in the Settled Transaction
//    Report's Additional Information.
//  - Flipkart_Lost counted Status "Lost", a status the Order Report does not
//    have — always 0. Now: a claim was paid (Protection Fund) and the product
//    is not back (Item Return Status "Expect Product"). It counts orders, so
//    its format is Count, not money.
//  - Flipkart_Net Order no longer takes Exchange off: the replacement is an
//    item of its own, and the first item is already a Customer Return.
//
// The two columns get a text header each when no Flipkart header reads them:
// an Our Header (hidden) with a Flipkart one under it, mapped to the column.
// The rows keep every column of their sheet, so saved rows are read too.
// Found by name and mapping, so it works on any version. Pure.

const MARKETPLACE = 'Flipkart';
const RETURN_TYPE = 'Return Type';
const INFO = 'Additional Information';
const RETURN_STATUS = 'Item Return Status';
const CLAIM = 'Protection Fund (Rs.)';
const COLUMN_NOTES = {
  [INFO]: 'Flipkart’s note on the order item — REPLACEMENT_ITEM is a replacement. Flipkart_Exchange counts it.',
  [RETURN_STATUS]: 'Where the returned product is — Expect Product means not back yet. Flipkart_Lost reads it.',
};

export const flipkartExchangeFormula = (info = `${MARKETPLACE}_${INFO}`) =>
  `IF(COUNT([Account Name], "Flipkart*") > 0, COUNTUNIQUE([Order-Id], [${info}], "REPLACEMENT_ITEM"), 1/0)`;
export const flipkartLostFormula = (claim = `${MARKETPLACE}_Claim Amount`, status = `${MARKETPLACE}_${RETURN_STATUS}`) =>
  `IF(COUNT([Account Name], "Flipkart*") > 0, COUNTUNIQUE([Order-Id], [${claim}], "<>0", [${status}], "Expect Product"), 1/0)`;

const APPLY_NOTE = 'Set in Template Settings › Header with the Apply button.';
export const FLIPKART_EXCHANGE_RULE = `An order item is an Exchange when the Settled Transaction Report’s Additional Information says REPLACEMENT_ITEM: ${flipkartExchangeFormula()}. Return Type never says replace or exchange. An item shows only when its Settled Transaction Report is uploaded. ${APPLY_NOTE}`;
export const FLIPKART_LOST_RULE = `An order item is Lost when Flipkart paid a claim for it (Protection Fund not 0) and the product is not back (Item Return Status “Expect Product”): ${flipkartLostFormula()}. The Order Report has no Lost status. A claim for a product that did come back (damaged, wrong item) is not Lost. Claims are paid weeks after the order. ${APPLY_NOTE}`;
export const FLIPKART_NET_ORDER_RULE = `Flipkart_Net Order = Delivered − Customer Return − Lost. Exchange is not taken off: the replacement is an item of its own, and the first item is already counted in Customer Return when it came back. ${APPLY_NOTE}`;

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const isFormula = (h) => !!String(h?.formula ?? '').trim();
const own = (headers, mp, name) => headers.find((h) => linkOf(h)?.marketplaceId === mp.id && norm(h.name) === norm(`${mp.name}_${name}`)) || null;
const minusExchange = (name) => new RegExp(`\\s*[-−–]\\s*\\[\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\]`, 'gi');

// The Settled Transaction Report's Orders sheet: the one with all the columns.
function settledSheet(mp) {
  for (const slot of mp.fileSlots || []) {
    for (const sheet of slot.sheets || []) {
      if (sheet.include === false) continue;
      const has = (c) => (sheet.headers || []).some((x) => norm(x) === norm(c));
      if ([RETURN_TYPE, INFO, RETURN_STATUS, CLAIM].every(has)) return { slot, sheet };
    }
  }
  return null;
}

// The Flipkart header that reads `column` of that sheet, else null.
function readerOf(headers, mp, at, column) {
  for (const m of at.slot.mappings || []) {
    if (norm(m.sheetHeader) !== norm(column) || (m.sheet && m.sheet !== at.sheet.name)) continue;
    const h = headers.find((x) => x.id === m.headerId);
    if (h && linkOf(h)?.marketplaceId === mp.id && !isFormula(h)) return h;
  }
  return null;
}

// → null when there is nothing to do, else { fixes: [{ header, from, to,
// patch }], columns: [names still to be mapped], problem } ('' = can be done).
export function flipkartLostExchangePlan(config) {
  const headers = config?.headers || [];
  const mp = (config?.marketplaces || []).find((m) => norm(m.name) === norm(MARKETPLACE));
  if (!mp) return null;
  const exchange = own(headers, mp, 'Exchange');
  const lost = own(headers, mp, 'Lost');
  const net = own(headers, mp, 'Net Order');
  if (!exchange && !lost) return null;

  const at = settledSheet(mp);
  const info = at && readerOf(headers, mp, at, INFO);
  const status = at && readerOf(headers, mp, at, RETURN_STATUS);
  const claim = at && readerOf(headers, mp, at, CLAIM);

  const fixes = [];
  const add = (header, to, patch = {}) => {
    const from = String(header.formula ?? '');
    if (from.trim() === to && Object.entries(patch).every(([k, v]) => header[k] === v)) return;
    fixes.push({ header, from, to, patch: { type: 'formula', formula: to, ...patch } });
  };
  if (exchange) add(exchange, flipkartExchangeFormula(info?.name));
  if (lost) add(lost, flipkartLostFormula(claim?.name, status?.name), { format: 'int', description: 'Orders Flipkart paid a claim for and the product did not come back' });
  if (net && exchange && isFormula(net)) {
    const to = net.formula.replace(minusExchange(exchange.name), '');
    if (to !== net.formula) add(net, to, { description: String(net.description ?? '').replace(/\s*[-−–]\s*Exchange\b/i, '') });
  }
  if (!fixes.length) return null;

  const columns = [...(exchange && !info ? [INFO] : []), ...(lost && !status ? [RETURN_STATUS] : [])];
  let problem = '';
  if (!at) problem = `No Flipkart sheet has the columns ${RETURN_TYPE}, ${INFO}, ${RETURN_STATUS} and ${CLAIM}`;
  else if (lost && !claim) problem = `No Flipkart header reads the column ${CLAIM}`;
  return { fixes, columns, problem };
}

// The Flipkart header for one column — the one there, else made — mapped.
function withColumnHeader(config, column) {
  const mp = config.marketplaces.find((m) => norm(m.name) === norm(MARKETPLACE));
  const at = settledSheet(mp);
  let next = config;
  let our = next.headers.find((h) => !linkOf(h) && norm(h.name) === norm(column)) || null;
  if (!our) {
    our = { ...makeHeader({ name: column, type: 'text' }), isHidden: true, showInTable: false, description: COLUMN_NOTES[column] };
    next = { ...next, headers: [...next.headers, our] };
  }
  let header = linkedHeadersOf(next.headers, our.id).get(mp.id) || null;
  if (!header) {
    const made = withMarketplaceHeaderAdded(next, our.id, mp.id);
    if (!made.header) return null;
    next = made.config;
    header = made.header;
  }
  if (isFormula(header)) return null; // worked out by the user's own formula: left alone
  const sheetHeader = at.sheet.headers.find((c) => norm(c) === norm(column));
  return withMarketplaceConfig(next, mp.id, (mc) => ({
    ...mc,
    fileSlots: mc.fileSlots.map((slot) => (slot.id !== at.slot.id ? slot : {
      ...slot, mappings: [...(slot.mappings || []), { sheet: at.sheet.name, headerId: header.id, sheetHeader }],
    })),
  }));
}

// The update done — all of it or none: the config as it is when there is
// nothing to do, or a column's header can't be made.
export function withFlipkartLostExchangeFix(config) {
  const plan = flipkartLostExchangePlan(config);
  if (!plan || plan.problem) return config;
  let next = config;
  for (const column of plan.columns) {
    next = withColumnHeader(next, column);
    if (!next) return config;
  }
  // Planned again: the formulas now name the headers just made.
  const ready = flipkartLostExchangePlan(next);
  if (!ready || ready.problem || ready.columns.length) return config;
  return ready.fixes.reduce((c, x) => withHeaderUpdate(c, x.header.id, x.patch), next);
}
