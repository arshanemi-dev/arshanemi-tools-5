import test from 'node:test';
import assert from 'node:assert/strict';
import { marketplaceTableOptions, marketplaceTableView } from '../lib/profitLoss/marketplaceTableView.js';

// Template Settings › All Marketplaces — the marketplace chips, each column's
// filter + sort, and the search (lib/profitLoss/marketplaceTableView.js).

const h = (hid, header, sheet) => ({ hid, label: header, header, sheet, note: '', formula: '', path: [header] });
const table = [
  {
    id: 'mp_ms', name: 'Meesho',
    files: [
      {
        id: 'f1', label: 'Orders', sourceFileName: 'orders.xlsx',
        reading: [{ name: 'Order Payments', include: true }, { name: 'Ads Cost', include: true }, { name: 'Notes', include: false }],
        headers: [h('m1', 'Order Date', 'Order Payments'), h('m2', 'Sub Order No', 'Order Payments'), h('m3', 'Total Ads Cost', 'Ads Cost')],
      },
      { id: 'f2', label: 'Cost Sheet', sourceFileName: 'cost.xlsx', reading: [], headers: [h('m4', 'SKU', 'Sheet1')] },
    ],
  },
  {
    id: 'mp_fk', name: 'Flipkart',
    files: [{ id: 'f3', label: 'Orders', sourceFileName: 'fk.xlsx', reading: [{ name: 'Orders', include: true }], headers: [h('k1', 'Order Date', 'Orders'), h('k2', 'Order Id', 'Orders')] }],
  },
  { id: 'mp_my', name: 'Myntra', files: [] },
];

const names = (view) => view.map((m) => m.name);
const files = (view) => view.flatMap((m) => m.files.map((f) => `${m.name}/${f.label}`));
const shown = (view) => view.flatMap((m) => m.files.flatMap((f) => f.matched.map((x) => x.hid)));

test('nothing picked or filtered → every marketplace, file and header', () => {
  const view = marketplaceTableView(table);
  assert.deepEqual(names(view), ['Meesho', 'Flipkart', 'Myntra']);
  assert.deepEqual(shown(view), ['m1', 'm2', 'm3', 'm4', 'k1', 'k2']);
});

test('the marketplace chips keep only the marketplaces picked', () => {
  const view = marketplaceTableView(table, { mpIds: new Set(['mp_fk']) });
  assert.deepEqual(names(view), ['Flipkart']);
  assert.deepEqual(shown(view), ['k1', 'k2']);
});

test('each column filters at its own level', () => {
  // Marketplace name
  assert.deepEqual(names(marketplaceTableView(table, { filters: { mp: { values: ['Myntra', 'Meesho'] } } })), ['Meesho', 'Myntra']);
  // File Name — a marketplace with no such file goes
  assert.deepEqual(files(marketplaceTableView(table, { filters: { file: { values: ['Orders'] } } })), ['Meesho/Orders', 'Flipkart/Orders']);
  // Formula (sheets read) — only that sheet's headers in the files reading it
  const ads = marketplaceTableView(table, { filters: { formula: { values: ['Ads Cost'] } } });
  assert.deepEqual(files(ads), ['Meesho/Orders']);
  assert.deepEqual(shown(ads), ['m3']);
  // Header Id — every header by that name, files without one go
  const dates = marketplaceTableView(table, { filters: { header: { values: ['Order Date'] } } });
  assert.deepEqual(shown(dates), ['m1', 'k1']);
  assert.deepEqual(files(dates), ['Meesho/Orders', 'Flipkart/Orders']);
  // Filters add up (AND), and the chips still apply
  const both = marketplaceTableView(table, { mpIds: new Set(['mp_ms']), filters: { header: { values: ['Order Date'] } } });
  assert.deepEqual(shown(both), ['m1']);
});

test('sorting by each column, both ways', () => {
  assert.deepEqual(names(marketplaceTableView(table, { sort: { key: 'mp', dir: 'asc' } })), ['Flipkart', 'Meesho', 'Myntra']);
  assert.deepEqual(names(marketplaceTableView(table, { sort: { key: 'mp', dir: 'desc' } })), ['Myntra', 'Meesho', 'Flipkart']);
  const meesho = (sort) => marketplaceTableView(table, { mpIds: new Set(['mp_ms']), sort });
  assert.deepEqual(files(meesho({ key: 'file', dir: 'asc' })), ['Meesho/Cost Sheet', 'Meesho/Orders']);
  assert.deepEqual(files(meesho({ key: 'formula', dir: 'desc' })), ['Meesho/Cost Sheet', 'Meesho/Orders']); // "Sheet1" > "Order Payments, Ads Cost"
  assert.deepEqual(shown(meesho({ key: 'header', dir: 'asc' })), ['m1', 'm2', 'm3', 'm4']);
  assert.deepEqual(shown(meesho({ key: 'header', dir: 'desc' })), ['m3', 'm2', 'm1', 'm4']);
});

test('the search still works with the filters', () => {
  assert.deepEqual(shown(marketplaceTableView(table, { search: 'ads' })), ['m3']);
  assert.deepEqual(names(marketplaceTableView(table, { search: 'flip' })), ['Flipkart']); // a marketplace name shows all of it
  assert.deepEqual(shown(marketplaceTableView(table, { search: 'order date', filters: { mp: { values: ['Flipkart'] } } })), ['k1']);
  assert.deepEqual(marketplaceTableView(table, { search: 'nothing like this' }), []);
});

test('each funnel lists its values with how many there are', () => {
  assert.deepEqual(marketplaceTableOptions(table, 'mp'), [{ text: 'Flipkart', count: 1 }, { text: 'Meesho', count: 1 }, { text: 'Myntra', count: 1 }]);
  assert.deepEqual(marketplaceTableOptions(table, 'file'), [{ text: 'Cost Sheet', count: 1 }, { text: 'Orders', count: 2 }]);
  assert.deepEqual(marketplaceTableOptions(table, 'formula'), [
    { text: 'Ads Cost', count: 1 }, { text: 'Order Payments', count: 1 }, { text: 'Orders', count: 1 }, { text: 'Sheet1', count: 1 },
  ]); // "Notes" isn't read; Cost Sheet reads nothing ticked → its headers' sheet
  assert.deepEqual(marketplaceTableOptions(table, 'header').find((o) => o.text === 'Order Date'), { text: 'Order Date', count: 2 });
  // Only the marketplaces picked
  assert.deepEqual(marketplaceTableOptions(table, 'header', { mpIds: new Set(['mp_fk']) }).map((o) => o.text), ['Order Date', 'Order Id']);
});
