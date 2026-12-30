import test from 'node:test';
import assert from 'node:assert/strict';
import { isMyntraRow, myntraUploadRows } from '../lib/profitLoss/myntraRules.js';
import { mergeUploadsAcrossSlots } from '../lib/profitLoss/mergeRows.js';
import { autoSize } from '../lib/profitLoss/rowIdentity.js';
import { FILTER_RULES, tabRules } from '../lib/profitLoss/rulesInfo.js';

const row = (orderId, sku, meta = {}, company = 'Myntra_A') => ({ orderId, sku, company, platform: 'myntra', meta });

test('Upload tab: Myntra rows with no Size are left out, other marketplaces stay', () => {
  const rows = [row('1', 'S1', { size: 'L' }), row('2', 'S1'), row('3', ''), row('4', 'S2', {}, 'Flipkart_A'), row('5', 'S3', {}, 'Meesho_A')];
  assert.deepEqual(myntraUploadRows(rows, { sizeOf: autoSize }).map((r) => r.orderId), ['1', '4', '5']);
  const all = [rows[0], rows[3]];
  assert.equal(myntraUploadRows(all, { sizeOf: autoSize }), all);
  assert.equal(myntraUploadRows(rows), rows);
  assert.equal(isMyntraRow({ platform: 'Myntra' }), true);
  assert.equal(isMyntraRow({ company: 'Meesho_A', platform: 'myntra' }), false);
});

test('a return joined with its order keeps its line; one from an earlier month makes none', () => {
  const merged = mergeUploadsAcrossSlots([
    { slotId: 'orders', rows: [row('A', 'S1', { size: 'S', 'order status': 'C' })] },
    { slotId: 'returns', rows: [row('A', 'S1', { type: 'RETURN' }), row('OLD', 'S9', { type: 'RETURN' })] },
  ]);
  assert.deepEqual(myntraUploadRows(merged, { sizeOf: autoSize }).map((r) => [r.sku, autoSize(r)]), [['S1', 'S']]);
});

test('the rule is on the Rules page and on the Upload tab’s rules', () => {
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /Seller Orders Report only/.test(name)));
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /by the whole order/.test(name)));
  const rules = tabRules({ id: 't', name: 'Upload File & Cost Sheet' }, { headers: [], tabs: [], overviewTabs: [] });
  assert.ok(rules.some(([name]) => name === 'Myntra SKU lines'));
});

// Rule 2: Unsettled by the whole order — through the dashboard's own calculation.
const { runCalculationTask } = await import('../lib/profitLoss/calculationTasks.js');
const { withMyntraHeaders, withMyntraPaidOrders, MYNTRA_PAID_FLAG } = await import('../lib/profitLoss/myntraRules.js');
const { makeHeader, RESERVED_HEADER_IDS } = await import('../data/templateSchema.js');
const UNSETTLED = 'IF(COUNT([Account Name], "Myntra*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "C", [Myntra_Return Type], "="), 1/0)';

