// Non-order lines — money a marketplace pays or takes that belongs to no
// order: Flipkart's Settled Transactions Report has a sheet each for Ads
// (wallet top-ups), Storage & Recall fees, SPF claims for stock lost in its
// warehouse, Fines, Value Added Services… Each line carries the payout it
// was settled in (NEFT ID) and a "Settlement Value", but no Order Id — so
// they were dropped at upload, and the P&L and Bank Settlement never saw
// them (Flipkart's own Summary sheet: ₹71,318.69 paid, the dashboard
// ₹85,503.86).
//
// lib/profitLoss/ingest.js keeps such a line when the template reads money
// from its sheet (a Number header mapped to one of its columns) — under an
// Order Id of its own, made here, so it is merged, saved and de-duped like
// any row. The template's Order-Id reads blank on it (resolveTemplate.js):
// it is never counted as an order.

export const NON_ORDER_PREFIX = 'NONORDER:';

export const isNonOrderRow = (row) => typeof row?.orderId === 'string' && row.orderId.startsWith(NON_ORDER_PREFIX);

// A short stable hash (FNV-1a, two 32-bit halves) of a text.
function hashText(text) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

// What a line holds, as one text: its cells by column name, sorted — the
// same whatever order the columns come in.
function lineText(raw) {
  return JSON.stringify(Object.keys(raw || {}).sort().map((k) => [k, raw[k] == null ? '' : String(raw[k]).trim()]));
}

// The Order Ids for one sheet's lines (`rows` = its raw lines, in order):
// the sheet + what the line holds, so the same sheet uploaded again — or a
// longer report with the same lines — gives every line the same id; two
// identical lines are told apart by their count ("#2"). null for a line
// with nothing in it.
export function nonOrderIds(sheetName, rows) {
  const seen = new Map();
  return (rows || []).map((raw) => {
    const text = lineText(raw);
    if (!Object.values(raw || {}).some((v) => v != null && String(v).trim() !== '')) return null;
    const key = `${sheetName}\u0000${text}`;
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    return `${NON_ORDER_PREFIX}${hashText(key)}${n > 1 ? `#${n}` : ''}`;
  });
}
