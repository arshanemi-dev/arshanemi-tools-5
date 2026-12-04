import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { readCell } from '../data/platforms/canonical.js';
import { rowIdentity } from '../lib/profitLoss/rowIdentity.js';
import { readHeaderFromRow, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { buildExtractedRowsPayload, rowSaveKey, sharedTransactionIds } from '../lib/profitLoss/rowsPayload.js';
import { mergeUploadsAcrossSlots, RESTORED_SLOT_ID } from '../lib/profitLoss/mergeRows.js';
import { autoSize } from '../lib/profitLoss/rowIdentity.js';

// Flipkart's Transaction-Id is its NEFT ID — a bank payout of hundreds of
// orders, not one transaction. Read clean, it must never put two orders in
// one row, on screen or in the account, nor show an order twice on refresh.

const ORDER = 'Order item ID';
const NEFT = 'NEFT ID';
const orderIdH = { ...makeHeader({ name: 'Order-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.orderId, mappedFrom: { sheetHeaders: [ORDER, 'order_item_id'] } };
const txnH = { ...makeHeader({ name: 'Transaction-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.transactionId, mappedFrom: { sheetHeaders: [NEFT] } };
const saleH = { ...makeHeader({ name: 'Sale', type: 'number', source: 'manual' }), format: 'money', mappedFrom: { sheetHeaders: ['Sale Amount'] } };
const config = { headers: [orderIdH, txnH, saleH] };
let n = 0;
const row = (meta, extra = {}) => ({ rowId: `r${++n}`, orderId: meta[ORDER] ?? meta.order_item_id ?? null, sku: 'S1', company: 'Flipkart_B', status: 'delivered', qty: 1, meta, ...extra });

test('a value is read without its quote marks and the spaces around it', () => {
  assert.equal(readCell('NFT-/XUTR/DEUTH026210A0E5IX '), 'NFT-/XUTR/DEUTH026210A0E5IX');
  assert.equal(readCell(' """Blouse""" '), 'Blouse');
  assert.equal(readCell(499), 499);
});

test('an order item id is no Transaction Id — an unpaid Flipkart order has none', () => {
  const unpaid = row({ order_item_id: '438210059170444400', sku: 'S1' });
  assert.equal(readHeaderFromRow(txnH, unpaid), undefined);
  // A sheet's own "Transaction ID" column is still read (Meesho's).
  assert.equal(readHeaderFromRow(txnH, row({ 'Transaction ID': 'T-1' })), 'T-1');
});

test('both ids, when asked, tell a row apart', () => {
  const r = row({});
  const one = rowIdentity(r, { orderId: 'O1', transactionId: 'N1' });
  const both = rowIdentity(r, { orderId: 'O1', transactionId: 'N1', both: true });
  assert.equal(one.ref, 't:N1'); // as it always was
  assert.notEqual(both.key, rowIdentity(r, { orderId: 'O2', transactionId: 'N1', both: true }).key);
  assert.equal(both.refText, 'N1 · O1');
  assert.equal(rowIdentity(r, { orderId: 'O1', both: true }).ref, 'o:O1'); // one id → that one
});

test('two orders of one SKU in one NEFT are two rows; an order\'s sale and offer rows add up', () => {
  const rows = [
    row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 300 }),
    row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 0 }), // its offer, paid on a row of its own
    row({ [ORDER]: 'O2', [NEFT]: 'N1', 'Sale Amount': 250 }),
  ];
  const out = resolveTransactionRows(config, { canonicalRows: rows, everyRow: true, rowKeyIds: null });
  assert.equal(out.rows.length, 2);
  assert.deepEqual(out.rows.map((r) => r.cells[saleH.id].raw).sort(), [250, 300]);
});

test('a NEFT ID shared by orders saves each order under its own key — in any order the rows come', () => {
  const rows = [
    row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 300 }),
    row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 0, 'Total Offer Amount': 8 }),
    row({ [ORDER]: 'O2', [NEFT]: 'N1', 'Sale Amount': 250 }),
    row({ [ORDER]: 'O3' }), // not paid yet
  ];
  const keys = (list) => new Map(buildExtractedRowsPayload(list, orderIdH, txnH).map((e) => [e.data, e.rowKey]));
  const a = keys(rows);
  assert.equal(new Set(a.values()).size, 4);
  for (const shuffled of [[...rows].reverse(), [rows[2], rows[0], rows[3], rows[1]]]) {
    const b = keys(shuffled);
    for (const r of rows) assert.equal(b.get(r), a.get(r));
  }
  assert.ok([...a.values()].filter((k) => k.includes('O1')).length === 2); // O1's two rows: one key + its "#2"
  assert.deepEqual([...sharedTransactionIds(rows, orderIdH, txnH)], ['flipkart_b\u0000N1']);
});