test('an order paid on another row is not unsettled; an unpaid one is; accounts apart', async () => {
  const text = (id, name, column) => ({ ...makeHeader({ name, type: 'text' }), id, mappedFrom: { sheetHeaders: [column] } });
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'),
      { ...makeHeader({ name: 'Myntra_Unsettled Order', type: 'formula' }), id: 'uo', format: 'int', formula: UNSETTLED },
    ],
    titleCards: [{ id: 'card', name: 'Unsettled', mainValue: { formula: '[Myntra_Unsettled Order]', format: 'int' } }],
    tabs: [{ id: 't', name: 'T', headerIds: ['uo'], titleCardIds: ['card'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const line = (id, meta, company = 'Myntra_A') => ({ ...row(id, 'S1', { 'seller order id': id, ...meta }, company), rowId: `${company}${id}${meta.NEFT_Ref || ''}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const rows = [
    line('PAID', { 'order status': 'C' }), line('PAID', { NEFT_Ref: 'N1' }), // its payment is a row of its own
    line('OPEN', { 'order status': 'C' }), line('CANCELLED', { 'order status': 'F' }),
    line('PAID', { 'order status': 'C' }, 'Myntra_B'), // the same id in another account, not paid there
  ];
  const { resolved } = await runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 't', options: {} });
  // Line by line: only OPEN, and PAID in the account it is not paid in.
  const lines = resolved.tableRows.filter((r) => r.cells.uo.raw === 1).map((r) => `${r.company} ${r.cells[RESERVED_HEADER_IDS.orderId].raw}`);
  assert.deepEqual(lines.sort(), ['Myntra_A OPEN', 'Myntra_B PAID']);
  assert.equal(Number(resolved.titleCardValues.card.main.raw), 2);
});

test('“every status but F” is read as delivered with no return; an order with two items counts once, its amount in full', async () => {
  const text = (id, name, column) => ({ ...makeHeader({ name, type: 'text' }), id, mappedFrom: { sheetHeaders: [column] } });
  const formula = (id, name, f) => ({ ...makeHeader({ name, type: 'formula' }), id, format: 'int', formula: f });
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'),
      { ...makeHeader({ name: 'Myntra_Dispatch Amount', type: 'number' }), id: 'da', mappedFrom: { sheetHeaders: ['final amount'] } },
      formula('uo', 'Myntra_Unsettled Order', 'IF(COUNT([Account Name], "Myntra*") > 0, COUNTUNIQUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "<>F"), 1/0)'),
      formula('ua', 'Myntra_Unsettled Amount', 'IF(COUNT([Account Name], "Myntra*") > 0, SUM([Myntra_Dispatch Amount], [Transaction-Id], "=", [Myntra_Status], "<>F"), 1/0)'),
    ],
    titleCards: ['uo', 'ua'].map((id) => ({ id, name: id, mainValue: { formula: id === 'uo' ? '[Myntra_Unsettled Order]' : '[Myntra_Unsettled Amount]', format: 'int' } })),
    tabs: [{ id: 't', name: 'T', headerIds: ['uo', 'ua'], titleCardIds: ['uo', 'ua'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const line = (id, sku, meta) => ({ ...row(id, sku, { 'seller order id': id, 'final amount': '100', ...meta }), rowId: `${id}${sku}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: '' });
  const rows = [
    line('ONE', 'S1', { 'order status': 'C' }),
    line('TWO', 'S1', { 'order status': 'F' }), line('TWO', 'S2', { 'order status': 'C' }), line('TWO', 'S3', { 'order status': 'C' }),
    line('RTO', 'S1', { 'order status': 'RTO' }), line('BACK', 'S1', { 'order status': 'C', type: 'Return' }),
    line('PAID', 'S1', { 'order status': 'C', NEFT_Ref: 'N1' }), line('ONLYRETURN', 'S1', { type: 'RTO' }),
  ];
  const { resolved } = await runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 't', options: {} });
  assert.equal(Number(resolved.titleCardValues.uo.main.raw), 2);
  assert.equal(Number(resolved.titleCardValues.ua.main.raw), 300);
  assert.equal(resolved.tableRows.reduce((a, r) => a + (Number(r.cells.uo.raw) || 0), 0), 2, 'the table adds up to the card');
});

test('only Myntra’s Unsettled headers change, and nothing is added twice', () => {
  const cfg = { headers: [{ id: 'a', name: 'Myntra_Unsettled Order', formula: UNSETTLED }, { id: 'b', name: 'Flipkart_Unsettled Order', formula: UNSETTLED }] };
  const out = withMyntraHeaders(cfg);
  assert.match(out.headers[0].formula, /\[Transaction-Id\], "=", \[Myntra Paid Order\], "=", \[Myntra Same Order\], "=", \[Myntra_Status\], "C"/);
  assert.equal(out.headers[1].formula, UNSETTLED);
  assert.equal(out.headers.filter((h) => h.id === MYNTRA_PAID_FLAG.id).length, 1);
  assert.equal(withMyntraHeaders(out), out);
  const pending = withMyntraHeaders({ headers: [{ id: 'p', name: 'Myntra_Pending Order Id', formula: 'VALUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "<>F", [Account Name], "Myntra*")' }] });
  assert.equal(pending.headers[0].formula, 'VALUE([Order-Id], [Transaction-Id], "=", [Myntra Paid Order], "=", [Myntra_Status], "C", [Myntra_Return Type], "=", [Account Name], "Myntra*")');
  const other = [row('1', 'S', {}, 'Flipkart_A')];
  assert.equal(withMyntraPaidOrders(other, { orderIdOf: (r) => r.orderId, txnOf: () => 'N' }), other);
});

