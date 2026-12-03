import test from 'node:test';
import assert from 'node:assert/strict';
import { planAutoSetup } from '../lib/profitLoss/autoSetup.js';
import { withMarketplaceHeaderLinks } from '../lib/profitLoss/marketplaceHeaderLinks.js';
import { effectiveConfig } from '../lib/profitLoss/effectiveConfig.js';
import { resolveTemplate } from '../lib/profitLoss/resolveTemplate.js';
import { RESERVED_HEADER_IDS, validateGlobalConfig } from '../data/templateSchema.js';

// Template Settings › Header › Auto Setup, on a small copy of the real
// template: Meesho mapped by hand with its formulas, Flipkart's settlement
// + order report with nothing mapped, Myntra's order report + a return report.

const h = (id, name, type = 'number', extra = {}) => ({ id, name, type, formula: '', ...extra });
const BASES = ['Status', 'Qty', 'SKU ID', 'Order Wise Settlement', 'All Orders', 'Cancelled', 'Dispatch Order', 'P&L Before EXP', 'P&L Before Tax', 'Final P&L'];
const MS_FORMULAS = {
  'All Orders': 'COUNT([Order-Id])',
  Cancelled: 'COUNT([&MS Status], "Cancelled")',
  'Dispatch Order': '[&MS All Orders]-[&MS Cancelled]',
  'P&L Before EXP': '=[&MS Order Wise Settlement]-[Product Cost]',
};
const CODES = { MS: 'me', FL: 'fl', MYN: 'my' };
const sub = (code, base) => h(`${CODES[code]}_${base}`, `&${code} ${base}`, MS_FORMULAS[base] && code === 'MS' ? 'formula' : base === 'Status' ? 'text' : 'number', code === 'MS' && MS_FORMULAS[base] ? { formula: MS_FORMULAS[base] } : {});

