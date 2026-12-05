import test from 'node:test';
import assert from 'node:assert/strict';
import { costKey, repriceRows } from '../lib/profitLoss/skuCosts.js';

// A cost edited (a box, the fill handle, an uploaded SKU Cost sheet) prices
// the orders it covers again — the ones already uploaded too. They used to
// keep the price they were uploaded at, so Final Product Cost and the P&L
// never moved when the Product Cost box was changed.

const size = (r) => r.size || '';
const order = (id, sku, cogs, extra = {}) => ({ orderId: id, sku, company: 'Meesho_AN', ...(cogs == null ? {} : { skuCost: { cogs } }), ...extra });

test('a SKU\'s cost changed → every order uploaded with it takes the new one', () => {
  const rows = [order('o1', 'S1', 40), order('o2', 'S1', 40, { skuCost: { cogs: 40, gstPct: 5 } }), order('o3', 'S2', 40)];
  const out = repriceRows(rows, { S1: { cogs: 40 }, S2: { cogs: 40 } }, { S1: { cogs: 45 }, S2: { cogs: 40 } }, size);
  assert.deepEqual(out.map((r) => r.skuCost), [{ cogs: 45 }, { cogs: 45, gstPct: 5 }, { cogs: 40 }]);
  assert.equal(out[2], rows[2]); // another SKU: untouched
});

test('an order stuck at an older price takes the new one too', () => {
  const rows = [order('o1', 'S1', 40), order('o2', 'S1', null)];
  const out = repriceRows(rows, { S1: { cogs: 45 } }, { S1: { cogs: 50 } }, size);
  assert.equal(out[0].skuCost.cogs, 50);
  assert.equal(out[1], rows[1]); // no price of its own: it follows the SKU's cost anyway
});

test('a more exact price (its size, its account) stays when the SKU\'s changes', () => {
  const costs = { S1: { cogs: 40 }, [costKey('S1', '', 'XL')]: { cogs: 60 }, [costKey('S1', 'Meesho_AN')]: { cogs: 55 } };
  const rows = [
    order('o1', 'S1', 60, { size: 'XL' }),
    order('o2', 'S1', 55, { size: 'M' }),
    order('o3', 'S1', 40, { size: 'M', company: 'Meesho_OTHER' }),
  ];
  const out = repriceRows(rows, costs, { ...costs, S1: { cogs: 42 } }, size);
  assert.deepEqual(out.map((r) => r.skuCost.cogs), [60, 55, 42]);
});

test('a size\'s or an account\'s own price changed → only its orders', () => {
  const costs = { S1: { cogs: 40 }, [costKey('S1', '', 'XL')]: { cogs: 60 } };
  const rows = [order('o1', 'S1', 60, { size: 'XL' }), order('o2', 'S1', 40, { size: 'M' })];
  const out = repriceRows(rows, costs, { ...costs, [costKey('S1', '', 'XL')]: { cogs: 65 } }, size);
  assert.deepEqual(out.map((r) => r.skuCost.cogs), [65, 40]);

  const byAccount = repriceRows(rows, costs, { ...costs, [costKey('S1', 'Meesho_AN')]: { cogs: 50 } }, size);
  assert.deepEqual(byAccount.map((r) => r.skuCost.cogs), [60, 50]); // XL still has its own size price
});

test('a cost cleared falls back to the next price down, or to none', () => {
  const xl = costKey('S1', '', 'XL');
  const rows = [order('o1', 'S1', 60, { size: 'XL' })];
  const back = repriceRows(rows, { S1: { cogs: 40 }, [xl]: { cogs: 60 } }, { S1: { cogs: 40 } }, size);
  assert.equal(back[0].skuCost.cogs, 40);
  const none = repriceRows(rows, { S1: { cogs: 60 } }, {}, size);
  assert.equal('skuCost' in none[0], false);
});

test('one cost changed leaves the order\'s other costs alone; nothing changed → same array', () => {
  const rows = [order('o1', 'S1', 40, { skuCost: { cogs: 40, otherExpense: 7 } })];
  const out = repriceRows(rows, { S1: { cogs: 40, otherExpense: 9 } }, { S1: { cogs: 41, otherExpense: 9 } }, size);
  assert.deepEqual(out[0].skuCost, { cogs: 41, otherExpense: 7 });
  assert.equal(repriceRows(rows, { S1: { cogs: 40 } }, { S1: { cogs: 40 } }, size), rows);
  assert.equal(repriceRows(rows, { S9: { cogs: 1 } }, { S9: { cogs: 2 } }, size), rows);
});
