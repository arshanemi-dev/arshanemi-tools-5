import test from 'node:test';
import assert from 'node:assert/strict';
import { closedOrders, isClosedStatus } from '../lib/profitLoss/lastStatus.js';

const headers = [
  { id: 'date', name: 'Order Date', type: 'date', mappedFrom: { sheetHeader: 'Order Date' } },
  { id: 'st', name: 'Status', type: 'text' },
];
const line = (id, date, status) => ({ orderId: id, orderDate: '2026-10-01', meta: { 'Order Date': date, S: status } });
const closed = (rows) => [...closedOrders(rows, headers, (h, r) => r.meta.S, (r) => r.orderId)];

test('only a finished RTO or a cancelled order is closed', () => {
  assert.ok(isClosedStatus('RTO_COMPLETE') && isClosedStatus('Cancelled') && isClosedStatus('CANCELLED'));
  for (const s of ['DELIVERED', 'RTO_OFD', 'RTO', 'DOOR_STEP_EXCHANGED', 'LOST', '']) assert.equal(isClosedStatus(s), false, s);
});

test('an order goes by its last line, in whatever order the lines come', () => {
  const rows = [
    line('A', '2026-10-06', 'DELIVERED'), line('A', '2026-10-11', 'RTO_COMPLETE'),
    line('B', '2026-10-11', 'RTO_COMPLETE'), line('B', '2026-10-06', 'DELIVERED'),
    line('C', '2026-10-06', 'CANCELLED'), line('C', '2026-10-09', 'DOOR_STEP_EXCHANGED'),
    line('D', '2026-10-06', 'DELIVERED'),
  ];
  assert.deepEqual(closed(rows).sort(), ['A', 'B']);
  assert.deepEqual(closed([...rows].reverse()).sort(), ['A', 'B']);
});
