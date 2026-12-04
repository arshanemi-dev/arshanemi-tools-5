import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalRow, cleanSku } from '../data/platforms/canonical.js';
import { ingestWorkbook } from '../lib/profitLoss/ingest.js';

// Flipkart's Order Report writes every SKU as """SKU:X""" — the starting
// """SKU: and the ending """ come off (data/platforms/canonical.js cleanSku).

test('the starting """SKU: and the ending """ are removed', () => {
  assert.equal(cleanSku('"""SKU:HOC-10951-White-Free.LT"""'), 'HOC-10951-White-Free.LT');
  assert.equal(cleanSku('"""SKU:16872-BLK-4B30"""'), '16872-BLK-4B30');
  assert.equal(cleanSku(' """SKU: 1657-RD-FREE""" '), '1657-RD-FREE');
  assert.equal(cleanSku('"""sku:abc 12_x"""'), 'abc 12_x');
  assert.equal(cleanSku('"SKU-1"'), 'SKU-1'); // quotes only — "SKU-1" is the SKU itself
  assert.equal(cleanSku('SKU:ABC-1'), 'ABC-1');
});

test('a normal SKU is left as it is', () => {
  assert.equal(cleanSku('1657-RD-FREE'), '1657-RD-FREE');
  assert.equal(cleanSku('SKU-123'), 'SKU-123'); // no ":" — not the prefix
  assert.equal(cleanSku('TV-32"'), 'TV-32"'); // an inch mark at the end stays
  assert.equal(cleanSku(12345), '12345');
  assert.equal(cleanSku(null), '');
  assert.equal(cleanSku(''), '');
});

test('every row gets the clean SKU — the row builder and the template\'s SKU column', () => {
  assert.equal(canonicalRow({ platform: 'flipkart', sku: '"""SKU:16872-BLK-4B30"""' }).sku, '16872-BLK-4B30');
  assert.equal(canonicalRow({ platform: 'flipkart', sku: '""""""' }).sku, '—'); // nothing left → no SKU

  // An upload whose template maps its SKU header to the sheet's "sku" column.
  const sku = { id: 'h_sku', name: 'SKU ID', type: 'text', mappedFrom: { sheetHeader: 'sku' } };
  const wb = {
    fileName: 'ORDER REPORT.xlsx',
    sheetNames: ['Orders'],
    byTab: { Orders: { headerRow: ['order_id', 'sku'], rows: [{ order_id: 'OD1', sku: '"""SKU:HOC-10951-White-Free.LT"""' }] } },
  };
  const res = ingestWorkbook(wb, { config: { headers: [sku] }, tag: { brand: 'B', company: 'Flipkart_B' } });
  assert.equal(res.ok, true);
  assert.equal(res.parts[0].rows[0].sku, 'HOC-10951-White-Free.LT');
  // The sheet's own "sku" cell too — what the SKU ID column shows.
  assert.equal(res.parts[0].rows[0].meta.sku, 'HOC-10951-White-Free.LT');
  assert.equal(wb.byTab.Orders.rows[0].sku, '"""SKU:HOC-10951-White-Free.LT"""'); // the parsed sheet isn't changed
});
