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

test('fees, GST, TCS and TDS: a refund is taken off, not added; other formulas and marketplaces stay', async () => {
  const { MYNTRA_TAX_LINES, myntraTaxLine, withMyntraTaxLines } = await import('../lib/profitLoss/myntraRules.js');
  // Real lines' shapes: October's columns (Logistics_Commission) and November's.
  const sale = row('A', 'S1', { Order_Type: 'Forward', customer_paid_amt: '1050', Commission: '236', IGST_TCS: '5', TDS: '1', fixed_fee: '40', Logistics_Commission: '47.2', Tax_Rate: '5', taxable_amount: '1000', Settled_Amount: '760.8' });
  const refund = row('A', 'S1', { Order_Type: 'Reverse', customer_paid_amt: '1050', Commission: '236', CGST_TCS: '2.5', SGST_TCS: '2.5', TDS: '1', delivery_charges: '100', total_convenience_commission: '105', Tax_Rate: '5', taxable_amount: '1000', Settled_Amount: '-913' });
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} is not ${b}`);
  for (const [r, want] of [[sale, { fees: 283.2, feeGst: 43.2, tcs: 5, tds: 1, saleGst: 50 }], [refund, { fees: -131, feeGst: -31, tcs: -5, tds: -1, saleGst: -50 }]]) {
    const line = myntraTaxLine(r);
    for (const k of Object.keys(want)) near(line[k], want[k]);
  }
  const plain = [row('N', '', { Order_Type: 'NOD', Settled_Amount: '-964' }), { ...sale, company: 'Flipkart_A' }];
  assert.equal(withMyntraTaxLines(plain), plain);

  const text = (id, name, column, type = 'text') => ({ ...makeHeader({ name, type }), id, mappedFrom: { sheetHeaders: [column] } });
  const formula = (id, name, f) => ({ ...makeHeader({ name, type: 'formula' }), id, format: 'money', formula: f });
  const my = (f) => `IF(COUNT([Account Name], "Myntra*") > 0, ${f}, 1/0)`;
  const cards = ['Total MP Fees', 'Marketplace GST In', 'TCS In', 'TDS In', 'Selling GST Out', 'Tax Ledger'];
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller_order_id'),
      text('se', 'Myntra_Order Wise Settlement', 'Settled_Amount', 'number'), text('da', 'Myntra_Dispatch Amount', 'customer_paid_amt', 'number'), text('ta', 'Myntra_Taxable Amount', 'taxable_amount', 'number'),
      text('fs', 'Myntra_Forward Shipping Cost', 'no such column', 'number'), formula('sh', 'Myntra_Shipping Cost', my('SUM([Myntra_Forward Shipping Cost])')),
      formula('mp', 'Myntra_Total MP Fees', my('SUM([Myntra_Order Wise Settlement])-SUM([Myntra_Dispatch Amount], [Myntra_Order Wise Settlement], "<>")-[Myntra_TCS In]-[Myntra_TDS In]-[Myntra_Shipping Cost]')),
      formula('gi', 'Myntra_Marketplace GST In', '([Myntra_Total MP Fees]+[Myntra_Shipping Cost])*18/118'),
      formula('tc', 'Myntra_TCS In', my('0-SUM([Myntra_Taxable Amount])*0.005')), formula('td', 'Myntra_TDS In', my('0-SUM([Myntra_Taxable Amount])*0.001')),
      formula('go', 'Myntra_Selling GST Out', my('SUM([Myntra_Dispatch Amount], [Myntra_Taxable Amount], "<>")-SUM([Myntra_Taxable Amount])')),
      formula('tl', 'Myntra_Tax Ledger', '0-[Myntra_TCS In]-[Myntra_TDS In]-[Myntra_Marketplace GST In]-[Myntra_Selling GST Out]'),
    ],
    titleCards: cards.map((n) => ({ id: n, name: n, mainValue: { formula: `[Myntra_${n}]`, format: 'money' } })),
    tabs: [{ id: 't', name: 'T', headerIds: ['tl'], titleCardIds: cards, graphIds: [] }], overviewTabs: [], graphs: [],
  };
  const line = (r, rowId) => ({ ...r, rowId, meta: { ...r.meta, seller_order_id: r.orderId }, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const { resolved } = await runCalculationTask('view', { config, rows: [line(sale, '1'), line(refund, '2')], skuCosts: {}, activeTabId: 't', options: {} });
  const value = (n) => Number(resolved.titleCardValues[n].main.raw);
  // Sold and sent back: only the logistics are left, with their own GST.
  near(value('Total MP Fees'), -152.2);
  near(value('Marketplace GST In'), -12.2);
  for (const n of ['TCS In', 'TDS In', 'Selling GST Out']) near(value(n), 0);
  near(value('Tax Ledger'), 12.2);

  const own = { headers: [formula('tc', 'Myntra_TCS In', 'SUM([X])'), formula('mt', 'Meesho_TCS In', my('0-SUM([Myntra_Taxable Amount])*0.005'))] };
  assert.equal(withMyntraHeaders(own), own);
  assert.equal(withMyntraHeaders(config).headers.filter((h) => Object.values(MYNTRA_TAX_LINES).some((f) => f.id === h.id)).length, 5);
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /refunds are taken off/.test(name)));
});

test('an order of two products takes both product costs and one office expense, once paid', async () => {
  const text = (id, name, column, type = 'text') => ({ ...makeHeader({ name, type }), id, mappedFrom: { sheetHeaders: [column] } });
  const cost = (id, name, fixedKey) => ({ ...makeHeader({ name, type: 'number' }), id, fixedKey });
  const formula = (id, name, f) => ({ ...makeHeader({ name, type: 'formula' }), id, format: 'money', formula: f });
  const sum = (h, ...more) => `SUM([${h}], [Transaction-Id], "<>", [Myntra_Dispatch Amount], "<>0"${more.join('')})`;
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'), text('da', 'Myntra_Dispatch Amount', 'final amount', 'number'),
      cost('pc', 'Product Cost', 'cogs'), cost('oe', 'Office Expense (Per Order)', 'otherExpense'),
      formula('sp', 'Myntra_Sold Product Cost', `IF(COUNT([Account Name], "Myntra*") > 0, ${sum('Product Cost')}-${sum('Product Cost', ', [Myntra_Status], "F", "RTO"')}-${sum('Product Cost', ', [Myntra_Return Type], "Return"')}, 1/0)`),
      formula('de', 'Myntra_Dispatched Office Expense', `IF(COUNT([Account Name], "Myntra*") > 0, ${sum('Office Expense (Per Order)')}-${sum('Office Expense (Per Order)', ', [Myntra_Status], "F"')}, 1/0)`),
    ],
    titleCards: [['cost', 'Sold Product Cost'], ['office', 'Dispatched Office Expense']].map(([id, n]) => ({ id, name: n, mainValue: { formula: `[Myntra_${n}]`, format: 'money' } })),
    tabs: [{ id: 't', name: 'T', headerIds: ['sp', 'de'], titleCardIds: ['cost', 'office'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  let n = 0;
  const line = (id, sku, meta) => ({ ...row(id, sku, { 'seller order id': id, ...meta }), rowId: `r${(n += 1)}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const placed = (id, sku, more = {}) => line(id, sku, { 'order status': 'C', 'final amount': '500', ...more });
  const paid = (id) => line(id, '—', { NEFT_Ref: 'N1' });
  const skuCosts = { S1: { cogs: 100, otherExpense: 10 }, S2: { cogs: 200, otherExpense: 10 } };
  const run = async (rows) => {
    const { resolved } = await runCalculationTask('view', { config, rows, skuCosts, activeTabId: 't', options: {} });
    return ['cost', 'office'].map((c) => Number(resolved.titleCardValues[c].main.raw));
  };
  assert.deepEqual(await run([placed('A', 'S1'), placed('A', 'S2'), paid('A')]), [300, 10]);
  assert.deepEqual(await run([placed('A', 'S1'), placed('A', 'S2')]), [0, 0]); // not paid yet
  assert.deepEqual(await run([placed('A', 'S1', { type: 'RETURN' }), placed('A', 'S2'), paid('A')]), [200, 10]); // one sent back
  assert.deepEqual(await run([placed('A', 'S1', { 'order status': 'F' }), placed('A', 'S2'), paid('A')]), [200, 10]); // one cancelled
  assert.deepEqual(await run([placed('A', 'S1', { 'order status': 'RTO' }), placed('A', 'S2'), paid('A')]), [200, 10]);
  assert.deepEqual(await run([placed('A', 'S1', { NEFT_Ref: 'N1' }), placed('A', 'S1', { NEFT_Ref: 'N2' })]), [100, 10]); // one product, two payments
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /2 or more products/.test(name)));
});