test('a Transaction Id of one order (Meesho\'s) keeps the key it always had', () => {
  const mH = { ...txnH, mappedFrom: { sheetHeaders: ['Transaction ID'] } };
  const rows = [row({ [ORDER]: 'M1', 'Transaction ID': 'T1' }), row({ [ORDER]: 'M2', 'Transaction ID': 'T2' })];
  const payload = buildExtractedRowsPayload(rows, orderIdH, mH);
  for (const e of payload) assert.equal(e.rowKey, rowIdentity(e.data, { orderId: e.orderId, transactionId: e.transactionId, size: '' }).key);
  assert.equal(rowSaveKey(rows[0], orderIdH, mH, autoSize), payload[0].rowKey);
});

const SRC_ORDER = 'slot_order::Orders';
const SRC_PAID = 'slot_paid::Orders';

test('an order saved before it was paid doesn\'t show next to its paid copy after a refresh', () => {
  const unpaid = row({ order_item_id: 'O1', order_item_status: 'DELIVERED' }, { src: SRC_ORDER, savedId: 'h1' });
  const paid = row({ order_item_id: 'O1', order_item_status: 'DELIVERED', [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 300 }, { srcs: [SRC_ORDER, SRC_PAID], savedId: 'h2' });
  const other = row({ order_item_id: 'O2', order_item_status: 'DELIVERED' }, { src: SRC_ORDER, savedId: 'h3' }); // not paid — stays
  const out = mergeUploadsAcrossSlots([{ id: 'restored', slotId: RESTORED_SLOT_ID, rows: [unpaid, paid, other] }], orderIdH, txnH, config.headers);
  assert.deepEqual(out.map((r) => r.savedId).sort(), ['h2', 'h3']);
  // A different value (another line of the order) is no copy — it stays.
  const otherLine = row({ order_item_id: 'O1', order_item_status: 'RETURNED' }, { src: SRC_ORDER, savedId: 'h4' });
  assert.equal(mergeUploadsAcrossSlots([{ id: 'restored', slotId: RESTORED_SLOT_ID, rows: [otherLine, paid] }], orderIdH, txnH, config.headers).length, 2);
});

test('uploading the Order Report again keeps both paid rows of an order (its sale and its offer)', () => {
  const sale = row({ order_item_id: 'O1', order_item_status: 'DELIVERED', [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 300 }, { srcs: [SRC_ORDER, SRC_PAID], savedId: 'h1' });
  const offer = row({ order_item_status: 'DELIVERED', [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 0, 'Total Offer Amount': 8 }, { src: SRC_PAID, savedId: 'h2' });
  const another = row({ [ORDER]: 'O2', [NEFT]: 'N1', 'Sale Amount': 250 }, { src: SRC_PAID, savedId: 'h3' }); // the same payout paid more orders
  const again = row({ order_item_id: 'O1', order_item_status: 'DELIVERED' }, { src: SRC_ORDER });
  const out = mergeUploadsAcrossSlots([
    { id: 'restored', slotId: RESTORED_SLOT_ID, rows: [sale, offer, another] },
    { id: 'u1', slotId: 'slot_order', mergeKey: SRC_ORDER, rows: [again] },
  ], orderIdH, txnH, config.headers);
  assert.equal(out.length, 3);
  assert.deepEqual(out.map((r) => r.meta['Sale Amount']).sort(), [0, 250, 300]);
});

test('a sale and its offer paid in the same NEFT are two rows, not a duplicate; a true duplicate still goes', () => {
  const sale = row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 300 }, { src: SRC_PAID });
  const offer = row({ [ORDER]: 'O1', [NEFT]: 'N1', 'Sale Amount': 0, 'Total Offer Amount': 8 }, { src: SRC_PAID });
  const other = row({ [ORDER]: 'O2', [NEFT]: 'N1', 'Sale Amount': 250 }, { src: SRC_PAID });
  const twice = row({ [ORDER]: 'O2', [NEFT]: 'N1', 'Sale Amount': 250 }, { src: SRC_PAID }); // the very same row again
  const out = mergeUploadsAcrossSlots([{ id: 'u1', slotId: 'slot_paid', mergeKey: SRC_PAID, rows: [sale, offer, other, twice] }], orderIdH, txnH, config.headers);
  assert.equal(out.length, 3);
  // Uploading that payout again: each row takes over its own saved copy.
  const saved = out.map((r, i) => ({ ...r, savedId: `h${i}` }));
  const fresh = [sale, offer, other].map((r) => ({ ...r, rowId: `${r.rowId}-again` }));
  const again = mergeUploadsAcrossSlots([
    { id: 'restored', slotId: RESTORED_SLOT_ID, rows: saved },
    { id: 'u2', slotId: 'slot_paid', mergeKey: SRC_PAID, rows: fresh },
  ], orderIdH, txnH, config.headers);
  assert.equal(again.length, 3);
  assert.deepEqual(again.map((r) => r.meta['Sale Amount']).sort(), [0, 250, 300]);
});
