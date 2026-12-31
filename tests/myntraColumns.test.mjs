import test from 'node:test';
import assert from 'node:assert/strict';
import { matchSlotHeaders } from '../lib/sheet/matchSlotHeaders.js';
import { withMyntraColumnNames } from '../lib/profitLoss/myntraColumns.js';
import { effectiveConfig, readingConfig } from '../lib/profitLoss/effectiveConfig.js';
import { readHeaderFromRow } from '../lib/profitLoss/resolveTemplate.js';
import { sortUpload } from '../lib/profitLoss/sortUpload.js';
import { FILTER_RULES } from '../lib/profitLoss/rulesInfo.js';

const BASE = ['seller_order_id', 'NEFT_Ref', 'Settled_Amount'];
const OLD = [...BASE, 'Shipping_Fee', 'Logistics_Commission'];
const NEW = [...BASE, 'delivery_charges', 'convenience_fee', 'total_convenience_commission'];
const HEADERS = [
  { id: 'hdr_order_id', name: 'Order-Id', type: 'text' }, { id: 'neft', name: 'Neft', type: 'text' }, { id: 'set', name: 'Settled', type: 'number' },
  { id: 'fwd', name: 'Forward', type: 'number' }, { id: 'ret', name: 'Return', type: 'number' },
];
const map = (pairs) => pairs.map(([headerId, sheetHeader]) => ({ sheet: 'Sheet1', headerId, sheetHeader }));
const KEYS = [['hdr_order_id', 'seller_order_id'], ['neft', 'NEFT_Ref'], ['set', 'Settled_Amount']];
const slotOf = (extra, headers = NEW) => ({ id: 'pay', label: 'Settlement Report', sheets: [{ name: 'Sheet1', headers }], mappings: map([...KEYS, ...extra]) });
const check = (slot, headerRow) => matchSlotHeaders(slot, headerRow, { wb: { sheetNames: ['Sheet1'], byTab: { Sheet1: { headerRow } } } });
const configs = (slot, name = 'Myntra') => {
  const mp = { id: 'mp', name, config: { marketplace: { name }, fileSlots: [slot] } };
  const write = effectiveConfig({ headers: HEADERS }, mp.config, null, 'mp');
  return { write, read: readingConfig(write, { headers: HEADERS }, [mp]) };
};
const upload = async (slot, columns, value, name = 'Myntra') => {
  const text = `${columns.join(',')}\n${columns.map((c) => value[c] ?? '').join(',')}\n`;
  const { write, read } = configs(slot, name);
  const res = await sortUpload({ file: new File([text], 'p.csv'), fileName: 'p.csv', slots: [slot], config: write, tag: { brand: 'A', company: `${name}_A` } });
  return { res, read, write };
};
const LINE = { seller_order_id: 'O1', NEFT_Ref: 'N1', Settled_Amount: '500' };

test('old and new Payment files both pass, whichever name is mapped', () => {
  for (const column of ['delivery_charges', 'Shipping_Fee', 'convenience_fee', 'Logistics_Commission']) {
    const slot = slotOf([['fwd', column]], [...new Set([...OLD, ...NEW])]);
    if (column !== 'convenience_fee') assert.equal(check(slot, NEW).ok, true, column);
    assert.equal(check(slot, OLD).ok, true, column);
  }
  assert.deepEqual(check(slotOf([['fwd', 'delivery_charges']]), BASE).missing, ['delivery_charges']); // neither name
  assert.deepEqual(check(slotOf([['fwd', 'delivery_charges']]), OLD.filter((c) => c !== 'Settled_Amount')).missing, ['Settled_Amount', 'delivery_charges']);
});

test('one mapping reads the charge from both kinds of file', async () => {
  const slot = slotOf([['fwd', 'delivery_charges']]);
  for (const [columns, name] of [[OLD, 'Shipping_Fee'], [NEW, 'delivery_charges']]) {
    const { res, read, write } = await upload(slot, columns, { ...LINE, [name]: '182' });
    assert.equal(res.ok, true);
    const row = res.parts[0].rows[0];
    for (const config of [read, write]) assert.equal(String(readHeaderFromRow(config.headers.find((h) => h.id === 'fwd'), row)), '182', name);
  }
});

test('both names mapped: each reads its own column only', async () => {
  const both = [['fwd', 'Shipping_Fee'], ['ret', 'delivery_charges']];
  assert.equal(withMyntraColumnNames(map(both)).length, 2);
  const { res, read } = await upload(slotOf(both), OLD, { ...LINE, Shipping_Fee: '182' });
  const value = (id) => readHeaderFromRow(read.headers.find((h) => h.id === id), res.parts[0].rows[0]) ?? '';
  assert.equal(String(value('fwd')), '182');
  assert.equal(String(value('ret')), '');
});

test('other marketplaces are read as before', () => {
  const columns = (name) => configs(slotOf([['fwd', 'delivery_charges']]), name).write.headers.find((h) => h.id === 'fwd').mappedFrom.sheetHeaders;
  assert.deepEqual(columns('Flipkart'), ['delivery_charges']);
  assert.deepEqual(columns('Myntra'), ['delivery_charges', 'Shipping_Fee']);
});

test('a file of NOD lines only is added: each line kept, with no order', async () => {
  const slot = slotOf([]);
  const file = () => new File([`${NEW.join(',')}\n,N1,-7002,,,\n,N2,-964.5,,,\n`], 'e.csv');
  const read = () => sortUpload({ file: file(), fileName: 'e.csv', slots: [slot], config: configs(slot).write });
  const [a, b] = [await read(), await read()];
  assert.equal(a.note, null);
  const ids = (r) => r.parts[0].rows.map((x) => x.orderId);
  assert.equal(new Set(ids(a)).size, 2);
  assert.ok(ids(a).every((id) => id.startsWith('NONORDER:')));
  assert.deepEqual(ids(a), ids(b)); // the same lines again: the same ids
  assert.ok(FILTER_RULES.myntra.rules.some(([n]) => /before and after November/.test(n)));
});
