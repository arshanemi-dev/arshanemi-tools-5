import test from 'node:test';
import assert from 'node:assert/strict';
import { columnChoices, columnsOf, withHeaderColumns } from '../lib/profitLoss/headerColumns.js';

// Template Settings › Header › New: a row's "Reads from" — the columns a
// header reads, ticked in a list of that marketplace's columns only.

const config = () => ({
  headers: [{ id: 'h_st', name: 'Meesho_Status' }, { id: 'h_fl', name: 'Flipkart_Status' }, { id: 'h_qty', name: 'Meesho_Qty' }],
  marketplaces: [
    {
      id: 'me',
      name: 'Meesho',
      fileSlots: [
        { id: 'pay', label: 'Payment File', sheets: [{ name: 'Order Payments', include: true, headers: ['Live Order Status', 'Quantity'] }], mappings: [{ sheetHeader: 'Live Order Status', headerId: 'h_st', sheet: 'Order Payments' }] },
        // an older "any sheet" mapping: covers Quantity in both sheets
        { id: 'ord', label: 'Order File', sheets: [{ name: 'A', include: true, headers: ['Quantity', 'Order Status'] }, { name: 'B', include: true, headers: ['Quantity'] }], mappings: [{ sheetHeader: 'Quantity', headerId: 'h_qty' }] },
      ],
    },
    { id: 'fl', name: 'Flipkart', fileSlots: [{ id: 'rep', label: 'Order report', sheets: [{ name: 'Orders', include: true, headers: ['order_item_status'] }], mappings: [] }] },
  ],
});
const labels = (cfg, id, mps) => columnsOf(cfg, id, mps).map((k) => columnChoices(cfg).find((c) => c.key === k).label);

test('a marketplace row offers only that marketplace’s columns, each saying what it already feeds', () => {
  const meesho = columnChoices(config(), ['me']);
  assert.deepEqual(meesho.map((c) => c.label), [
    'Payment File › Order Payments › Live Order Status', 'Payment File › Order Payments › Quantity',
    'Order File › A › Quantity', 'Order File › A › Order Status', 'Order File › B › Quantity',
  ]);
  assert.deepEqual(meesho.find((c) => c.label.endsWith('Live Order Status')).mappedTo, ['Meesho_Status']);
  assert.equal(columnChoices(config()).length, 6); // an Our Header's own row: every marketplace's
  assert.deepEqual(labels(config(), 'h_qty', ['me']), ['Order File › A › Quantity', 'Order File › B › Quantity']);
});

test('ticking several columns maps them; unticking unmaps — nothing else changes', () => {
  const cfg = config();
  const choices = columnChoices(cfg, ['me']);
  const pick = (end) => choices.find((c) => c.label.endsWith(end)).key;
  const next = withHeaderColumns(cfg, 'h_st', [pick('A › Order Status')], ['me']); // Live Order Status off, A › Order Status on
  assert.deepEqual(labels(next, 'h_st', ['me']), ['Order File › A › Order Status']);
  assert.deepEqual(next.marketplaces[0].fileSlots[1].mappings.find((m) => m.headerId === 'h_st'), { sheetHeader: 'Order Status', headerId: 'h_st', sheet: 'A' });
  assert.deepEqual(labels(next, 'h_qty', ['me']), labels(cfg, 'h_qty', ['me'])); // another header's untouched
  assert.equal(next.marketplaces[1], cfg.marketplaces[1]); // another marketplace untouched
  // an "any sheet" mapping stays while all its columns are ticked; untick one and it becomes the ticked sheet's own
  const qty = (keys) => withHeaderColumns(cfg, 'h_qty', keys, ['me']).marketplaces[0].fileSlots[1].mappings.filter((m) => m.headerId === 'h_qty');
  assert.deepEqual(qty([pick('A › Quantity'), pick('B › Quantity')]), [{ sheetHeader: 'Quantity', headerId: 'h_qty' }]);
  assert.deepEqual(qty([pick('B › Quantity')]), [{ sheetHeader: 'Quantity', headerId: 'h_qty', sheet: 'B' }]);
  assert.deepEqual(qty([]), []);
});
