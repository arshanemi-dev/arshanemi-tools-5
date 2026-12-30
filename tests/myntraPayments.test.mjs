import test from 'node:test';
import assert from 'node:assert/strict';
import { effectiveConfig, readingConfig } from '../lib/profitLoss/effectiveConfig.js';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { buildExtractedRowsPayload, rowsFromExtractedPayload } from '../lib/profitLoss/rowsPayload.js';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';
import { FILTER_RULES } from '../lib/profitLoss/rulesInfo.js';
import { makeHeader, RESERVED_HEADER_IDS } from '../data/templateSchema.js';

// The template as it is live: the common Transaction-Id has a Meesho column of
// its own and none for Myntra — only Myntra_Transaction-Id reads NEFT_Ref.
const TXN = RESERVED_HEADER_IDS.transactionId;
const h = (id, name, extra = {}) => ({ ...makeHeader({ name, type: 'text' }), id, ...extra });
const link = (marketplaceId, headerId) => ({ marketplaceLink: { marketplaceId, headerId } });
const global = {
  headers: [
    h(RESERVED_HEADER_IDS.orderId, 'Order-Id'),
    h(TXN, 'Transaction-Id', { fromHeaders: ['my_txn', 'am_txn'] }),
    h('my_txn', 'Myntra_Transaction-Id', link('my', TXN)),
    h('am_txn', 'Amazon_Transaction-Id', link('am', TXN)),
    h('size', 'Size', { fixedKey: 'size' }),
    { ...makeHeader({ name: 'Dispatch Amount', type: 'number' }), id: 'amount' },
  ],
};
const map = (headerId, sheetHeader) => ({ headerId, sheet: 'Sheet1', sheetHeader });
const market = (id, name, fileSlots) => ({ id, marketplaceName: name, config: { marketplace: { name }, fileSlots } });
const templates = [
  market('my', 'Myntra', [
    { id: 'orders', label: 'Orders', mappings: [map(RESERVED_HEADER_IDS.orderId, 'seller order id'), map('size', 'size'), map('amount', 'final amount')] },
    { id: 'pay', label: 'Payments', mappings: [map('my_txn', 'NEFT_Ref')] },
  ]),
  market('am', 'Amazon', [{ id: 'ampay', label: 'Payment', mappings: [map('am_txn', 'Settlement Ref')] }]),
  market('me', 'Meesho', [{ id: 'mepay', label: 'Payment', mappings: [map(TXN, 'Transaction ID')] }]),
];
const config = readingConfig(effectiveConfig(global, templates[0].config, null, 'my'), global, templates);
const by = (id) => config.headers.find((x) => x.id === id);
const [orderH, txnH, sizeH] = [by(RESERVED_HEADER_IDS.orderId), by(TXN), by('size')];

const base = { fees: {}, taxes: {}, qty: 1, settlement: 0 };
const pay = (id, neft, amount, type = 'Forward') => ({ ...base, orderId: id, sku: '—', company: 'Myntra_A', platform: 'myntra', src: 'pay::Sheet1', meta: { seller_order_id: id, NEFT_Ref: neft, Settled_Amount: String(amount), Order_Type: type } });
const order = (id) => ({ ...base, orderId: id, sku: 'S1', company: 'Myntra_A', platform: 'myntra', src: 'orders::Sheet1', meta: { 'seller order id': id, 'seller sku code': 'S1', size: 'L', 'final amount': '500' } });
// 'A' is paid in two files, its sale and its return under one NEFT_Ref in the first.
const FILE1 = () => [pay('A', 'N1', 258.4), pay('A', 'N1', -100, 'Reverse'), pay('B', 'N1', 10)];
const FILE2 = () => [pay('A', 'N2', 82.52), pay('B', 'N2', 20)];
const ORDERS = () => [order('A'), order('B')];

