import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { effectiveConfig, readingConfig } from '../lib/profitLoss/effectiveConfig.js';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';
import { unsettledEstimatePlan, withUnsettledEstimates } from '../lib/profitLoss/unsettledEstimate.js';

// Flipkart's Unsettled Amount: a Delivered Flipkart order with no NEFT ID
// yet is worth its SKU's average paid Sale Amount per unit × its quantity
// (lib/profitLoss/unsettledEstimate.js). Flipkart only.

const MS = 'mp_ms';
const FK = 'mp_fk';
const h = (name, extra = {}) => ({ ...makeHeader({ name, type: 'text', source: 'manual' }), ...extra });
const link = (main, mp) => ({ marketplaceLink: { headerId: main.id, marketplaceId: mp } });
const orderId = h('Order-Id', { id: RESERVED_HEADER_IDS.orderId });
const txn = h('Transaction-Id', { id: RESERVED_HEADER_IDS.transactionId });
const fkTxn = h('Flipkart_Transaction-Id', link(txn, FK));
const status = h('Status');
const fkStatus = h('Flipkart_Status', link(status, FK));
const msStatus = h('Meesho_Status', link(status, MS));
const sale = h('Dispatch Amount', { type: 'number', format: 'money' });
const fkSale = h('Flipkart_Dispatch Amount', { type: 'number', format: 'money', ...link(sale, FK) });
const ua = h('Unsettled Amount', { type: 'number', format: 'money' });
const fkUa = h('Flipkart_Unsettled Amount', { type: 'number', format: 'money', ...link(ua, FK) });
const msUa = h('Meesho_Unsettled Amount', { type: 'formula', format: 'money', formula: 'SUM([Meesho_Listing Price], [Transaction-Id], "=", [Meesho_Status], "Delivered")', ...link(ua, MS) });
const msPrice = h('Meesho_Listing Price', { type: 'number', format: 'money' });
const headers = [
  orderId, { ...txn, fromHeaders: [fkTxn.id] }, fkTxn,
  { ...status, fromHeaders: [msStatus.id, fkStatus.id] }, fkStatus, msStatus,
  { ...sale, fromHeaders: [fkSale.id] }, fkSale,
  { ...ua, fromHeaders: [msUa.id, fkUa.id] }, fkUa, msUa, msPrice,
];
const ORDERS = 'slot_fk_orders';
const PAID = 'slot_fk_paid';
const MSLOT = 'slot_ms';
const fkConfig = { fileSlots: [
  { id: ORDERS, mappings: [{ headerId: orderId.id, sheetHeader: 'order_item_id', sheet: 'Orders' }, { headerId: fkStatus.id, sheetHeader: 'order_item_status', sheet: 'Orders' }] },
  { id: PAID, mappings: [{ headerId: orderId.id, sheetHeader: 'Order item ID', sheet: 'Orders' }, { headerId: fkTxn.id, sheetHeader: 'NEFT ID', sheet: 'Orders' }, { headerId: fkSale.id, sheetHeader: 'Sale Amount (Rs.)', sheet: 'Orders' }] },
], marketplace: { name: 'Flipkart' } };
const msConfig = { fileSlots: [{ id: MSLOT, mappings: [{ headerId: msStatus.id, sheetHeader: 'Live Order Status', sheet: 'Orders' }, { headerId: msPrice.id, sheetHeader: 'Listing Price', sheet: 'Orders' }] }], marketplace: { name: 'Meesho' } };
const global = { ...makeEmptyGlobalConfig(), headers };
const templates = [{ id: MS, marketplaceName: 'Meesho', config: msConfig }, { id: FK, marketplaceName: 'Flipkart', config: fkConfig }];
const config = (g = global) => readingConfig(effectiveConfig(g, msConfig, null, MS), g, templates);

const paid = (id, sku, amount, qty = 1) => ({ rowId: `p${id}`, orderId: id, sku, qty, company: 'Flipkart_AN', src: `${PAID}::Orders`, meta: { 'Order item ID': id, 'NEFT ID': 'NFT-1', 'Sale Amount (Rs.)': amount } });
const open = (id, sku, statusText, qty = 1) => ({ rowId: `o${id}`, orderId: id, sku, qty, company: 'Flipkart_AN', src: `${ORDERS}::Orders`, meta: { order_item_id: id, order_item_status: statusText } });
const rows = [
  paid('1', 'S1', 300), paid('2', 'S1', 500, 2), // S1: 800 over 3 units → 266.67 a unit
  open('3', 'S1', 'DELIVERED'), open('4', 'S1', 'DELIVERED', 2), open('5', 'S1', 'CANCELLED'),
  open('6', 'S2', 'DELIVERED'), // no paid S2 yet — stays blank
  { rowId: 'm1', orderId: 'M1', sku: 'S1', qty: 1, company: 'Meesho_AN', src: `${MSLOT}::Orders`, meta: { 'Live Order Status': 'Delivered', 'Listing Price': 199 } },
];

test('an unpaid, delivered Flipkart order is worth its SKU\'s paid sale per unit × its quantity', () => {
  const cfg = config();
  const plan = unsettledEstimatePlan(cfg);
  assert.ok(plan);
  const priced = withUnsettledEstimates(rows, plan);
  const value = (id) => priced.find((r) => r.orderId === id).meta[plan.sub.id];
  assert.equal(value('3'), 266.666667);
  assert.equal(value('4'), 533.333333);
  assert.equal(value('5'), undefined); // cancelled
  assert.equal(value('6'), undefined); // no paid sale of S2 yet
  assert.equal(value('1'), undefined); // paid already
  assert.equal(priced.find((r) => r.orderId === 'M1'), rows.find((r) => r.orderId === 'M1')); // Meesho untouched
});

test('it shows under Unsettled Amount on each order, and adds up — next to Meesho\'s own', () => {
  const cfg = config();
  const priced = withUnsettledEstimates(rows, unsettledEstimatePlan(cfg));
  const perOrder = resolveTransactionRows(cfg, { canonicalRows: priced, everyRow: true, rowKeyIds: null }).rows;
  const of = (id) => perOrder.find((r) => r.cells[orderId.id]?.raw === id)?.cells[ua.id]?.raw;
  assert.equal(Number(of('3')), 266.666667);
  assert.equal(Number(of('M1')), 199); // Meesho's from its own formula, as before
  const total = resolveTemplate(cfg, { canonicalRows: priced }).tableRows.reduce((a, r) => a + (Number(r.cells[ua.id]?.raw) || 0), 0);
  assert.equal(Math.round(total * 100) / 100, Math.round((266.666667 + 533.333333 + 199) * 100) / 100);
});

test('a formula or mapping given to Flipkart_Unsettled Amount replaces it', () => {
  const withFormula = { ...global, headers: headers.map((x) => (x.id === fkUa.id ? { ...x, type: 'formula', formula: '0' } : x)) };
  assert.equal(unsettledEstimatePlan(config(withFormula)), null);
  const mapped = [{ ...templates[0] }, { ...templates[1], config: { ...fkConfig, fileSlots: [...fkConfig.fileSlots, { id: 'x', mappings: [{ headerId: fkUa.id, sheetHeader: 'Expected', sheet: 'Orders' }] }] } }];
  assert.equal(unsettledEstimatePlan(readingConfig(effectiveConfig(global, msConfig, null, MS), global, mapped)), null);
  // No marketplace list (Template Settings' preview) → nothing to do.
  assert.equal(unsettledEstimatePlan(effectiveConfig(global, msConfig, null, MS)), null);
});
