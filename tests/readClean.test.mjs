import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { readHeaderFromRow, resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { rowsFromExtractedPayload } from '../lib/profitLoss/rowsPayload.js';

// Every value a header reads comes out clean — also from rows saved before an
// upload cleaned them (lib/profitLoss/resolveTemplate.js readHeaderFromRow).

const h = (name, column, extra = {}) => ({ ...makeHeader({ name, type: 'text', source: 'manual' }), mappedFrom: { sheetHeaders: [column] }, ...extra });
const skuId = h('SKU ID', 'sku');
const fkSku = h('Flipkart_SKU ID', 'sku');
const title = h('Product Title', 'product_title');
const note = h('Note', 'note');
const txn = h('Transaction-Id', 'NEFT ID', { id: RESERVED_HEADER_IDS.transactionId });
const sale = h('Sale', 'Sale Amount', { type: 'number', format: 'money' });
// A Flipkart row saved before the upload cleanup existed.
const old = {
  rowId: 'r1', orderId: 'O1', sku: '"""SKU:16872-BLK-4B30"""', company: 'Flipkart_AN',
  meta: { sku: '"""SKU:16872-BLK-4B30"""', product_title: '"""Freelax Round Neck Women Blouse"""', 'NEFT ID': 'NFT-/XUTR/DEUTH026210A0E5IX ', note: 'SKU: kept here', 'Sale Amount': 372 },
};

test('an old saved row reads clean: no quote marks, no "SKU:", no outer spaces', () => {
  assert.equal(readHeaderFromRow(skuId, old), '16872-BLK-4B30');
  assert.equal(readHeaderFromRow(fkSku, old), '16872-BLK-4B30');
  assert.equal(readHeaderFromRow(title, old), 'Freelax Round Neck Women Blouse');
  assert.equal(readHeaderFromRow(txn, old), 'NFT-/XUTR/DEUTH026210A0E5IX');
});

test('only a SKU column loses "SKU:"; numbers and other text are as they are', () => {
  assert.equal(readHeaderFromRow(note, old), 'SKU: kept here');
  assert.equal(readHeaderFromRow(sale, old), 372);
  assert.equal(readHeaderFromRow(note, { ...old, meta: { note: 'TV-32"' } }), 'TV-32"');
  assert.equal(readHeaderFromRow(note, { ...old, meta: { note: '""' } }), ''); // nothing but quote marks → blank
});

test('the old row, loaded back from the account, and a fresh upload of the same SKU group together', () => {
  const [restored] = rowsFromExtractedPayload([{ id: 'h1', data: old }]); // how a refresh loads it
  const fresh = { ...old, rowId: 'r2', orderId: 'O2', sku: '16872-BLK-4B30', meta: { ...old.meta, sku: '16872-BLK-4B30', 'NEFT ID': 'NFT-2' } };
  const config = { ...makeEmptyGlobalConfig(), headers: [skuId, title, txn, sale] };
  const out = resolveTemplate(config, { canonicalRows: [restored, fresh] });
  assert.equal(out.tableRows.length, 1);
  assert.equal(out.tableRows[0].cells[skuId.id].raw, '16872-BLK-4B30');
});
