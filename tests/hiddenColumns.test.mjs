import test from 'node:test';
import assert from 'node:assert/strict';
import { hideableColumns, withoutHidden } from '../lib/profitLoss/hiddenColumns.js';
import { tabExportView, transactionsExportView } from '../lib/profitLoss/exportView.js';

// The header bar's Columns dropdown: the open page's columns, hidden for now
// only. An Overview's hierarchy and a table's first (pinned) column always
// stay; what is hidden isn't downloaded either.

const h = (id, name = id.toUpperCase()) => ({ id, name });

test('hidden columns come out; the pinned first column never does', () => {
  const cols = [h('sku'), h('a'), h('b'), h('c')];
  assert.deepEqual(withoutHidden(cols, ['a', 'c']).map((c) => c.id), ['sku', 'b']);
  assert.deepEqual(withoutHidden(cols, ['sku', 'b'], 1).map((c) => c.id), ['sku', 'a', 'c']);
  assert.equal(withoutHidden(cols, []), cols); // nothing hidden → the same array
  assert.equal(withoutHidden(cols, null), cols);
});

test('the dropdown lists every column but the pinned ones, each once', () => {
  assert.deepEqual(hideableColumns([h('sku'), h('a'), h('b'), h('a')], 1), [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  assert.deepEqual(hideableColumns([h('a'), h('b')]), [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]);
  assert.deepEqual(hideableColumns(null), []);
});

test('an Overview download leaves out the hidden columns, never its hierarchy levels', () => {
  const levels = [h('acct', 'Account Name'), h('sku', 'Sku Name')];
  const source = {
    overviews: {
      ov: {
        name: 'Overview',
        levels,
        headers: [h('sale', 'Sale'), h('cost', 'Cost'), h('pl', 'P&L')],
        flatRows: [{ depth: 0, cells: { acct: { display: 'Meesho_B' }, sale: { display: '100' }, cost: { display: '60' }, pl: { display: '40' } } }],
      },
    },
  };
  const view = tabExportView({ tab: { id: 'ov', name: 'Overview' }, isOverview: true, source, config: {}, hidden: ['cost', 'acct'] });
  assert.deepEqual(view.table.columns, ['Account Name', 'Sku Name', 'Sale', 'P&L']);
  assert.deepEqual(view.table.rows[0], ['Meesho_B', '', '100', '40']);
  assert.deepEqual(view.levelTables[0].columns, ['Account Name', 'Sale', 'P&L']);
});

test('a normal tab and Transactions download keep their first column', () => {
  const headers = [h('sku', 'Sku Name'), h('sale', 'Sale'), h('cost', 'Cost')];
  const tab = { id: 't1', name: 'Orders', headerIds: ['sku', 'sale', 'cost'] };
  const source = { headers, tableRows: [{ cells: { sku: { display: 'S1' }, sale: { display: '100' }, cost: { display: '60' } } }] };
  const view = tabExportView({ tab, source, config: {}, myColumns: [], hidden: ['sku', 'cost'] });
  assert.deepEqual(view.table.columns, ['Sku Name', 'Sale']);
  assert.deepEqual(view.table.rows[0], ['S1', '100']);
  // Nothing hidden: as before.
  assert.deepEqual(tabExportView({ tab, source, config: {} }).table.columns, ['Sku Name', 'Sale', 'Cost']);

  const txn = transactionsExportView({ headers, rows: [{ cells: { sku: { display: 'S1' }, sale: { display: '100' }, cost: { display: '60' } } }] }, ['sku', 'sale']);
  assert.deepEqual(txn.table.columns, ['Sku Name', 'Cost']);
});
