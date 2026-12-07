import test from 'node:test';
import assert from 'node:assert/strict';
import { boxCost, boxHint, costKey, repriceRows, stampSkuCosts, withSkuCosts } from '../lib/profitLoss/skuCosts.js';

// A SKU with no price of its own takes its Master SKU's — one product sold
// under another code on each marketplace is priced once, on its master.

const row = (sku, extra = {}) => ({ rowId: `r-${sku}`, orderId: `O-${sku}`, sku, company: 'Flipkart_B', qty: 1, meta: {}, ...extra });

test('an order of a SKU with no cost is priced with its Master SKU\'s', () => {
  const costs = { 'FK-RED-M': { masterSku: 'KURTA-1' }, 'KURTA-1': { cogs: 250, gstPct: 5, otherExpense: 10 } };
  const [r] = withSkuCosts([row('FK-RED-M')], costs);
  assert.deepEqual(r.skuCost, { masterSku: 'KURTA-1', cogs: 250, gstPct: 5, otherExpense: 10 });
});

test('the SKU\'s own cost wins; the master only fills what it has none of', () => {
  const costs = { A: { masterSku: 'M', cogs: 90 }, M: { cogs: 250, otherExpense: 10 } };
  const [r] = withSkuCosts([row('A')], costs);
  assert.equal(r.skuCost.cogs, 90);
  assert.equal(r.skuCost.otherExpense, 10);
  // An order that carries its own price (stamped at upload) keeps it.
  const [own] = withSkuCosts([row('A', { skuCost: { cogs: 70 } })], { A: { masterSku: 'M' }, M: { cogs: 250 } });
  assert.equal(own.skuCost.cogs, 70);
});

test('the master is matched in any case; its account\'s price is used for an order of that account', () => {
  const costs = { A: { masterSku: 'kurta-1' }, 'KURTA-1': { cogs: 250 }, [costKey('KURTA-1', 'Flipkart_B')]: { cogs: 240 } };
  assert.equal(withSkuCosts([row('A')], costs)[0].skuCost.cogs, 240);
  assert.equal(withSkuCosts([row('A', { company: 'Meesho_B' })], costs)[0].skuCost.cogs, 250);
});

test('no master, a master with no price, or a master pointing at itself: nothing changes', () => {
  const rows = [row('A'), row('B'), row('C')];
  const costs = { A: { masterSku: 'NOPE' }, B: { masterSku: 'b' }, C: {} };
  assert.equal(withSkuCosts(rows, costs).every((r, i) => r.skuCost?.cogs === undefined && r.sku === rows[i].sku), true);
  assert.equal(withSkuCosts(rows, { X: { cogs: 1 } }), rows); // no Master SKU saved at all → same array
});

test('the master\'s price is never stamped onto a saved order — it follows the master when that changes', () => {
  const costs = { A: { masterSku: 'M' }, M: { cogs: 250 } };
  const [stamped] = stampSkuCosts([row('A')], costs);
  assert.equal(stamped.skuCost.cogs, undefined); // only the Master SKU text is written
  const next = { ...costs, M: { cogs: 300 } };
  const repriced = repriceRows([stamped], costs, next);
  assert.equal(withSkuCosts(repriced, next)[0].skuCost.cogs, 300);
});

test('the box shows the master\'s price and says where it is from', () => {
  const costs = { A: { masterSku: 'M' }, M: { cogs: 250 } };
  assert.deepEqual(boxCost(costs, 'A', 'A', 'Flipkart_B', '', 'cogs'), { value: 250, from: 'M', file: false });
  assert.match(boxHint('cogs', 'A', 'M'), /^Price of its Master SKU M — type here to save one for this SKU only/);
  // The Master SKU box itself shows the SKU's own text, never the master's.
  assert.deepEqual(boxCost(costs, 'A', 'A', 'Flipkart_B', '', 'masterSku'), { value: 'M', from: 'A', file: false });
  // The SKU's own size / account fallbacks still say what they said.
  assert.match(boxHint('cogs', costKey('A', '', 'M'), 'A'), /every size, every account/);
});
