import test from 'node:test';
import assert from 'node:assert/strict';
import { runCalculationTask } from '../lib/profitLoss/calculationTasks.js';
import { FILTER_RULES, headerRule, marketplaceNames, tabRules, totalModeOf, totalRuleWords } from '../lib/profitLoss/rulesInfo.js';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';

const sku = { id: 'sku', name: 'SKU ID', type: 'text', primitive: 'sku' };
const orderH = { id: RESERVED_HEADER_IDS.orderId, name: 'Order-Id', type: 'text' };
const txn = { id: RESERVED_HEADER_IDS.transactionId, name: 'Transaction-Id', type: 'text' };
const all = { id: 'all', name: 'All Orders', type: 'formula', format: 'int', formula: 'COUNTUNIQUE([Order-Id])' };
const amount = { id: 'amt', name: 'Amount', type: 'number', format: 'money', mappedFrom: { sheetHeaders: ['Amount'] } };
const config = {
  headers: [sku, orderH, txn, all, amount],
  titleCards: [], graphs: [], tabs: [],
  marketplaceNames: { m: 'Meesho', f: 'Flipkart' },
  overviewTabs: [{ id: 'ov', name: 'Meesho', marketplaceId: 'm', hierarchyHeaderIds: ['sku', orderH.id, txn.id], headerIds: ['all', 'amt'] }],
};
const row = (id, over = {}) => ({ rowId: `${id}-${over.settlementId ?? ''}`, company: 'Meesho_A', platform: 'x', sku: 'S1', orderId: id, orderDate: '2026-10-05', meta: { Amount: 10 }, ...over });
const rows = [
  row('1', { settlementId: 'T1' }), row('2'), row('3', { orderDate: '2026-09-05' }), row('4', { company: 'Flipkart_A' }), row('5', { company: 'Meesho_B' }),
  row('', { rowId: 'ads', sku: '', orderDate: null, settlementDate: '2026-10-07', settlementId: 'T1' }), // an ads line
];
const options = { dateFrom: '2026-10-01', dateTo: '2026-10-31', platform: 'all', company: ['Meesho_A'], dateBasis: 'settlement', overviewHeaderIds: { ov: ['all', 'amt'] }, rowKeyIds: [], tableHeaderIds: null };
const view = (rules) => runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 'ov', options, rules });

test('the live check: what each filter leaves, what the table hides, card beside total', async () => {
  const { rules } = await view(true);
  assert.deepEqual(rules.steps.map((s) => [s.key, s.rows, s.orders]), [['all', 6, 5], ['marketplace', 5, 4], ['account', 4, 3], ['date', 3, 2], ['shown', 2, 2]]);
  assert.deepEqual(rules.hidden.map((h) => [h.headerId, h.rows, h.orders]), [['sku', 1, 0]]);
  assert.deepEqual(rules.dated, { order: 2, duration: 0, paid: 1, none: 0 });
  assert.equal(rules.headers.all.same, true);
  assert.equal(rules.headers.amt.same, false); // the ads line’s 10 is on the card, not in the table
});

test('the Rules page closed: the view is as it always was', async () => {
  assert.equal((await view(false)).rules, undefined);
});

test('a header’s rule, per marketplace — and a formula that checks another marketplace is told', () => {
  const headers = [
    { id: 'c', name: 'All Orders', type: 'number', fromHeadersByMarketplace: { m: ['cm'], a: ['ca'] } },
    { id: 'cm', name: 'Meesho_All Orders', type: 'formula', formula: 'IF(COUNT([Account Name], "Meesho*") > 0, COUNTUNIQUE([Order-Id]), 1/0)' },
    { id: 'ca', name: 'Amazon_All Orders', type: 'formula', formula: 'IF(COUNT([Account Name], "Meesho*") > 0, COUNT([Order-Id]), 1/0)' },
    { id: 'd', name: 'Order Date', type: 'date', marketplaceReading: { byMarketplace: { m: { sources: [{ slot: 's', sheet: 'Sheet1', column: 'Order Date' }] } } } },
  ];
  const mps = marketplaceNames([{ id: 'm', name: 'Meesho', fileSlots: [{ id: 's', label: 'Order File' }] }, { id: 'a', name: 'Amazon', fileSlots: [] }]);
  const rule = headerRule(headers[0], { headers }, mps);
  assert.deepEqual(rule.per.map((p) => [p.name, !!p.problem]), [['Meesho', false], ['Amazon', true]]);
  assert.deepEqual(headerRule(headers[3], { headers }, mps).per.map((p) => p.columns), [['Order File › Sheet1 › Order Date']]);
});

test('the Total row in words, and a tab’s own rules', () => {
  const pct = { id: 'p', name: 'RTO %', type: 'formula', format: 'pct', combine: 'avg', formula: '[A]*100/[B]' };
  assert.equal(totalModeOf({}, pct), 'avg');
  assert.ok(totalRuleWords({}, pct).warn);
  assert.equal(totalModeOf({ totals: { p: { mode: 'formula', formula: '[A]' } } }, pct), 'formula');
  assert.equal(totalModeOf({}, all), 'sum');
  const text = Object.fromEntries(tabRules(config.overviewTabs[0], config, { overview: true }));
  assert.match(text.Marketplace, /Only Meesho rows/);
  assert.match(text['Table levels'], /SKU ID → Order-Id → Transaction-Id/);
  assert.match(text['Orders shown'], /Every Order-Id/); // no transaction filter on a marketplace tab
  assert.equal(text['Pending Order Id'], undefined);
  const pending = { id: 'pend', name: 'Pending Order Id', type: 'text' };
  const only = { id: 'p', name: 'Pending Settlement', hierarchyHeaderIds: ['pend', txn.id], pendingOnly: true };
  assert.match(Object.fromEntries(tabRules(only, { headers: [pending, txn], overviewTabs: [only] }, { overview: true }))['Rows shown'], /Only rows with a Pending Order Id/);
  assert.ok(Object.values(FILTER_RULES).every((r) => r.title && r.intro && r.rules.length && r.where.length));
});