test('Exchange and Lost are read from Myntra’s own columns, once per order; Net Order takes nothing off twice', async () => {
  const text = (id, name, column) => ({ ...makeHeader({ name, type: 'text' }), id, mappedFrom: { sheetHeaders: [column] } });
  const only = (f) => `IF(COUNT([Account Name], "Myntra*") > 0, ${f}, 1/0)`;
  const formulas = {
    'Myntra_Exchange': only('COUNTUNIQUE([Order-Id], [Myntra_Return Type], "*exchange*")'),
    'Myntra_Lost': only('COUNTUNIQUE([Order-Id], [Myntra_Status], "Lost")'),
    'Myntra_Customer Return': only('COUNTUNIQUE([Order-Id], [Myntra_Return Type], "Return")'),
    'Myntra_Delivered': only('COUNTUNIQUE([Order-Id], [Myntra_Status], "C")'),
    'Myntra_Net Order': '[Myntra_Delivered]-[Myntra_Customer Return]-[Myntra_Exchange]-[Myntra_Lost]',
  };
  const names = Object.keys(formulas);
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'),
      ...names.map((name) => ({ ...makeHeader({ name, type: 'formula' }), id: name, format: 'int', formula: formulas[name] })),
    ],
    titleCards: names.map((name) => ({ id: name, name, mainValue: { formula: `[${name}]`, format: 'int' } })),
    tabs: [{ id: 't', name: 'T', headerIds: names, titleCardIds: names, graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const line = (id, sku, meta, company = 'Myntra_A') => ({ ...row(id, sku, { 'seller order id': id, ...meta }, company), rowId: `${company}${id}${sku}${meta.NEFT_Ref || ''}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: '' });
  const rows = [
    line('PAYEX', 'S1', { 'order status': 'C', NEFT_Ref: 'N1', comments: 'packet_delivered' }), line('PAYEX', 'S1', { NEFT_Ref: 'N2', comments: 'exchange' }),
    line('RETEX', 'S1', { 'order status': 'C', type: 'Return', exchange_id: '100' }), // also a Customer Return
    line('TWO', 'S1', { 'order status': 'C', comments: 'exchange' }), line('TWO', 'S2', { 'order status': 'C', comments: 'exchange' }),
    line('LOST', 'S1', { 'order status': 'C', 'lost date': '2026-10-20' }), line('LOSTRTO', 'S1', { 'order status': 'RTO', 'lost date': '2026-10-20' }),
    line('PLAIN', 'S1', { 'order status': 'C', exchange_id: '' }),
    line('OLD', 'S1', { NEFT_Ref: 'N3', comments: 'exchange' }), // its Orders Report isn't uploaded
  ];
  const { resolved } = await runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 't', options: {} });
  const card = (name) => Number(resolved.titleCardValues[name].main.raw);
  assert.equal(card('Myntra_Exchange'), 3);
  assert.equal(card('Myntra_Lost'), 2);
  // Off: PAYEX, TWO, LOST — RETEX is off as a Customer Return, LOSTRTO is not Delivered.
  assert.equal(card('Myntra_Net Order'), card('Myntra_Delivered') - card('Myntra_Customer Return') - 3);
  for (const name of ['Myntra_Exchange', 'Myntra_Lost', 'Myntra_Net Order']) {
    assert.equal(resolved.tableRows.reduce((a, r) => a + (Number(r.cells[name].raw) || 0), 0), card(name), `${name}: the table adds up to the card`);
  }
  const own = { headers: [{ id: 'x', name: 'Myntra_Exchange', formula: '5' }, { id: 'f', name: 'Flipkart_Exchange', formula: formulas.Myntra_Exchange }] };
  assert.equal(withMyntraHeaders(own), own, 'another formula, or another marketplace, is left alone');
  for (const name of ['Exchange', 'Lost', 'Net Order']) assert.ok(FILTER_RULES.myntra.rules.some(([n]) => n === name));
});

test('Shipping Cost: the return charge with GST, old and new column names, as a minus; no forward cost beside it', async () => {
  const { myntraReturnShipping, myntraShippingSetup, withMyntraShipping } = await import('../lib/profitLoss/myntraRules.js');
  const paid = (id, meta, company) => row(id, 'S1', { 'seller order id': id, Settled_Amount: '-500', ...meta }, company);
  assert.equal(myntraReturnShipping(paid('A', { Shipping_Fee: '100', Logistics_Commission: '118' })), 118);
  assert.equal(myntraReturnShipping(paid('A', { delivery_charges: '182.0', total_convenience_commission: '191.1' })), 191.1);
  assert.equal(myntraReturnShipping(paid('A', { delivery_charges: '100', fixed_fee: '100', total_convenience_commission: '236' })), 118, 'only its share of the fees');
  assert.equal(myntraReturnShipping(paid('A', { delivery_charges: '0', fixed_fee: '30', total_convenience_commission: '35.4' })), 0);
  assert.equal(myntraReturnShipping(paid('A', { delivery_charges: '182', total_convenience_commission: '191.1', Settled_Amount: '' })), 0, 'a copy on another item');

  const headers = [
    { ...makeHeader({ name: 'Myntra_Forward Shipping Cost', type: 'number' }), id: 'fw' },
    { ...makeHeader({ name: 'Myntra_Return Shipping Cost', type: 'number' }), id: 'rv' },
  ];
  const setup = myntraShippingSetup(headers);
  assert.deepEqual(setup, { returnId: 'rv', forwardId: 'fw' });
  assert.equal(myntraShippingSetup([headers[0], { ...headers[1], mappedFrom: { sheetHeaders: ['delivery_charges'] } }]), null, 'mapped in Template Settings: left alone');
  const rows = [
    paid('A', {}), paid('A', { delivery_charges: '182', total_convenience_commission: '191.1' }), paid('B', {}),
    paid('A', { delivery_charges: '182', total_convenience_commission: '191.1' }, 'Flipkart_A'),
  ];
  const out = withMyntraShipping(rows, setup, { orderIdOf: (r) => r.orderId });
  assert.deepEqual(out[0].fixedValues, { fw: '' });
  assert.deepEqual(out[1].fixedValues, { rv: -191.1, fw: '' });
  assert.equal(out[2], rows[2]);
  assert.equal(out[3], rows[3]);

  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      { ...makeHeader({ name: 'Order-Id', type: 'text' }), id: RESERVED_HEADER_IDS.orderId, mappedFrom: { sheetHeaders: ['seller order id'] } },
      { ...headers[0], mappedFrom: { sheetHeaders: ['fwd'] } }, headers[1],
      { ...makeHeader({ name: 'Myntra_Shipping Cost', type: 'formula' }), id: 'sc', formula: 'SUM([Myntra_Forward Shipping Cost])+SUM([Myntra_Return Shipping Cost])' },
    ],
    titleCards: [{ id: 'c', name: 'c', mainValue: { formula: '[Myntra_Shipping Cost]', format: 'money' } }],
    tabs: [{ id: 't', name: 'T', headerIds: ['sc'], titleCardIds: ['c'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const full = [
    paid('A', { fwd: '-40' }), paid('A', { delivery_charges: '182', total_convenience_commission: '191.1' }), paid('B', { fwd: '-40' }),
  ].map((r, i) => ({ ...r, rowId: `r${i}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: '' }));
  const { resolved } = await runCalculationTask('view', { config, rows: full, skuCosts: {}, activeTabId: 't', options: {} });
  assert.equal(Math.round(Number(resolved.titleCardValues.c.main.raw) * 100) / 100, -231.1, 'A: return only; B: its forward');
  assert.ok(FILTER_RULES.myntra.rules.some(([n]) => /^Shipping Cost/.test(n)));
});
