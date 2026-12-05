import test from 'node:test';
import assert from 'node:assert/strict';
import { fileSignature, pickFileTarget, MIN_SCORE } from '../lib/profitLoss/fileTarget.js';
import { costKey, costKeyParts, marketplaceCostSheet } from '../lib/profitLoss/skuCosts.js';

// No Market Place is picked: an uploaded file says which marketplace and
// file slot it is by its own columns (lib/profitLoss/fileTarget.js).

const slot = (id, label, sheets, mappings = 1, extra = {}) => ({ id, label, sheets, mappings: Array.from({ length: mappings }, (_, i) => ({ headerId: `h${i}` })), ...extra });
const sheet = (name, headers, extra = {}) => ({ name, headers, include: true, ...extra });
const templates = [
  { id: 'mp_ms', marketplaceName: 'Meesho', config: { fileSlots: [
    slot('ms_pay', 'Payment File', [sheet('Order Payments', ['Sub Order No', 'Order Date', 'Final Settlement Amount', 'Transaction ID', 'Live Order Status']), sheet('Disclaimer', ['x'], { include: false })]),
    slot('ms_orders', 'Order File', [sheet('Sheet1', ['Sub Order No', 'Order Date', 'SKU', 'Size', 'Reason for Credit Entry'])]),
  ] } },
  { id: 'mp_fk', marketplaceName: 'Flipkart', config: { fileSlots: [
    slot('fk_settled', 'Settled Transaction Report', [sheet('Orders', ['NEFT ID', 'Order item ID', 'Sale Amount (Rs.)', 'Sale Amount › Total (Rs.)', 'Total Offer Amount › Free Shipping Offer (Rs.)'])]),
  ] } },
  { id: 'mp_my', marketplaceName: 'Myntra', config: { fileSlots: [
    slot('my_orders', 'Seller_Order_Report', [sheet('Sheet1', ['seller order id', 'order status', 'final amount', 'seller sku code'])], 14, { sourceFileName: 'Seller_Orders_Report_1.csv' }),
    slot('my_file', 'Order File', [sheet('Sheet1', ['seller order id', 'order status', 'final amount', 'seller sku code'])], 9),
    slot('my_ret', 'Seller_Return_Report', [sheet('Sheet1', ['seller_order_id', 'type', 'quantity'])], 4),
    slot('my_ret2', 'Return File', [sheet('Sheet1', ['seller_order_id', 'type', 'quantity'])], 4),
  ] } },
];
const pick = (sheets, name = '') => pickFileTarget(fileSignature(sheets), templates, name);
const at = (hit) => (hit ? `${hit.template.marketplaceName} › ${hit.slot.label}` : null);

test('each report goes to its own marketplace and file', () => {
  assert.equal(at(pick([{ name: 'Disclaimer', lines: [['Note']] }, { name: 'Order Payments', lines: [['Sub Order No', 'Order Date', 'Final Settlement Amount', 'Transaction ID', 'Live Order Status'], ['1', '2026-07-01', 100, 'T1', 'Delivered']] }])), 'Meesho › Payment File');
  assert.equal(at(pick([{ name: 'Sheet1', lines: [['Sub Order No', 'Order Date', 'SKU', 'Size', 'Reason for Credit Entry']] }])), 'Meesho › Order File');
  // A two-line header: the group on one line, its parts on the next.
  assert.equal(at(pick([{ name: 'Orders', lines: [['Payment Details', '', 'Buyer Sale Details'], ['NEFT ID', 'Order item ID', 'Sale Amount (Rs.)', 'Sale Amount', 'Total Offer Amount'], ['', '', '', 'Total (Rs.)', 'Free Shipping Offer (Rs.)']] }])), 'Flipkart › Settled Transaction Report');
});

test('a file matching no slot well enough is turned down', () => {
  assert.equal(pick([{ name: 'Sheet1', lines: [['Invoice', 'Amount', 'Customer']] }]), null);
  // A notes file listing a report's column names DOWN a column isn't that report.
  assert.equal(pick([{ name: 'Orders', lines: [['NEFT ID'], ['Order item ID'], ['Sale Amount (Rs.)'], ['Total (Rs.)'], ['Free Shipping Offer (Rs.)']] }]), null);
  // Only half of a slot's columns → under MIN_SCORE.
  assert.ok(MIN_SCORE > 0.5);
  assert.equal(pick([{ name: 'Sheet1', lines: [['seller order id', 'order status']] }]), null);
});

test('the same report set up twice: more mappings first, then the name closest to the file\'s', () => {
  const orders = [{ name: 'Sheet1', lines: [['seller order id', 'order status', 'final amount', 'seller sku code']] }];
  assert.equal(at(pick(orders, 'Seller_Orders_Report_70436.csv')), 'Myntra › Seller_Order_Report'); // 14 mappings vs 9
  const returns = [{ name: 'Sheet1', lines: [['seller_order_id', 'type', 'quantity']] }];
  assert.equal(at(pick(returns, 'Seller_Returns_Report_70436.csv')), 'Myntra › Seller_Return_Report');
  assert.equal(at(pick(returns, 'Return File July.csv')), 'Myntra › Return File');
});

test('a sheet set up column-wise is matched against all its cells', () => {
  const columnWise = [{ id: 'mp_x', marketplaceName: 'X', config: { fileSlots: [slot('x', 'Statement', [sheet('Sheet1', ['Seller', 'Period', 'Payout'], { orientation: 'column' })])] } }];
  const hit = pickFileTarget(fileSignature([{ name: 'Sheet1', lines: [['Seller', 'A'], ['Period', 'July'], ['Payout', 100]] }]), columnWise);
  assert.equal(hit?.slot.id, 'x');
});

test('Download SKU Cost with no account picked has everything', () => {
  const rows = [{ sku: 'A', company: 'Meesho_AN', meta: {} }, { sku: 'B', company: 'Flipkart_AN', meta: {} }];
  const costs = { A: { cogs: 1 }, [costKey('B', 'Flipkart_AN')]: { cogs: 2 }, Z: { cogs: 3 } };
  const all = marketplaceCostSheet(rows, costs, '');
  assert.deepEqual([...new Set(all.keys)].sort(), ['A', costKey('A', 'Meesho_AN'), 'B', costKey('B', 'Flipkart_AN')].sort());
  assert.deepEqual(Object.keys(all.costs).sort(), Object.keys(costs).sort()); // every saved cost, Z too
  assert.equal(costKeyParts(costKey('B', 'Flipkart_AN')).accountName, 'Flipkart_AN');
  // One account's marketplace when one is picked.
  assert.deepEqual(Object.keys(marketplaceCostSheet(rows, costs, 'Flipkart').costs), [costKey('B', 'Flipkart_AN')]);
});