test('only delivered items have a product cost: not cancelled, RTO, returned, or still on the way', async () => {
  const { withMyntraDeliveredCosts, myntraItemReader } = await import('../lib/profitLoss/myntraRules.js');
  const line = (id, status, more = {}, sku = 'S1', company = 'Myntra_A') => ({ ...row(id, sku, { status, ...more }, company), skuCost: { cogs: 100, costGst: 5, finalCost: 105, otherExpense: 10 } });
  const rows = [
    line('OK', 'C'), line('CANCEL', 'F'), line('RTO', 'RTO'), line('RET', 'C', { type: 'RETURN' }), line('LOST', 'F', { 'lost date': '2026-10-09' }),
    line('WAY', 'SH'), line('WAYPAID', 'SH', { txn: 'N1' }),
    line('TWO', 'C'), line('TWO', 'C', { type: 'Return' }, 'S2'),
    line('CANCEL', 'F', {}, 'S1', 'Flipkart_A'),
  ];
  const readers = {
    orderIdOf: (r) => r.orderId, statusOf: (r) => r.meta.status, returnTypeOf: (r) => r.meta.type, txnOf: (r) => r.meta.txn,
    itemOf: myntraItemReader(rows, (r) => r.orderId),
  };
  const out = withMyntraDeliveredCosts(rows, readers);
  assert.deepEqual(out.filter((r) => r.skuCost.cogs === 100).map((r) => `${r.company} ${r.orderId} ${r.sku}`),
    ['Myntra_A OK S1', 'Myntra_A LOST S1', 'Myntra_A WAYPAID S1', 'Myntra_A TWO S1', 'Flipkart_A CANCEL S1']);
  const cancelled = out[1];
  assert.deepEqual(cancelled.skuCost, { otherExpense: 10 }, 'office expense stays');
  assert.equal(rows[1].skuCost.cogs, 100, 'the rows given are not changed');
  const fine = [rows[0]];
  assert.equal(withMyntraDeliveredCosts(fine, readers), fine);
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /delivered items only/.test(name)));
});

