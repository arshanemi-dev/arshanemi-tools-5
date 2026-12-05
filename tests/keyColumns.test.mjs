import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { ingestWorkbook } from '../lib/profitLoss/ingest.js';

// An upload keys its rows on the template's Order Id — mapped on "Order-Id"
// itself, or only on its marketplace header ("Myntra_Order-Id"). Before, a
// sheet mapped the second way lost every row: "File loaded but no rows
// matched" (Myntra's Settlement Report, seller_order_id).

const orderId = { ...makeHeader({ name: 'Order-Id', type: 'text', source: 'manual' }), id: RESERVED_HEADER_IDS.orderId };
const myOrderId = { ...makeHeader({ name: 'Myntra_Order-Id', type: 'text', source: 'manual' }), marketplaceLink: { headerId: orderId.id, marketplaceId: 'mp_my' } };
const SRC = 'slot_settle::Sheet1';
const source = (column) => ({ sources: [{ src: SRC, column, slot: 'slot_settle', sheet: 'Sheet1' }], exact: true, sheetHeaders: [column] });
const wb = {
  fileName: 'part-00106.csv',
  sheetNames: ['Sheet1'],
  byTab: { Sheet1: { headerRow: ['NEFT_Ref', 'seller_order_id', 'Settled_Amount'], rows: [{ NEFT_Ref: 'N1', seller_order_id: 'abc-1', Settled_Amount: '416.392' }, { NEFT_Ref: 'N1', seller_order_id: 'abc-2', Settled_Amount: '99' }] } },
};
const slotDef = { id: 'slot_settle', sheets: [{ name: 'Sheet1', include: true }] };
const ingest = (headers) => ingestWorkbook(wb, { slotDef, config: { headers }, tag: { brand: 'AN', company: 'Myntra_AN' }, fileName: wb.fileName });

test('the Order Id mapped only on the marketplace header still keys the rows', () => {
  const res = ingest([{ ...orderId, fromHeaders: [myOrderId.id] }, { ...myOrderId, mappedFrom: source('seller_order_id') }]);
  assert.equal(res.ok, true);
  assert.deepEqual(res.parts[0].rows.map((r) => r.orderId), ['abc-1', 'abc-2']);
});

test('the Order Id\'s own mapping comes first', () => {
  const res = ingest([{ ...orderId, fromHeaders: [myOrderId.id], mappedFrom: source('NEFT_Ref') }, { ...myOrderId, mappedFrom: source('seller_order_id') }]);
  assert.deepEqual(res.parts[0].rows.map((r) => r.orderId), ['N1', 'N1']);
});

test('no mapping anywhere and no column the platform knows → no rows, as before', () => {
  const res = ingest([{ ...orderId, fromHeaders: [myOrderId.id] }, myOrderId]);
  assert.equal(res.parts[0].rows.length, 0);
});