let n = 0;
const upload = (slotId, rows) => ({ id: `u${n += 1}`, slotId, mergeKey: slotId, rows });
const merge = (ups) => mergeUploadsAcrossSlots(ups, orderH, txnH, config.headers);
const total = (rows, id, col = 'Settled_Amount') => Math.round(rows.filter((r) => r.orderId === id).reduce((a, r) => a + (Number(r.meta[col]) || 0), 0) * 100) / 100;
function hub() {
  const db = new Map();
  let ids = 0;
  return {
    db,
    save(rows) {
      const batch = buildExtractedRowsPayload(rows, orderH, txnH, sizeH);
      const writing = new Set(batch.map((e) => e.rowKey));
      const gone = new Set(batch.flatMap((e) => e.replaces || []));
      for (const [k, v] of db) if (gone.has(v.id) && !writing.has(k)) db.delete(k);
      for (const e of batch) db.set(e.rowKey, { id: db.get(e.rowKey)?.id || `id${ids += 1}`, orderId: e.orderId, transactionId: e.transactionId, data: JSON.parse(JSON.stringify(e.data)) });
    },
    load: () => ({ id: 'restored', slotId: 'restored', rows: rowsFromExtractedPayload([...db.values()]) }),
  };
}
const check = (rows, note) => {
  assert.equal(total(rows, 'A'), 240.92, `${note}: A`);
  assert.equal(total(rows, 'B'), 30, `${note}: B`);
  assert.equal(total(rows, 'A', 'final amount'), 500, `${note}: A's order amount once`);
};

test('Myntra’s NEFT_Ref is the Transaction-Id; other marketplaces stay as mapped', () => {
  assert.equal(readHeaderFromRow(txnH, pay('A', 'N1', 1)), 'N1');
  assert.equal(readHeaderFromRow(txnH, { company: 'Meesho_A', src: 'mepay::Sheet1', meta: { 'Transaction ID': 'M1' } }), 'M1');
  assert.deepEqual(Object.keys(txnH.marketplaceReading.byMarketplace).sort(), ['me', 'my']); // Amazon's isn't filled in
});

test('two payments of one order are both kept — any upload order, at once or one by one, and after a refresh', () => {
  const plans = {
    'orders first, at once': [[['orders', ORDERS()]], [['pay', FILE1()], ['pay', FILE2()]]],
    'orders first, one by one': [[['orders', ORDERS()]], [['pay', FILE1()]], [['pay', FILE2()]]],
    'payments first, at once': [[['pay', FILE1()], ['pay', FILE2()]], [['orders', ORDERS()]]],
    'payments first, one by one': [[['pay', FILE1()]], [['pay', FILE2()]], [['orders', ORDERS()]]],
  };
  for (const [name, steps] of Object.entries(plans)) {
    for (const refresh of [false, true]) {
      const h1 = hub();
      let ups = [];
      let rows = [];
      for (const step of steps) {
        if (refresh) ups = [h1.load()];
        ups = [...ups, ...step.map(([slot, r]) => upload(slot, r))];
        rows = merge(ups);
        h1.save(rows);
      }
      check(rows, `${name}, refresh ${refresh}`);
      check(merge([h1.load()]), `${name}, refresh ${refresh}, loaded again`);
      const again = merge([h1.load(), upload('pay', FILE1()), upload('pay', FILE2()), upload('orders', ORDERS())]);
      check(again, `${name}, refresh ${refresh}, every file again`);
      h1.save(again);
      check(merge([h1.load()]), `${name}, refresh ${refresh}, every file again, loaded`);
    }
  }
});

test('a row saved under its Order Id takes its old copy out when it is saved again', () => {
  const [row] = rowsFromExtractedPayload([{ id: 'old', orderId: 'A', transactionId: null, data: pay('A', 'N1', 5) }]);
  const [entry] = buildExtractedRowsPayload([row], orderH, txnH, sizeH);
  assert.equal(entry.transactionId, 'N1');
  assert.deepEqual(entry.replaces, ['old']);
  const [meesho] = rowsFromExtractedPayload([{ id: 'm', orderId: 'A', transactionId: null, data: { ...pay('A', 'N1', 5), company: 'Meesho_A' } }]);
  assert.equal('savedWithoutTxn' in meesho, false);
});

test('a row mixed from two payments does not stand for either', () => {
  const mixed = { ...pay('A', 'N1', 258.4), bySource: { 'pay::Sheet1': { Settled_Amount: '-100' } } };
  const rows = merge([{ id: 'restored', slotId: 'restored', rows: [mixed] }, upload('pay', FILE1())]);
  const lines = rows.filter((r) => r.orderId === 'A' && !r.bySource).map((r) => [r.meta.Settled_Amount, r.meta.Order_Type]);
  assert.ok(lines.some(([a, t]) => a === '-100' && t === 'Reverse'), 'the return line is added, not taken for held');
});

test('the rules are on the Rules page', () => {
  const names = FILTER_RULES.myntra.rules.map(([name]) => name);
  assert.ok(names.includes('Payments: NEFT_Ref is the Transaction-Id'));
  assert.ok(names.includes('Upload order and repeated uploads'));
});
