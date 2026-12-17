import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { isNonOrderRow } from './nonOrderRows';
import { durationStartIso } from './resolveTemplate';

// A line with no Transaction-Id of its own takes the one paid on its date
// (asked for on 2026-12-17 — Meesho): the Payment file's Ads Cost tab has
// no Transaction ID, only its Deduction Date (mapped to Transaction Date);
// its Order Payments tab has both, Payment Date mapped to the same
// Transaction Date. So an Ads line gets the Transaction-Id of the payment
// made on its Deduction Date — the same account's — and then counts under
// that payment: in Banking, NEFT Wise Deductions, Bank/NEFT Settlement, P&L.
//
// Only a non-order line (nonOrderRows.js — blank Order-Id) with no
// Transaction-Id of its own and a Transaction Date is given one; it reads it
// as `row.settlementId` (resolveTemplate.js readHeaderValue step 6). More
// than one payment on that date → the one with the most lines. Worked out
// over every row, whatever the date filter shows. Pure: the rows that change
// are copies; the same array back when none does.

const TRANSACTION_DATE = /^transaction date$/i;
const text = (v) => (v == null ? '' : String(v).trim());

// The headers it reads — or null when the template has neither.
export function txnByDateHeaders(headers) {
  const list = Array.isArray(headers) ? headers : [];
  const txn = list.find((h) => h.id === RESERVED_HEADER_IDS.transactionId) || null;
  const date = list.find((h) => !h.marketplaceLink && TRANSACTION_DATE.test(text(h.name))) || null;
  return txn && date ? { txn, date } : null;
}

// `read(header, row)` — the template's row reader (resolveTemplate
// rowValueReader).
export function withTxnByPaymentDate(headers, rows, read) {
  const found = txnByDateHeaders(headers);
  if (!found || !Array.isArray(rows) || !rows.length) return rows;
  const account = (r) => text(r?.company).toLowerCase();
  const dayOf = (r) => durationStartIso(read(found.date, r));

  // account + day → Map(Transaction-Id → lines paid with it)
  const paid = new Map();
  const lacking = [];
  rows.forEach((r, i) => {
    const txn = text(read(found.txn, r));
    if (!txn) {
      if (isNonOrderRow(r)) lacking.push(i);
      return;
    }
    const day = dayOf(r);
    if (!day) return;
    const key = `${account(r)}\u0000${day}`;
    if (!paid.has(key)) paid.set(key, new Map());
    const per = paid.get(key);
    per.set(txn, (per.get(txn) || 0) + 1);
  });
  if (!lacking.length || !paid.size) return rows;

  let out = null;
  for (const i of lacking) {
    const r = rows[i];
    const day = dayOf(r);
    const per = day ? paid.get(`${account(r)}\u0000${day}`) : null;
    if (!per) continue;
    let best = '';
    let most = 0;
    for (const [txn, n] of per) if (n > most) { best = txn; most = n; }
    if (!out) out = rows.slice();
    out[i] = { ...r, settlementId: best };
  }
  return out || rows;
}
