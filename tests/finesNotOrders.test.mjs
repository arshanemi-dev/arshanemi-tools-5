import test from 'node:test';
import assert from 'node:assert/strict';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// Asked on 2026-12-25: Flipkart All Orders 2,189 = 2,185 order lines + 4
// Fines lines whose Transaction ID was taken as their Order Id.
const orderId = { id: RESERVED_HEADER_IDS.orderId, name: 'Order-Id', type: 'text' };

test('a Fines line (only a Transaction ID) is not an order', () => {
  const row = { orderId: '265915e6-1caf-4009-8c4d-98b289a2da24', meta: { 'Transaction Name': 'Fines', 'Transaction Summary › Transaction ID': '265915e6-1caf-4009-8c4d-98b289a2da24', 'Total Amount (Rs.)': -30 } };
  assert.equal(readHeaderFromRow(orderId, row), undefined);
});

test('an order line keeps its Order Id even with a Transaction ID column', () => {
  const row = { orderId: '338527622957494100', meta: { 'Order item ID': '338527622957494100', 'Transaction ID': '338527622957494100' } };
  assert.equal(readHeaderFromRow(orderId, row), '338527622957494100');
  const meesho = { orderId: '336210777323873600_1', meta: { 'Sub Order No': '336210777323873600_1', 'Transaction ID': 'AXISCN1505868087' } };
  assert.equal(readHeaderFromRow(orderId, meesho), '336210777323873600_1');
});
