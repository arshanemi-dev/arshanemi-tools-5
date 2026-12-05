import test from 'node:test';
import assert from 'node:assert/strict';
import { withSkuGst } from '../lib/profitLoss/skuCosts.js';
import { gstReader } from '../lib/profitLoss/calculationTasks.js';

// Meesho's Orders file has no GST % column, so a delivered order not paid
// yet had none: its Final Product Cost stayed blank and never moved when its
// Product Cost was changed. It now takes its SKU's GST % from its other
// orders.

const gstOf = (r) => (Number.isFinite(r.skuCost?.gstPct) ? r.skuCost.gstPct : Number.isFinite(r.fileGst) ? r.fileGst : null);
const order = (id, sku, extra = {}) => ({ orderId: id, sku, company: 'Meesho_AN', ...extra });

test('an order with no GST % takes the one its SKU\'s other orders carry', () => {
  const rows = [
    order('o1', 'S1', { fileGst: 5, skuCost: { cogs: 100 } }),
    order('o2', 'S1', { skuCost: { cogs: 100 } }), // Orders-file row: no GST
    order('o3', 'S2', { fileGst: 12 }),
  ];
  const out = withSkuGst(rows, gstOf);
  assert.deepEqual(out[1].skuCost, { cogs: 100, gstPct: 5 });
  assert.equal(out[0], rows[0]); // has its own: untouched
  assert.equal(out[2], rows[2]);
  assert.equal('gstPct' in (rows[1].skuCost || {}), false); // the stored row is not changed
});

test('the most common GST % of the SKU when its orders differ', () => {
  const rows = [order('o1', 'S1', { fileGst: 5 }), order('o2', 'S1', { fileGst: 12 }), order('o3', 'S1', { fileGst: 5 }), order('o4', 'S1')];
  assert.equal(withSkuGst(rows, gstOf)[3].skuCost.gstPct, 5);
});

test('a SKU with no GST % anywhere stays without; nothing to fill → same array', () => {
  const rows = [order('o1', 'S1'), order('o2', 'S2', { fileGst: 5 })];
  const out = withSkuGst(rows, gstOf);
  assert.equal(out, rows);
  assert.equal(withSkuGst([order('o1', 'S1', { fileGst: 5 })], gstOf).length, 1);
  assert.equal(withSkuGst(rows, null), rows);
});

test('a 0% GST counts as a GST %', () => {
  const rows = [order('o1', 'S1', { fileGst: 0 }), order('o2', 'S1')];
  assert.equal(withSkuGst(rows, gstOf)[1].skuCost.gstPct, 0);
});

test('gstReader reads the Product GST % header: saved first, else the file; none when it is a formula', () => {
  const header = { id: 'hdr_product_gst_pct', name: 'Product GST %', type: 'number', fixedKey: 'gstPct', mappedFrom: 'Product GST %' };
  const { gstOf: read } = gstReader({ headers: [header] });
  assert.equal(read({ sku: 'S1', skuCost: { gstPct: 12 }, meta: { 'Product GST %': '5' } }), 12);
  assert.equal(read({ sku: 'S1', meta: {} }), null);
  assert.equal(gstReader({ headers: [{ ...header, type: 'formula', formula: '5' }] }).gstOf, null);
  assert.notEqual(gstReader({ headers: [header] }).sig, gstReader({ headers: [{ ...header, mappedFrom: 'GST' }] }).sig);
});
