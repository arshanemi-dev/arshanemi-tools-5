import test from 'node:test';
import assert from 'node:assert/strict';
import { boxCost, boxHint, costKey, repriceRows, sameTyped, withSkuCostField } from '../lib/profitLoss/skuCosts.js';

// Upload File & Cost Sheet: a Product Cost / Product GST % box shows what is
// SAVED, as a value — never a light-grey stand-in — and "—" when nothing is.
// Changing either prices the SKU's orders again.

const line = costKey('S1', 'Meesho_AN', 'M'); // a line of one account, size M

test('its own saved value, else the one it falls back to — both shown as values', () => {
  assert.deepEqual(boxCost({ [line]: { cogs: 45 } }, line, 'S1', 'Meesho_AN', 'M', 'cogs'), { value: 45, from: line, file: false });
  assert.deepEqual(boxCost({ S1: { cogs: 40 } }, line, 'S1', 'Meesho_AN', 'M', 'cogs'), { value: 40, from: 'S1', file: false });
  assert.deepEqual(boxCost({ S1: { gstPct: 12 } }, line, 'S1', 'Meesho_AN', 'M', 'gstPct', 5), { value: 12, from: 'S1', file: false }); // saved wins over the file
});

test('nothing saved: Product Cost shows "—" whatever its orders carry; Product GST % shows the file rate as its value', () => {
  assert.deepEqual(boxCost({}, line, 'S1', 'Meesho_AN', 'M', 'cogs', 45), { value: undefined, from: '', file: false });
  assert.deepEqual(boxCost({ S2: { cogs: 9 } }, line, 'S1', 'Meesho_AN', 'M', 'cogs'), { value: undefined, from: '', file: false });
  assert.deepEqual(boxCost({}, line, 'S1', 'Meesho_AN', 'M', 'gstPct', 5), { value: 5, from: '', file: true });
  assert.deepEqual(boxCost({}, line, 'S1', 'Meesho_AN', 'M', 'gstPct'), { value: undefined, from: '', file: false }); // no file rate either
});

test('the tooltip says where the value is saved, or what the orders use now', () => {
  assert.match(boxHint('cogs', line, line), /^Saved price — changing it recalculates/);
  assert.match(boxHint('cogs', line, 'S1'), /every size, every account/);
  assert.match(boxHint('gstPct', line, '', 5), /^5% from the marketplace file/);
  assert.match(boxHint('cogs', line, '', 45), /still carry 45 from when they were uploaded/);
  assert.match(boxHint('cogs', line, ''), /^Nothing saved — type a price/);
});

test('"5%" typed in the GST box is 5; the value a box only shows, typed again, is the same', () => {
  assert.deepEqual(withSkuCostField({}, 'S1', 'gstPct', '5%'), { S1: { gstPct: 5 } });
  assert.deepEqual(withSkuCostField({}, 'S1', 'gstPct', ' 12 % '), { S1: { gstPct: 12 } });
  assert.equal(sameTyped('40', 40), true);
  assert.equal(sameTyped('5%', 5), true);
  assert.equal(sameTyped('41', 40), false);
  assert.equal(sameTyped('', 40), false);
});

test('a GST % changed prices the orders again, like a cost', () => {
  const rows = [{ orderId: 'o1', sku: 'S1', company: 'Meesho_AN', skuCost: { cogs: 100, gstPct: 5 } }];
  const out = repriceRows(rows, { S1: { cogs: 100, gstPct: 5 } }, { S1: { cogs: 100, gstPct: 12 } }, () => '');
  assert.deepEqual(out[0].skuCost, { cogs: 100, gstPct: 12 });
});
