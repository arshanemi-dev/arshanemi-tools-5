import test from 'node:test';
import assert from 'node:assert/strict';
import { ingestWorkbook } from '../lib/profitLoss/ingest.js';
import { effectiveConfig, readingConfig } from '../lib/profitLoss/effectiveConfig.js';
import { runCalculationTask } from '../lib/profitLoss/calculationTasks.js';
import { FILTER_RULES } from '../lib/profitLoss/rulesInfo.js';

// Myntra Rule 13: a Payment file line with no order number (NOD).
const COLUMNS = ['seller_order_id', 'NEFT_Ref', 'Payment_Date', 'Order_Type', 'Settled_Amount', 'NOD_Comment'];
const link = (headerId) => ({ marketplaceLink: { headerId, marketplaceId: 'mp' } });
const my = (f) => `IF(COUNT([Account Name], "Myntra*") > 0, ${f}, 1/0)`;
const HEADERS = [
  { id: 'hdr_order_id', name: 'Order-Id', type: 'text' },
  { id: 'hdr_transaction_id', name: 'Transaction-Id', type: 'text' },
  { id: 'acc', name: 'Account Name', type: 'text', fixedKey: 'accountName' },
  { id: 'date', name: 'Transaction Date', type: 'date' },
  { id: 'ows', name: 'Order Wise Settlement', type: 'number', format: 'money', fromHeaders: ['mows'] },
  { id: 'mows', name: 'Myntra_Order Wise Settlement', type: 'number', format: 'money', ...link('ows') },
  { id: 'bank', name: 'Myntra_Bank/NEFT Settlement', type: 'formula', format: 'money', formula: my('SUM([Myntra_Order Wise Settlement])') },
  { id: 'neft', name: 'NEFT Wise Deductions', type: 'number', format: 'money' },
  { id: 'ded', name: 'Deduction Id', type: 'text' },
];
const slot = {
  id: 'pay', label: 'Settlement Report', sheets: [{ name: 'Sheet1', headers: COLUMNS }],
  mappings: [['hdr_order_id', 'seller_order_id'], ['hdr_transaction_id', 'NEFT_Ref'], ['date', 'Payment_Date'], ['mows', 'Settled_Amount']].map(([headerId, sheetHeader]) => ({ sheet: 'Sheet1', headerId, sheetHeader })),
};
const mp = { id: 'mp', name: 'Myntra', config: { marketplace: { name: 'Myntra' }, fileSlots: [slot] } };
const write = effectiveConfig({ headers: HEADERS }, mp.config, null, 'mp');
const config = readingConfig(write, { headers: HEADERS }, [mp]);
const line = (...v) => Object.fromEntries(COLUMNS.map((c, i) => [c, v[i] ?? '']));
const LINES = [
  line('O1', 'N1', '2026-10-10', 'Forward', '500'),
  line('', 'N1', '2026-10-10', 'NOD', '-120', 'M1KAIN'),
  line('', 'N2', '2026-11-05', 'NOD', '20.5', 'SplitNOD'),
];
const rowsOf = (lines, s = slot) => {
  const wb = { sheetNames: ['Sheet1'], byTab: { Sheet1: { headerRow: Object.keys(lines[0]), rows: lines } } };
  return ingestWorkbook(wb, { slotDef: s, config: write, tag: { brand: 'A', company: 'Myntra_A' }, fileName: 'p.csv' }).parts[0].rows;
};
const CARDS = ['Order Wise Settlement', 'NEFT Wise Deductions', 'Myntra_Bank/NEFT Settlement', 'Order-Id'];
const formulaOf = (name) => (name === 'Order-Id' ? 'COUNTUNIQUE([Order-Id])' : name.startsWith('Myntra_') ? `[${name}]` : `SUM([${name}])`);
const viewConfig = { ...config, titleCards: CARDS.map((name) => ({ id: name, name, mainValue: { type: 'formula', format: 'money', formula: formulaOf(name) } })) };
const totals = async (rows, options = {}) => {
  const { resolved } = await runCalculationTask('view', { config: viewConfig, rows, skuCosts: {}, activeTabId: null, parts: { titleCards: CARDS, graphs: [] }, options });
  return Object.fromEntries(CARDS.map((name) => [name, (resolved.titleCardValues[name].main ?? resolved.titleCardValues[name]).raw]));
};

test('the money is in NEFT Wise Deductions and Bank/NEFT Settlement, never in Order Wise Settlement', async () => {
  const rows = rowsOf(LINES);
  assert.equal(rows.length, 3);
  const t = await totals(rows);
  assert.equal(t['Order Wise Settlement'], 500);
  assert.equal(t['NEFT Wise Deductions'], -99.5);
  assert.equal(t['Myntra_Bank/NEFT Settlement'], 400.5);
  assert.equal(t['Order-Id'], 1); // not counted as orders
});

test('in a date range it goes by the day it was paid', async () => {
  const rows = rowsOf(LINES);
  for (const dateBasis of ['settlement', 'order', 'payment']) {
    assert.equal((await totals(rows, { dateFrom: '2026-10-01', dateTo: '2026-10-31', dateBasis }))['NEFT Wise Deductions'], -120, dateBasis);
    assert.equal((await totals(rows, { dateFrom: '2026-11-01', dateTo: '2026-11-30', dateBasis }))['NEFT Wise Deductions'], 20.5, dateBasis);
  }
});

test('the same file again adds nothing', async () => {
  const uploads = ['a', 'b'].map((id) => ({ id, slotId: 'pay', rows: rowsOf(LINES) }));
  const flat = uploads.flatMap((u) => u.rows);
  const merged = (await runCalculationTask('merge', { uploads, orderIdHeader: config.headers[0], transactionIdHeader: config.headers[1], headers: config.headers })).map((r) => (typeof r === 'number' ? flat[r] : r));
  assert.equal(merged.length, 3);
  assert.equal((await totals(merged))['NEFT Wise Deductions'], -99.5);
});

test('lines with no amount and other files are left as before; the rule is on the Rules page', () => {
  assert.equal(rowsOf([LINES[0], line('', 'N1', '2026-10-10', 'NOD', '0')]).length, 1);
  const other = LINES.map(({ NEFT_Ref: _, ...rest }) => rest);
  assert.equal(rowsOf(other, { id: 'x' }).filter((r) => String(r.orderId).startsWith('NONORDER')).length, 0);
  assert.ok(FILTER_RULES.myntra.rules.some(([n, text]) => n === 'Payment lines with no Order-Id' && /Account Level P&L/.test(text)));
});
