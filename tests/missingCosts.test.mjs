import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeMissingCosts } from '../lib/profitLoss/missingCosts.js';

// The dashboard says which orders on screen have no Product Cost — their
// profit would otherwise look better than it is.

const row = (orderId, sku, company, extra = {}) => ({ rowId: `${company}-${orderId}-${Math.random()}`, orderId, sku, company, platform: company.split('_')[0].toLowerCase(), status: 'delivered', orderDate: '2026-11-05', ...extra });

test('orders with no Product Cost, per marketplace, with their SKUs', () => {
  const rows = [
    row('F1', 'A', 'Flipkart_B', { skuCost: { cogs: 100 } }),
    row('F2', 'B', 'Flipkart_B'),
    row('F3', 'B', 'Flipkart_B'),
    row('F4', 'C', 'Flipkart_B'),
    row('M1', 'X', 'Meesho_B'),
    row('Y1', 'Z', 'Myntra_B', { skuCost: { cogs: 50 } }),
  ];
  const out = summarizeMissingCosts(rows);
  assert.deepEqual(out.total, { orders: 4, skus: 3 });
  assert.deepEqual(out.byMarketplace.map((m) => [m.name, m.orders, m.skus, m.allOrders]), [['Flipkart', 3, 2, 4], ['Meesho', 1, 1, 1]]);
  assert.deepEqual(out.byMarketplace[0].topSkus, [['B', 2], ['C', 1]]);
});

test('an order whose cost sits on its other row, a cancelled order and a non-order line are not missing', () => {
  const rows = [
    row('F1', 'A', 'Flipkart_B', { skuCost: { cogs: 100 } }),
    row('F1', 'A', 'Flipkart_B', { costElsewhere: true }), // its offer row
    row('F2', 'A', 'Flipkart_B', { status: 'cancelled' }),
    row('NONORDER:abc', '—', 'Flipkart_B'),
  ];
  assert.equal(summarizeMissingCosts(rows), null);
});

test('only what is on screen: the platform, dates and account picked', () => {
  const rows = [row('F1', 'A', 'Flipkart_B'), row('F2', 'A', 'Flipkart_C', { orderDate: '2026-10-01' }), row('M1', 'X', 'Meesho_B')];
  assert.equal(summarizeMissingCosts(rows, { platform: 'meesho' }).total.orders, 1);
  assert.equal(summarizeMissingCosts(rows, { dateFrom: '2026-11-01', dateTo: '2026-11-30' }).total.orders, 2);
  assert.deepEqual(summarizeMissingCosts(rows, { company: ['Flipkart_C'] }).byMarketplace.map((m) => m.name), ['Flipkart']);
  // The template's Order Id (the item) tells orders apart.
  const items = [row('OD1', 'A', 'Flipkart_B', { meta: { item: 'I1' } }), row('OD1', 'B', 'Flipkart_B', { meta: { item: 'I2' } })];
  assert.equal(summarizeMissingCosts(items, {}, (r) => r.meta.item).total.orders, 2);
  assert.equal(summarizeMissingCosts(items).total.orders, 1);
});
