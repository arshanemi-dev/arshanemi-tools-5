import test from 'node:test';
import assert from 'node:assert/strict';
import { chooseSlot, orderUploads, sortUpload } from '../lib/profitLoss/sortUpload.js';
import { runCalculationTask } from '../lib/profitLoss/calculationTasks.js';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';

const HEADERS = [
  { id: 'hdr_order_id', name: 'Order Id', type: 'text' },
  { id: 'hdr_transaction_id', name: 'Transaction Id', type: 'text' },
];
const slot = (id, label, headers, mapped = headers) => ({
  id, label, sheets: [{ name: 'Sheet1', headers }], mappings: mapped.map((sheetHeader, i) => ({ sheet: 'Sheet1', headerId: `h${i}`, sheetHeader })),
});
const ORDERS = slot('orders', 'Seller Order Report', ['Order Id', 'SKU', 'Status', 'City']);
// Both return reports have every column the other one uses.
const RETURNS = slot('returns', 'Seller Return Report', ['Order Id', 'SKU', 'Return Type', 'Refund'], ['Order Id', 'SKU']);
const DELIVERY = slot('delivery', 'Return Delivery Report', ['Order Id', 'SKU', 'Tracking', 'Gatepass'], ['Order Id', 'SKU']);
const PAY = slot('pay', 'Settlement Report', ['Order Id', 'Transaction Id', 'Settlement']);
const SLOTS = [PAY, ORDERS, DELIVERY, RETURNS];
const file = (name, text, lastModified = 0) => new File([text], name, { type: 'text/csv', lastModified });
const sort = (f, clickedId = null, extra = {}) => sortUpload({ file: f, fileName: f.name, slots: SLOTS, clickedId, config: { headers: HEADERS, fileSlots: SLOTS }, tag: { brand: 'A', company: 'Shop_A' }, ...extra });

const FILES = {
  orders: file('a.csv', 'Order Id,SKU,Status,City\nO1,S1,Delivered,Pune\n'),
  returns: file('b.csv', 'Order Id,SKU,Return Type,Refund\nO1,S1,RTO,5\n'),
  delivery: file('c.csv', 'Order Id,SKU,Tracking,Gatepass\nO1,S1,T9,G1\n'),
  pay: file('d.csv', 'Order Id,Transaction Id,Settlement\nO1,N1,100\n'),
};

test('each file goes to its own type, whichever button was clicked', async () => {
  for (const [id, f] of Object.entries(FILES)) {
    for (const clicked of [null, ...SLOTS.map((s) => s.id)]) assert.equal((await sort(f, clicked)).slotId, id, `${id} on ${clicked}`);
  }
});

test('the worker task gives the same answer', async () => {
  const r = await runCalculationTask('sortUpload', { file: FILES.pay, fileName: 'd.csv', slots: SLOTS, clickedId: 'orders', config: { headers: HEADERS, fileSlots: SLOTS }, tag: { brand: 'A', company: 'Shop_A' } });
  assert.equal(r.ok, true);
  assert.equal(r.slotId, 'pay');
});

test('as alike: the clicked button; a type never set up is used only when clicked', async () => {
  const wb = { sheetNames: ['Sheet1'], byTab: { Sheet1: { headerRow: ['Order Id', 'SKU'] } } };
  const twin = { ...ORDERS, id: 'twin' };
  const pick = async (slots, clicked) => (await chooseSlot(slots, clicked, async () => wb)).slot?.id ?? null;
  const some = slot('some', 'Some', ['Order Id', 'SKU']);
  assert.equal(await pick([some, { ...some, id: 'two' }], 'two'), 'two');
  assert.equal(await pick([ORDERS, twin, { id: 'blank' }], 'orders'), null);
  assert.equal(await pick([ORDERS, { id: 'blank' }], 'blank'), 'blank');
});

test('a file that fits nothing is refused with the reason', async () => {
  const why = async (text, extra) => { const r = await sort(file('x.csv', text), 'orders', extra); assert.equal(r.ok, false); return r.why; };
  assert.match(await why('SKU,Product Cost\nS1,100\n'), /SKU Cost button/);
  assert.match(await why('Order Id,Status,City\nO1,Delivered,Pune\n'), /Seller Order Report.*missing: SKU/);
  const others = [{ name: 'Flipkart', slots: [slot('fk', 'Order report', ['Shipment', 'FSN'])] }];
  assert.match(await why('Shipment,FSN\n1,2\n', { others }), /This is a Flipkart file \(Order report\)/);
  assert.match(await why('Foo,Bar\n1,2\n'), /Not one of this marketplace/);
});

test('the same file twice has the same print, a changed one has not', async () => {
  const a = await sort(FILES.pay);
  assert.ok(a.print);
  assert.equal((await sort(file('copy.csv', await FILES.pay.text()))).print, a.print);
  assert.notEqual((await sort(file('d.csv', 'Order Id,Transaction Id,Settlement\nO1,N1,101\n'))).print, a.print);
});

test('added order files first, then each type oldest first', () => {
  const f = (name, slotId, lastDate, modified = 0) => ({ name, slotId, lastDate, modified });
  const list = [f('p2', 'pay', '2026-11-02'), f('r', 'returns', '2026-10-01'), f('o2', 'orders', '2026-10-31', 9), f('p1', 'pay', '2026-10-05'), f('o1', 'orders', '2026-10-31', 3)];
  assert.deepEqual(orderUploads(list, SLOTS).map((x) => x.name), ['o1', 'o2', 'p1', 'p2', 'r']);
});

test('120 mixed files in any order give the same orders as one file of each type', async () => {
  const line = { orders: (n) => `O${n},S${n % 7},Delivered,Pune`, pay: (n) => `O${n},N${n},${n}` };
  const head = { orders: 'Order Id,SKU,Status,City', pay: 'Order Id,Transaction Id,Settlement' };
  const make = (kind, from, to) => file(`${kind}${from}.csv`, [head[kind], ...Array.from({ length: to - from }, (_, i) => line[kind](from + i))].join('\n'));
  const mergeAll = async (files) => {
    const read = [];
    for (const f of files) read.push({ ...(await sort(f, 'returns')), modified: 0 });
    assert.ok(read.every((r) => r.ok));
    const uploads = orderUploads(read, SLOTS).map((r, i) => ({ id: `u${i}`, slotId: r.slotId, mergeKey: r.slotId, rows: r.parts[0].rows }));
    return mergeUploadsAcrossSlots(uploads, HEADERS[0], HEADERS[1], HEADERS)
      .map((r) => [r.orderId || r.meta['Order Id'], r.meta.Status, String(r.meta.Settlement)].join('|')).sort();
  };
  const many = [];
  for (let n = 0; n < 60; n += 1) many.push(make('pay', n * 5, n * 5 + 5), make('orders', n * 5, n * 5 + 5));
  many.reverse();
  assert.equal(many.length, 120);
  const got = await mergeAll(many);
  assert.equal(got.length, 300);
  assert.deepEqual(got, await mergeAll([make('orders', 0, 300), make('pay', 0, 300)]));
});
