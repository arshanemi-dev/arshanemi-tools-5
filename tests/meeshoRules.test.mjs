import test from 'node:test';
import assert from 'node:assert/strict';
import { meeshoOrderSlots, meeshoUploadRows, isMeeshoRow } from '../lib/profitLoss/meeshoRules.js';
import { tabRules } from '../lib/profitLoss/rulesInfo.js';

// Meesho Rule 1 — Upload File & Cost Sheet: SKU lines from Order File rows with a Size only.

const templates = [
  { marketplaceName: 'Meesho', config: { fileSlots: [{ id: 'pay', label: 'Payment File' }, { id: 'ord', label: 'Order File' }] } },
  { marketplaceName: 'Flipkart', config: { fileSlots: [{ id: 'fko', label: 'Order report' }] } },
];
const sizeOf = (r) => r.size || '';
const rows = [
  { id: 'order', company: 'Meesho_A', src: 'ord::Sheet1', size: 'M' },
  { id: 'merged', company: 'Meesho_A', srcs: ['pay::Sheet1', 'ord::Sheet1'], size: 'L' }, // payment joined its order
  { id: 'payOnly', company: 'Meesho_A', src: 'pay::Sheet1', size: 'M' },
  { id: 'noSize', company: 'Meesho_A', src: 'ord::Sheet1', size: '' },
  { id: 'oldSaved', company: 'Meesho_A', size: 'S' }, // saved before rows kept their file
  { id: 'flipkart', company: 'Flipkart_A', src: 'fkp::x', size: '' }, // other marketplaces untouched
];

test('only Meesho\'s Order File buttons are its order slots', () => {
  assert.deepEqual(meeshoOrderSlots(templates), ['ord']);
});

test('Meesho lines come from Order File rows that have a Size', () => {
  const kept = meeshoUploadRows(rows, { orderSlots: ['ord'], sizeOf }).map((r) => r.id);
  assert.deepEqual(kept, ['order', 'merged', 'oldSaved', 'flipkart']);
});

test('no Order File button set up: only the Size check', () => {
  const kept = meeshoUploadRows(rows, { orderSlots: [], sizeOf }).map((r) => r.id);
  assert.deepEqual(kept, ['order', 'merged', 'payOnly', 'oldSaved', 'flipkart']);
});

test('a Meesho row is told by its Account Name, else its platform', () => {
  assert.equal(isMeeshoRow({ company: 'meesho_x' }), true);
  assert.equal(isMeeshoRow({ company: '', platform: 'meesho' }), true);
  assert.equal(isMeeshoRow({ company: 'Flipkart_x', platform: 'meesho' }), false);
});

test('the Upload tab\'s Rules page says so', () => {
  const has = (name) => tabRules({ id: 't', name }, { headers: [] }).some(([k]) => k === 'Meesho SKU lines');
  assert.equal(has('Upload File & Cost Sheet'), true);
  assert.equal(has('SKU Wise P&L'), false);
});