function template() {
  const headers = [
    h(RESERVED_HEADER_IDS.orderId, 'Order-Id', 'text', { reserved: true }),
    h(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', 'text', { reserved: true }),
    h('cogs', 'Product Cost', 'number', { fixedKey: 'cogs', reserved: true }),
    h('exp', 'Office Expense (Per Order)', 'number', { fixedKey: 'otherExpense', reserved: true }),
    h('fl_neft', 'FL_ORDERS_NEFT ID', 'alphanumeric'),
    h('fl_bank', 'FL_ORDERS_Bank Settlement Value (Rs.) = SUM(J:R)'),
    h('myn_status', 'MYN_Seller_Orders_Reportorder status', 'text'),
  ];
  for (const base of BASES) {
    headers.push(h(`b_${base}`, base, base === 'Status' ? 'text' : 'number', { fromHeaders: ['MS', 'FL', 'MYN'].map((c) => `${CODES[c]}_${base}`) }));
    for (const code of ['MS', 'FL', 'MYN']) headers.push(sub(code, base));
  }
  const slot = (id, label, sheets, mappings = [], sampleValues = {}, file = `${label}.xlsx`) => ({ id, label, sourceFileName: file, sheets, mappings, sampleValues });
  const sheet = (name, cols, dataCount = 10) => ({ name, include: true, headers: cols, dataCount });
  return {
    headers,
    titleCards: [],
    graphs: [],
    tabs: [],
    overviewTabs: [],
    marketplaces: [
      {
        id: 'mp_me',
        name: 'Meesho',
        fileSlots: [slot('s_me', 'Payment File', [sheet('Order Payments', ['Sub Order No', 'Live Order Status', 'Final Settlement Amount'])], [
          { sheetHeader: 'Sub Order No', headerId: RESERVED_HEADER_IDS.orderId },
          { sheetHeader: 'Live Order Status', headerId: 'me_Status' },
          { sheetHeader: 'Final Settlement Amount', headerId: 'b_Order Wise Settlement', sheet: 'Order Payments' }, // straight into the common header
        ])],
      },
      {
        id: 'mp_fl',
        name: 'Flipkart',
        fileSlots: [
          slot('s_fl_set', 'Settled Transaction Report', [
            sheet('Orders', ['NEFT ID', 'Order item ID', 'Bank Settlement Value (Rs.) \n= SUM(J:R)', 'Quantity', 'Seller SKU'], 928),
            sheet('Fines', ['NEFT ID', 'Transaction ID'], 0),
          ]),
          slot('s_fl_ord', 'Order report', [sheet('Orders', ['order_item_id', 'order_item_status', 'quantity'], 0)]),
        ],
      },
      {
        id: 'mp_my',
        name: 'Myntra',
        fileSlots: [
          slot('s_my_ord', 'Seller_Order_Report', [sheet('Sheet1', ['seller order id', 'order status'])], [], { 'order status': ['RTO', 'C', 'C'] }, 'Seller_Orders_Report_70436_2026-07-01.csv'),
          slot('s_my_ret', 'Seller_Return_Report', [sheet('Sheet1', ['seller_order_id', 'status', 'quantity'])]),
        ],
      },
    ],
  };
}
const opened = () => withMarketplaceHeaderLinks(template()); // as the editor opens it: "&FL Cancelled" → "Flipkart_Cancelled"…
const mapsOf = (plan, mp) => plan.mappings.filter((m) => m.marketplace === mp).map((m) => `${m.where.replace(/\s+/g, ' ')} → ${m.header} (${m.why})`);
const formulaOf = (plan, header) => plan.formulas.find((f) => f.header === header)?.formula;

test('columns go to the header named after them, the header they mean, and a marketplace’s own header', () => {
  const plan = planAutoSetup(opened());
  assert.deepEqual(mapsOf(plan, 'Meesho'), ['Payment File › Order Payments › Final Settlement Amount → Meesho_Order Wise Settlement (same as common)']);
  const fl = mapsOf(plan, 'Flipkart');
  for (const line of [
    // FL_ORDERS_… are sub headers now — Flipkart_ORDERS_NEFT ID under "ORDERS_NEFT ID"
    'Settled Transaction Report › Orders › NEFT ID → Flipkart_ORDERS_NEFT ID (by name)',
    'Settled Transaction Report › Orders › Bank Settlement Value (Rs.) = SUM(J:R) → Flipkart_ORDERS_Bank Settlement Value (Rs.) = SUM(J:R) (by name)',
    'Settled Transaction Report › Orders › Order item ID → Order-Id (by meaning)',
    'Settled Transaction Report › Orders › NEFT ID → Transaction-Id (by meaning)',
    'Settled Transaction Report › Orders › Bank Settlement Value (Rs.) = SUM(J:R) → Flipkart_Order Wise Settlement (by meaning)',
    'Settled Transaction Report › Orders › Quantity → Flipkart_Qty (by meaning)',
    'Settled Transaction Report › Orders › Seller SKU → Flipkart_SKU ID (by meaning)',
    'Order report › Orders › order_item_id → Order-Id (by meaning)',
    'Order report › Orders › order_item_status → Flipkart_Status (by meaning)',
  ]) assert.ok(fl.includes(line), `missing: ${line}\n${fl.join('\n')}`);
  assert.ok(!fl.some((l) => l.includes('Fines')), 'the Fines sheet’s NEFT ID / Transaction ID are not the order’s'); // not its file's main sheet, no header of its name
  const my = mapsOf(plan, 'Myntra');
  assert.ok(my.includes('Seller_Order_Report › Sheet1 › order status → Myntra_Seller_Orders_Reportorder status (by name)'));
  assert.ok(my.includes('Seller_Order_Report › Sheet1 › order status → Myntra_Status (by meaning)'));
  assert.ok(my.includes('Seller_Return_Report › Sheet1 › seller_order_id → Order-Id (by meaning)')); // puts a return on its order
  assert.ok(!my.some((l) => l.includes('Seller_Return_Report') && (l.includes('Myntra_Status') || l.includes('Myntra_Qty'))), 'a return report’s status / quantity aren’t the order’s');
});

test('formulas are copied with each marketplace’s own headers and status words, and the P&L chain is written where it has values', () => {
  const plan = planAutoSetup(opened());
  assert.equal(plan.source, 'Meesho');
  assert.equal(formulaOf(plan, 'Flipkart_Cancelled'), 'COUNT([Flipkart_Status], "Cancelled")');
  assert.equal(formulaOf(plan, 'Myntra_Cancelled'), 'COUNT([Myntra_Status], "F", "Cancelled")'); // Myntra: F = cancelled, C = delivered
  assert.equal(formulaOf(plan, 'Flipkart_Dispatch Order'), '[Flipkart_All Orders]-[Flipkart_Cancelled]');
  assert.equal(formulaOf(plan, 'Flipkart_P&L Before EXP'), '[Flipkart_Order Wise Settlement]-[Product Cost]'); // the leading "=" dropped
  assert.equal(formulaOf(plan, 'Flipkart_P&L Before Tax'), '[Flipkart_P&L Before EXP]-[Office Expense (Per Order)]');
  assert.equal(formulaOf(plan, 'Flipkart_Final P&L'), '[Flipkart_P&L Before Tax]');
  assert.equal(formulaOf(plan, 'Meesho_Final P&L'), '[Meesho_P&L Before Tax]'); // its Order Wise Settlement now has the column
  // Myntra has no settlement file: its P&L is left, saying what it needs
  assert.equal(formulaOf(plan, 'Myntra_Final P&L'), undefined);
  assert.ok(plan.skipped.some((s) => s.header === 'Myntra_P&L Before EXP' && s.why.includes('Myntra_Order Wise Settlement')));
  assert.equal(formulaOf(plan, 'Myntra_P&L Before EXP'), undefined); // a copy reading an empty header would only show a blank
  // the status words shown to check, with what Myntra's file holds
  const my = plan.status.find((s) => s.marketplace === 'Myntra');
  assert.deepEqual(my.words.cancelled, ['F', 'Cancelled']);
  assert.deepEqual(my.samples, ['RTO', 'C']);
  // words typed in the plan's table win
  const typed = planAutoSetup(opened(), { statusWords: { mp_fl: { cancelled: ['CANCELLED', 'CANCELLATION_REQUESTED'] } } });
  assert.equal(formulaOf(typed, 'Flipkart_Cancelled'), 'COUNT([Flipkart_Status], "CANCELLED", "CANCELLATION_REQUESTED")');
});

test('the result saves, and running it again finds nothing left to do', () => {
  const plan = planAutoSetup(opened());
  const result = withMarketplaceHeaderLinks(plan.config);
  assert.deepEqual(validateGlobalConfig(result).errors, []);
  const again = planAutoSetup(result);
  assert.equal(again.mappings.length, 0);
  assert.equal(again.formulas.length, 0);
});

test('on Flipkart’s dashboard: Cancelled counts its status, Final P&L = settlement − product cost − office expense', () => {
  const { config } = planAutoSetup(opened());
  const { marketplaces, ...global } = withMarketplaceHeaderLinks(config);
  const flipkart = marketplaces.find((m) => m.id === 'mp_fl');
  const dash = effectiveConfig(global, { marketplace: { name: 'Flipkart' }, fileSlots: flipkart.fileSlots }, null, flipkart.id);
  const row = (id, status, settled) => ({
    rowId: id, company: 'Flipkart_A', sku: 'S1', platform: 'flipkart', orderDate: '2026-07-10', orderId: id,
    skuCost: { cogs: 200, otherExpense: 20 },
    meta: { 'Order item ID': id, order_item_id: id, order_item_status: status, 'Bank Settlement Value (Rs.) \n= SUM(J:R)': settled },
  });
  const out = resolveTemplate(dash, { canonicalRows: [row('O1', 'DELIVERED', 500), row('O2', 'CANCELLED', 0)] });
  const cell = (name) => out.tableRows[0].cells[dash.headers.find((x) => x.name === name).id]?.raw;
  assert.equal(cell('Cancelled'), 1);
  assert.equal(cell('Flipkart_P&L Before EXP'), 100); // 500 − 2 × 200
  assert.equal(cell('Final P&L'), 60); // − 2 × 20
});