test('Tax Ledger is not part of Myntra’s P&L; its own header, and other marketplaces, stay', () => {
  const f = (name, formula) => ({ id: name, name, type: 'formula', formula });
  const config = { headers: [
    f('Myntra_Order Wise P&L', '[Myntra_P&L Before Tax] + [Myntra_Tax Ledger]'),
    f('Myntra_Tax Ledger', '0-[Myntra_TCS In]'),
    f('Meesho_Order Wise P&L', '[Meesho_P&L Before Tax]+[Meesho_Tax Ledger]'),
  ] };
  assert.deepEqual(withMyntraHeaders(config).headers.map((h) => h.formula), ['[Myntra_P&L Before Tax]', '0-[Myntra_TCS In]', '[Meesho_P&L Before Tax]+[Meesho_Tax Ledger]']);
  const own = { headers: [f('Myntra_Order Wise P&L', '[Myntra_P&L Before Tax]-5')] };
  assert.equal(withMyntraHeaders(own), own, 'a formula changed in Template Settings is used as it is');
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /Tax Ledger is not counted/.test(name)));
});

test('picked dates count only orders placed in them; Banking goes by the payment date', async () => {
  const { withMyntraOrderDates } = await import('../lib/profitLoss/myntraRules.js');
  const text = (id, name, column, type = 'text') => ({ ...makeHeader({ name, type }), id, mappedFrom: { sheetHeaders: [column] } });
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text('se', 'Settled', 'Settled_Amount', 'number'),
      text('dur', 'Transaction Durations', 'no such column'),
    ],
    titleCards: [{ id: 'sum', name: 'S', mainValue: { formula: 'SUM([Settled])', format: 'money' } }],
    tabs: [{ id: 't', name: 'T', headerIds: ['se'], titleCardIds: ['sum'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  let n = 0;
  const line = (id, orderDate, settlementDate, amount, company = 'Myntra_A') => ({ ...row(id, amount ? '—' : 'S1', { 'seller order id': id, Settled_Amount: amount }, company), rowId: `r${(n += 1)}`, orderDate, settlementDate, fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const rows = [
    line('OCT', '2026-10-30', null, ''), line('OCT', null, '2026-11-20', '100'), // October's order, paid in November, on a row of its own
    line('SEP', null, '2026-10-05', '1000'), // in no Seller Orders Report
    line('', null, '2026-10-06', '7'), // no Order-Id: as before
    line('SEP', null, '2026-10-05', '20', 'Flipkart_A'), // another marketplace: as before
  ];
  const run = async (options) => Number((await runCalculationTask('view', { config, rows, skuCosts: {}, activeTabId: 't', options })).resolved.titleCardValues.sum.main.raw);
  const october = { dateFrom: '2026-10-01', dateTo: '2026-10-31' };
  assert.equal(await run({ ...october, dateBasis: 'settlement' }), 127);
  assert.equal(await run({ ...october, dateBasis: 'order' }), 127);
  assert.equal(await run({ dateFrom: '2026-11-01', dateTo: '2026-11-30' }), 0);
  assert.equal(await run({ ...october, dateBasis: 'payment' }), 1027, 'Banking: the day it was paid');
  assert.equal(await run({}), 1127, 'no dates picked: every payment');
  const fine = [rows[0]];
  assert.equal(withMyntraOrderDates(fine, { orderIdOf: (r) => r.orderId }), fine);
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /placed in the dates you pick/.test(name)));
});

test('two products, one sent back: each has its own payment, cost and Dispatch Amount; P&L adds up', async () => {
  const text = (id, name, column, type = 'text') => ({ ...makeHeader({ name, type }), id, mappedFrom: { sheetHeaders: [column] } });
  const formula = (id, name, f) => ({ ...makeHeader({ name, type: 'formula' }), id, format: 'money', formula: `IF(COUNT([Account Name], "Myntra*") > 0, ${f}, 1/0)` });
  const cost = (more = '') => `SUM([Product Cost], [Transaction-Id], "<>", [Myntra_Dispatch Amount], "<>0"${more})`;
  const config = {
    headers: [
      { ...makeHeader({ name: 'Account Name', type: 'text' }), id: 'acc', fixedKey: 'accountName' },
      text(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'seller order id'), text(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'NEFT_Ref'),
      text('st', 'Myntra_Status', 'order status'), text('rt', 'Myntra_Return Type', 'type'), text('se', 'Myntra_Order Wise Settlement', 'Settled_Amount', 'number'),
      { ...text('da', 'Myntra_Dispatch Amount', 'final amount', 'number'), mappedFrom: { sheetHeaders: ['final amount', 'customer_paid_amt'] } },
      { ...makeHeader({ name: 'Product Cost', type: 'number' }), id: 'pc', fixedKey: 'cogs' },
      formula('sp', 'Myntra_Sold Product Cost', `${cost()}-${cost(', [Myntra_Status], "F", "RTO"')}-${cost(', [Myntra_Return Type], "Return"')}`),
      { ...formula('pl', 'Myntra_P&L Before EXP', ''), formula: 'IF(COUNT([Myntra_Order Wise Settlement]) > 0, SUM([Myntra_Order Wise Settlement])-[Myntra_Sold Product Cost], 1/0)' },
      formula('ra', 'Myntra_Return Amount', '0-SUM([Myntra_Dispatch Amount], [Myntra_Return Type], "Return")'),
      formula('cr', 'Myntra_Customer Return', 'COUNTUNIQUE([Order-Id], [Myntra_Return Type], "Return")'),
    ],
    titleCards: [['pl', '[Myntra_P&L Before EXP]'], ['sp', '[Myntra_Sold Product Cost]'], ['da', 'SUM([Myntra_Dispatch Amount])'], ['ra', '[Myntra_Return Amount]'], ['cr', '[Myntra_Customer Return]']]
      .map(([id, f]) => ({ id, name: id, mainValue: { formula: f, format: 'money' } })),
    tabs: [{ id: 't', name: 'T', headerIds: ['pl'], titleCardIds: ['pl', 'sp', 'da', 'ra', 'cr'], graphIds: [] }], overviewTabs: [], graphs: [],
  };
  let n = 0;
  const line = (sku, meta, id = 'A') => ({ ...row(id, sku, { 'seller order id': id, ...meta }), rowId: `r${(n += 1)}`, orderDate: '2026-10-05', fees: {}, taxes: {}, qty: 1, status: 'delivered' });
  const back = { type: 'Return', seller_sku_code: 'S2', order_line_id: 'L2' }; // S2's return — joined to every line, as the merge does
  const rows = [
    line('S1', { 'order line id': 'L1', 'order status': 'C', 'final amount': '500', ...back }),
    line('S2', { 'order line id': 'L2', 'order status': 'C', 'final amount': '600', ...back }),
    line('S2', { ...back, order_line_id: 'L1', NEFT_Ref: 'N1', Settled_Amount: '400', customer_paid_amt: '500', Order_Type: 'Forward' }),
    line('S2', { ...back, NEFT_Ref: 'N1', Settled_Amount: '450', customer_paid_amt: '600', Order_Type: 'Forward' }),
    line('S2', { ...back, NEFT_Ref: 'N2', Settled_Amount: '-520', customer_paid_amt: '600', Order_Type: 'Reverse' }),
    line('S3', { 'order line id': 'L3', 'order status': 'F', 'final amount': '900' }, 'CANCELLED'),
  ];
  const { resolved } = await runCalculationTask('view', { config, rows, skuCosts: { S1: { cogs: 100 }, S2: { cogs: 200 }, S3: { cogs: 300 } }, activeTabId: 't', options: {} });
  const value = (id) => Number(resolved.titleCardValues[id].main.raw);
  assert.deepEqual(['sp', 'pl', 'da', 'ra', 'cr'].map(value), [100, 230, 1100, -600, 1]);
  assert.equal(resolved.tableRows.reduce((sum, r) => sum + (Number(r.cells.pl.raw) || 0), 0), 230, 'the table adds up to the card');
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /each by itself/.test(name)));
  assert.ok(FILTER_RULES.myntra.rules.some(([name]) => /Net Sales/.test(name)));
});
