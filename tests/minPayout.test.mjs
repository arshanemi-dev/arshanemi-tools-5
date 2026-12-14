import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SKU_COST_FIELDS, withFixedHeaders } from '@/data/fixedHeaders';
import { costFieldOf, skuCostFieldFor } from '@/lib/profitLoss/skuCosts';

// Min Payout — a built-in header typed per SKU (data/fixedHeaders.js),
// right after Product Cost on the SKU Cost sheet and the Upload tab.

const h = (id, name, extra = {}) => ({ id, name, type: 'number', format: 'money', formula: '', ...extra });
function config() {
  return {
    headers: [h('hdr_order_id', 'Order-Id', { type: 'text' }), h('pc', 'Product Cost'), h('gst', 'Product GST %')],
    tabs: [
      { id: 'up', name: 'Upload File & Cost Sheet', headerIds: ['hdr_order_id', 'pc', 'gst'] },
      { id: 'pl', name: 'Quick P&L', headerIds: ['pc'] },
    ],
  };
}

test('it is a typed-per-SKU box, the SKU Cost sheet column right after Product Cost', () => {
  const keys = SKU_COST_FIELDS.map((f) => f.key);
  assert.equal(keys.indexOf('minPayout'), keys.indexOf('cogs') + 1);
  const header = withFixedHeaders(config()).headers.find((x) => x.fixedKey === 'minPayout');
  assert.equal(header.name, 'Min Payout');
  assert.match(header.description, /minimum amount you expect to receive from the e-commerce platform/);
  assert.equal(costFieldOf(header), 'minPayout');
  assert.equal(skuCostFieldFor('Min Payout'), 'minPayout');
  assert.equal(skuCostFieldFor('Min Payouts (Product)'), 'minPayout');
  assert.equal(skuCostFieldFor('Min Amount'), 'minPayout');
});

test('first added: it goes in the Upload tab right after Product Cost — no other tab', () => {
  const out = withFixedHeaders(config());
  assert.deepEqual(out.tabs[0].headerIds, ['hdr_order_id', 'pc', 'hdr_min_payout_product', 'gst']);
  assert.deepEqual(out.tabs[1].headerIds, ['pc']);
});

test('already there: taken off the tab, it stays off', () => {
  const once = withFixedHeaders(config());
  const off = { ...once, tabs: once.tabs.map((t) => (t.id === 'up' ? { ...t, headerIds: ['pc'] } : t)) };
  assert.deepEqual(withFixedHeaders(off).tabs[0].headerIds, ['pc']);
});

test('a saved hover text of the admin’s own is kept', () => {
  const once = withFixedHeaders(config());
  const own = { ...once, headers: once.headers.map((x) => (x.fixedKey === 'minPayout' ? { ...x, description: 'My own words' } : x)) };
  assert.equal(withFixedHeaders(own).headers.find((x) => x.fixedKey === 'minPayout').description, 'My own words');
});

test('one saved as "Min Payouts (Product)" is renamed Min Payout', () => {
  const once = withFixedHeaders(config());
  const old = { ...once, headers: once.headers.map((x) => (x.fixedKey === 'minPayout' ? { ...x, name: 'Min Payouts (Product)' } : x)) };
  assert.equal(withFixedHeaders(old).headers.find((x) => x.fixedKey === 'minPayout').name, 'Min Payout');
});
