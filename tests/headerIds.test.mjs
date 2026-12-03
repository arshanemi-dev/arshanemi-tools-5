import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as XLSX from 'xlsx';
import { splitHeaderNote } from '../lib/sheet/headerNote.js';
import { orientSheet, sheetBase } from '../lib/sheet/sheetLayout.js';
import { extractSheetHeaders } from '../lib/sheet/sheetHeaders.js';
import {
  defaultMarketplaceCode, headerIdTable, headerMatches, headerPath, isShortHeaderId, keepHeaderIds, marketplaceCodeOf,
  withAllHeaderIds,
} from '../lib/profitLoss/headerIds.js';
import { templateLayoutFor, withPaymentTemplates } from '../lib/profitLoss/paymentTemplates.js';
import { buildHeaderIdsWorkbook, fileFormulaText } from '../lib/sheet/headerIdsWorkbook.js';
import { sheetReadInfo, sheetReadLine } from '../lib/sheet/sheetSummary.js';
import { columnChoices } from '../lib/profitLoss/headerColumns.js';

// Template Settings › All Marketplaces — Marketplace | File | Formula |
// Header Id: every header's own short id (Meesho ms-1, ms-2 …, kept with
// its sheet) and its path Marketplace › File › Sheet › Header.

const seed = JSON.parse(readFileSync(new URL('../data/paymentTemplates.json', import.meta.url), 'utf8'));

test('a formula written inside a header cell is split off for display', () => {
  assert.deepEqual(splitHeaderNote('Bank Settlement Value (Rs.) \n= SUM(J:R)'), { label: 'Bank Settlement Value (Rs.)', note: '= SUM(J:R)' });
  assert.deepEqual(splitHeaderNote('Input GST + TCS Credits (Rs.)\n[GST+TCS]'), { label: 'Input GST + TCS Credits (Rs.)', note: '[GST+TCS]' });
  assert.deepEqual(splitHeaderNote('Settlement Value (Rs.) = SUM(G:K)'), { label: 'Settlement Value (Rs.)', note: '= SUM(G:K)' });
  assert.deepEqual(splitHeaderNote('Total Offer Amount › Total (Rs.) \n= SUM (BT:BU)'), { label: 'Total Offer Amount › Total (Rs.)', note: '= SUM (BT:BU)' });
  assert.deepEqual(splitHeaderNote('Order\nDate'), { label: 'Order Date', note: '' }); // not a formula → part of the name
  assert.deepEqual(splitHeaderNote('Sub Order No'), { label: 'Sub Order No', note: '' });
});

// Codes are only used to recognise "Flipkart Store" as Flipkart when adding the payment templates.
test('marketplace codes: the app’s own for the big four, else three letters', () => {
  assert.equal(defaultMarketplaceCode('Meesho'), 'MS');
  assert.equal(defaultMarketplaceCode('Flipkart'), 'FL');
  assert.equal(defaultMarketplaceCode('Myntra'), 'MYN');
  assert.equal(defaultMarketplaceCode('Amazon'), 'AMA');
  assert.equal(defaultMarketplaceCode('Snap deal'), 'SNA');
  assert.equal(defaultMarketplaceCode(''), 'MP');
  assert.equal(marketplaceCodeOf({ name: 'Flipkart Store' }), 'FL');
});

const marketplaces = () => [
  {
    id: 'me',
    name: 'Meesho',
    fileSlots: [
      {
        id: 'pay', label: 'Payment File', sourceFileName: 'pay.xlsx', description: 'Meesho payments',
        sheets: [
          { name: 'Order Payments', include: true, headers: ['Sub Order No', 'Meesho Commission (Incl. GST)'], formulas: { 'Meesho Commission (Incl. GST)': 'G = - (B + C) * F' }, cells: { 'Sub Order No': 'A', 'Meesho Commission (Incl. GST)': 'W' } },
          { name: 'Ads Cost', include: true, headers: ['Total Ads Cost'] },
          { name: 'Disclaimer', include: false, headers: ['Ignored'] },
        ],
      },
      { id: 'ord', label: 'Order File', sheets: [{ name: 'Sheet1', include: true, headers: ['Sub Order No', 'sub order no', 'SKU'] }] },
      { id: 'old', label: 'Old File', extractedHeaders: ['Amount', 'Amount'] }, // saved before sheets existed
      { id: 'empty', label: 'Empty File', sheets: [] },
    ],
  },
  {
    id: 'fl',
    name: 'Flipkart',
    fileSlots: [{
      id: 'set', label: 'Payment File',
      sheets: [
        { name: 'Orders', include: true, headers: ['Bank Settlement Value (Rs.) \n= SUM(J:R)', 'Sale Amount › Total (Rs.)'] },
        { name: 'Ads', include: true, headers: ['NEFT ID'] },
      ],
    }],
  },
];

test('Header Id = marketplace code + number: ms-1, ms-2 … in table order; fl-1 … for Flipkart', () => {
  const [me] = headerIdTable(marketplaces());
  assert.ok(me.files.every((f) => f.headers.every((h) => h.hid === ''))); // saved before ids existed
  assert.equal('code' in me, false);

  const cfg = withAllHeaderIds({ marketplaces: marketplaces() });
  const [me2, fl2] = headerIdTable(cfg.marketplaces);
  const ids = (f) => f.headers.map((h) => h.hid);
  assert.deepEqual(ids(me2.files[0]), ['ms-1', 'ms-2', 'ms-3']); // a skipped sheet (Disclaimer) gets no number
  assert.deepEqual(ids(me2.files[1]), ['ms-4', 'ms-5']); // "sub order no" is the same header — listed and numbered once
  assert.deepEqual(ids(me2.files[2]), ['ms-6']); // a file saved before sheets: ids on the file itself
  assert.deepEqual(cfg.marketplaces[0].fileSlots[2].headerIds, { Amount: 'ms-6' });
  assert.deepEqual(ids(fl2.files[0]), ['fl-1', 'fl-2', 'fl-3']);
  assert.equal('Ignored' in (cfg.marketplaces[0].fileSlots[0].sheets[2].headerIds || {}), false);
  // the header's real name is in its path, not in the id
  assert.equal(headerPath(fl2.files[0].headers[1]), 'Flipkart › Payment File › Orders › Sale Amount › Total (Rs.)');
  // nothing missing → the same object back (no change, nothing to save)
  assert.equal(withAllHeaderIds(cfg), cfg);
  assert.equal(defaultMarketplaceCode('Myntra').toLowerCase() + '-1', 'myn-1');
});

test('ids never change and are never reused: new headers get the next number', () => {
  let cfg = withAllHeaderIds({ marketplaces: marketplaces() });
  // a new file in Meesho → its headers continue after ms-6; the old ones keep theirs
  cfg = {
    ...cfg,
    marketplaces: cfg.marketplaces.map((m) => (m.id !== 'me' ? m : {
      ...m, fileSlots: [...m.fileSlots, { id: 'new', label: 'New', sheets: [{ name: 'S', include: true, headers: ['Fee', 'Tax'] }] }],
    })),
  };
  const before = cfg.marketplaces[0].fileSlots[0];
  cfg = withAllHeaderIds(cfg);
  assert.deepEqual(cfg.marketplaces[0].fileSlots[4].sheets[0].headerIds, { Fee: 'ms-7', Tax: 'ms-8' });
  assert.equal(cfg.marketplaces[0].fileSlots[0], before); // untouched
  assert.equal(cfg.marketplaces[1].fileSlots[0].sheets[0].headerIds['Sale Amount › Total (Rs.)'], 'fl-2');

  // a deleted header's number is not given out again (ms-8 gone → next is still ms-9 while ms-… above exists)
  const copy = { marketplaces: [{ id: 'a', name: 'Meesho', fileSlots: [
    { id: 'x', label: 'F', sheets: [{ name: 'S', include: true, headers: ['A', 'B'], headerIds: { A: 'ms-1', B: 'ms-1' } }] }, // a copied id
    { id: 'y', label: 'G', sheets: [{ name: 'S', include: true, headers: ['C'], headerIds: { C: 'ms-40' } }] },
    { id: 'z', label: 'H', sheets: [{ name: 'S', include: true, headers: ['D'], headerIds: { D: '3f2b8c1e-9a4d-4c2e-b7f1-0a1b2c3d4e5f' } }] }, // an old long id
  ] }] };
  const fixed = withAllHeaderIds(copy);
  assert.deepEqual(fixed.marketplaces[0].fileSlots.map((f) => f.sheets[0].headerIds), [
    { A: 'ms-1', B: 'ms-41' }, // the first keeps ms-1, the copy gets a new number
    { C: 'ms-40' },
    { D: 'ms-42' }, // long ids are replaced by short ones
  ]);
  assert.ok(isShortHeaderId('myn-12'));
  assert.ok(!isShortHeaderId('Order Payments-Sub Order No'));
});

test('each header row carries its path, column, formula and in-cell note', () => {
  const [me, fl] = headerIdTable(marketplaces());
  const commission = me.files[0].headers[1];
  assert.equal(headerPath(commission), 'Meesho › Payment File › Order Payments › Meesho Commission (Incl. GST)');
  assert.equal(commission.cell, 'W');
  assert.equal(commission.formula, 'G = - (B + C) * F');
  const bank = fl.files[0].headers[0];
  assert.equal(bank.label, 'Bank Settlement Value (Rs.)');
  assert.equal(bank.note, '= SUM(J:R)');
  assert.equal(bank.header, 'Bank Settlement Value (Rs.) \n= SUM(J:R)'); // the real column name is kept
  assert.equal(me.files[0].sheetCount, 2); // Disclaimer isn't read
  assert.ok(headerMatches(commission, '(b + c)'));
  assert.ok(headerMatches(commission, 'order payments'));
  assert.ok(!headerMatches(commission, 'flipkart'));
});

test('a re-upload keeps every header’s id; new headers are left for the next number', () => {
  const before = [
    { name: 'Orders', headers: ['Order Id', 'Amount'], headerIds: { 'Order Id': 'ms-1', Amount: 'ms-2' } },
    { name: 'Ads', headers: ['Amount', 'Campaign'], headerIds: { Amount: 'ms-3', Campaign: 'ms-4' } },
  ];
  const after = keepHeaderIds([
    { name: 'Orders', headers: ['order id', 'Amount', 'Fee'] }, // same sheet: kept (any case); Fee is new
    { name: 'Ads 2026', headers: ['Campaign', 'Amount'] }, // renamed sheet: Campaign was in one old sheet only → kept;
  ], before); //                                               Amount was in two → can't tell which → new
  assert.deepEqual(after.map((x) => x.headerIds), [
    { 'order id': 'ms-1', Amount: 'ms-2' },
    { Campaign: 'ms-4' },
  ]);
  const cfg = withAllHeaderIds({ marketplaces: [{ id: 'm', name: 'Meesho', fileSlots: [{ id: 'f', label: 'F', sheets: after }] }] });
  assert.deepEqual(cfg.marketplaces[0].fileSlots[0].sheets.map((x) => x.headerIds), [
    { 'order id': 'ms-1', Amount: 'ms-2', Fee: 'ms-5' },
    { Campaign: 'ms-4', Amount: 'ms-6' },
  ]);
});

// A Meesho-like sheet: a group banner (merged), the header row, a formula
// legend row, then data.
function meeshoLikeSheet() {
  const ws = XLSX.utils.aoa_to_sheet([
    ['Order Related Details', '', '', ''],
    ['Sub Order No', 'Total Sale Amount', 'Commission %', 'Commission'],
    ['', 'B', 'F', 'G = - B * F'],
    ['1001_1', 341.6, 0.1, -34.16],
    ['1002_1', 200, 0.1, -20],
  ]);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
  const base = sheetBase(ws);
  return { name: 'Order Payments', base, oriented: { row: orientSheet(base, 'row') } };
}

test('a legend row between the headers and the values becomes each header’s formula', () => {
  const r = extractSheetHeaders(meeshoLikeSheet(), { headerIndexes: [2], valueSpec: '4-end' });
  assert.deepEqual(r.headers, ['Sub Order No', 'Total Sale Amount', 'Commission %', 'Commission']);
  assert.deepEqual(r.formulas, { 'Total Sale Amount': 'B', 'Commission %': 'F', Commission: 'G = - B * F' });
  assert.deepEqual(r.cells, { 'Sub Order No': 'A', 'Total Sale Amount': 'B', 'Commission %': 'C', Commission: 'D' });
  assert.deepEqual(r.formulaRows, [3]);
  assert.equal(r.dataCount, 2);
  // on auto-detect the legend row is read as data — so no formulas
  assert.deepEqual(extractSheetHeaders(meeshoLikeSheet(), {}).formulas, {});
});

test('Add from Payment Templates: adds what is missing — files, and missing sheets of files you have', () => {
  const tpl = (mp, label) => seed.marketplaces.find((m) => m.name === mp).files.find((f) => f.label === label);
  const pay = tpl('Meesho', 'Payment File');
  const orderPayments = pay.sheets.find((s) => s.name === 'Order Payments');
  const existing = {
    headers: [],
    marketplaces: [
      { id: 'me', name: 'meesho', marketplace: { name: 'meesho' }, fileSlots: [
        // read from one sheet only (Order Payments), with an id and a mapping
        { id: 'p', label: 'Payment File', description: 'mine', sheets: [{ ...orderPayments, headerIds: { 'Sub Order No': 'ms-1' } }], mappings: [{ sheetHeader: 'Sub Order No', headerId: 'h1', sheet: 'Order Payments' }] },
        { id: 'o', label: 'order file', sheets: [], mappings: [] },
      ] },
      { id: 'fk', name: 'Flipkart Store', marketplace: { name: 'Flipkart Store' }, fileSlots: [
        // saved before sheets existed: one header list
        { id: 'fp', label: 'Payment File', extractedHeaders: ['NEFT ID'], sheetNameHint: 'Orders', headerIds: { 'NEFT ID': 'fl-7' }, mappings: [] },
      ] }, // matched by its code (FL)
      { id: 'my', name: 'Myntra', marketplace: { name: 'Myntra' }, fileSlots: [
        { id: 'mo', label: 'Order File', sheets: tpl('Myntra', 'Order File').sheets, mappings: [] }, // already reads every sheet
      ] },
    ],
  };
  const { config, plan, counts } = withPaymentTemplates(existing, seed);
  assert.deepEqual(plan.map((m) => [m.name, m.isNew, m.files.map((f) => [f.action, f.missing])]), [
    ['meesho', false, [['update', ['Ads Cost', 'Referral Payments', 'Compensation and Recovery']], ['fill', ['Sheet1']]]],
    ['Flipkart Store', false, [['update', tpl('Flipkart', 'Payment File').sheets.filter((s) => s.include).map((s) => s.name)], ['add', ['Orders']]]],
    ['Myntra', false, [['keep', []], ['add', ['Sheet1']], ['add', ['Sheet1']]]],
    ['Amazon', true, [['add', ['Sheet1']], ['add', ['Sheet1']]]],
  ]);
  assert.deepEqual(counts, { marketplaces: 1, add: 5, fill: 1, update: 2, keep: 1 });

  const mePay = config.marketplaces[0].fileSlots[0];
  assert.deepEqual(mePay.sheets.map((s) => [s.name, s.include]), [
    ['Disclaimer', false], ['Order Payments', true], ['Ads Cost', true], ['Referral Payments', true], ['Compensation and Recovery', true],
  ]);
  assert.equal(mePay.sheets[1].headerIds['Sub Order No'], 'ms-1'); // the sheet it already read stays as it was
  assert.deepEqual(mePay.mappings, existing.marketplaces[0].fileSlots[0].mappings); // mappings kept
  assert.equal(mePay.description, 'mine');
  assert.equal(mePay.extractedHeaders.length, 61);
  const flPay = config.marketplaces[1].fileSlots[0];
  assert.equal(flPay.sheets.filter((s) => s.include).length, 14); // every needed sheet now
  assert.deepEqual(flPay.sheets.filter((s) => !s.include).map((s) => s.name), ['Report Help', 'Summary of report']); // listed as skipped, so never read
  assert.equal(flPay.sheets.find((s) => s.name === 'Orders').headerIds['NEFT ID'], 'fl-7'); // its id kept
  assert.equal(config.marketplaces[2].fileSlots[0], existing.marketplaces[2].fileSlots[0]); // untouched
  assert.equal(config.marketplaces[0].fileSlots[1].id, 'o'); // filled in place: same id and name
  assert.equal(config.marketplaces.length, 4);

  // the draft then numbers every new header after the ones in use
  const numbered = withAllHeaderIds(config);
  const ads = numbered.marketplaces[0].fileSlots[0].sheets.find((s) => s.name === 'Ads Cost').headerIds;
  assert.ok(Object.values(ads).every((id) => /^ms-\d+$/.test(id)));
  // running it again adds nothing
  assert.deepEqual(withPaymentTemplates(numbered, seed).counts, { marketplaces: 0, add: 0, fill: 0, update: 0, keep: 9 });
});

test('the payment templates read every report with the right rows', () => {
  const file = (mp, label) => seed.marketplaces.find((m) => m.name === mp).files.find((f) => f.label === label);
  const sheet = (mp, label, name) => file(mp, label).sheets.find((s) => s.name === name);
  const pay = sheet('Meesho', 'Payment File', 'Order Payments');
  assert.deepEqual([pay.headerIndexes, pay.valueSpec], [[2], '4-end']);
  assert.equal(pay.formulas['Meesho Commission (Incl. GST)'], 'G = - (B + C) * F');
  assert.equal(sheet('Meesho', 'Payment File', 'Disclaimer').include, false);
  const orders = sheet('Flipkart', 'Payment File', 'Orders');
  assert.deepEqual([orders.headerIndexes, orders.valueSpec, orders.headers.length], [[2, 3], '4-end', 68]);
  assert.ok(orders.headers.includes('My Share › Free Shipping Offer (Rs.)'));
  assert.equal(file('Flipkart', 'Payment File').sheets.filter((s) => s.include).length, 14);
  for (const m of seed.marketplaces) for (const f of m.files) {
    assert.ok(f.extractedHeaders.length > 0, `${m.name} › ${f.label} has headers`);
    assert.ok(!('sampleValues' in f), 'no sample values (real orders) are stored');
  }
  assert.ok(!JSON.stringify(seed).includes('headerIds'), 'ids are made when the templates are added, not stored in the file');
  // added and numbered: every header shown gets its own short id, all different
  const { config } = withPaymentTemplates({ marketplaces: [] }, seed);
  const table = headerIdTable(withAllHeaderIds(config).marketplaces);
  const ids = (mp) => table.find((m) => m.name === mp).files.flatMap((f) => f.headers.map((h) => h.hid));
  assert.deepEqual(ids('Meesho').slice(0, 4), ['ms-1', 'ms-2', 'ms-3', 'ms-4']);
  assert.equal(ids('Meesho').at(-1), 'ms-74'); // 61 + 13
  assert.equal(ids('Flipkart').at(-1), 'fl-245'); // 206 + 39
  assert.equal(ids('Myntra').at(-1), 'myn-118'); // 46 + 40 + 32
  assert.equal(ids('Amazon').at(-1), 'ama-107'); // 29 + 78
  const all = table.flatMap((m) => m.files.flatMap((f) => f.headers.map((h) => h.hid)));
  assert.equal(all.length, 544);
  assert.equal(new Set(all).size, all.length);
});

test('the Excel download merges Marketplace, File and Formula down their rows', async () => {
  const table = headerIdTable(withAllHeaderIds({ marketplaces: marketplaces() }).marketplaces);
  assert.equal(fileFormulaText(table[0].files[0]), [
    [
      'How this file is read — 3 sheets in the file · 2 read · 1 skipped · 3 headers · 1 formula',
      'Order Payments — No data in sample · 2 headers, columns A–W · 1 formula. Headers found automatically; data starts on the first filled line after the headers (the sample had none).',
      'Ads Cost — No data in sample · 1 header. Headers found automatically; data starts on the first filled line after the headers (the sample had none).',
      'Disclaimer — skipped, not read.',
    ].join('\n'),
    'Formulas from the sheets:\nOrder Payments (1):\nms-2 Meesho Commission (Incl. GST): G = - (B + C) * F',
  ].join('\n\n'));
  const wb = await buildHeaderIdsWorkbook(table);
  const ws = wb.getWorksheet('Header Ids');
  assert.equal(ws.getCell('A1').value, 'Marketplace name');
  assert.equal(ws.getCell('A2').value, 'Meesho');
  assert.equal(ws.getCell('D2').value, 'ms-1');
  assert.equal(ws.getCell('E2').value, 'Meesho > Payment File > Order Payments > Sub Order No');
  // Meesho: 3 + 2 + 1 + 1 (the empty file's blank row) = 7 rows → A2:A8 merged
  assert.equal(ws.getCell('A8').master.address, 'A2');
  assert.equal(ws.getCell('B4').master.address, 'B2'); // Payment File's 3 rows
  assert.equal(ws.getCell('A9').value, 'Flipkart');
});

test('the Formula column says how each sheet is read: rows, columns and one short sentence', () => {
  const seedFile = (mp, label) => seed.marketplaces.find((m) => m.name === mp).files.find((f) => f.label === label);
  const info = (mp, label, name) => sheetReadInfo(seedFile(mp, label).sheets.find((x) => x.name === name));

  const pay = info('Meesho', 'Payment File', 'Order Payments');
  assert.deepEqual([pay.header, pay.formula, pay.data, pay.span, pay.headerCount], ['Header row 2', 'Formula row 3', 'Data row 4 → end', 'columns A–AQ', 43]);
  assert.deepEqual(pay.auto, { header: false, data: false });
  assert.equal(pay.summary, 'Row 1 is skipped; headers on row 2; row 3 gives each header’s formula or letter; data from row 4 to the end.');

  const fk = info('Flipkart', 'Payment File', 'Orders');
  assert.equal(fk.header, 'Header rows 2 + 3');
  assert.equal(fk.inCell, 10);
  assert.equal(fk.summary, 'Row 1 is skipped; headers on rows 2 + 3, joined as “Group › Header”; 10 headers have the formula written inside the header; data from row 4 to the end.');

  const csv = info('Myntra', 'Order File', 'Sheet1');
  assert.deepEqual([csv.header, csv.data, csv.auto], ['Header row 1', 'Data row 2 → end', { header: true, data: true }]);
  assert.equal(csv.summary, 'Headers found automatically on row 1; data from row 2 to the end.');

  const skipped = info('Meesho', 'Payment File', 'Disclaimer');
  assert.equal(skipped.include, false);
  assert.equal(sheetReadLine(skipped), 'Disclaimer — skipped, not read.');

  // a Column-direction sheet speaks in column letters; a typed range is kept
  const col = sheetReadInfo({ name: 'Summary', orientation: 'column', headerIndexes: [1], headerIndexAuto: false, valueSpec: 'B-D', headers: ['Total', 'Fees'], cells: { Total: '2', Fees: '5' } });
  assert.deepEqual([col.header, col.data, col.span], ['Header column A', 'Data columns B–D', 'rows 2–5']);
  assert.equal(col.summary, 'Headers on column A; data on columns B–D only.');

  // a sheet saved before formula rows were kept: worked out from the rows around it
  const old = sheetReadInfo({ name: 'S', headerIndexes: [2], headerIndexAuto: false, valueFrom: 4, formulas: { A: 'x' }, headers: ['A'] });
  assert.equal(old.formula, 'Formula row 3');
});

test('Meesho, in full: every sheet with its Header / Formula / Value rows, what the sample had and its headers', () => {
  const { config } = withPaymentTemplates({ marketplaces: [] }, seed);
  const me = headerIdTable(withAllHeaderIds(config).marketplaces).find((m) => m.name === 'Meesho');
  const row = (r) => (r.include
    ? [r.name, r.headerAt, r.formulaAt, r.dataAt, r.sampleAt, r.dataCount, r.headerCount, r.span, r.formulaCount]
    : [r.name, 'skipped']);
  const [pay, ord] = me.files;
  assert.deepEqual(pay.reading.map(row), [
    ['Disclaimer', 'skipped'],
    ['Order Payments', '2', '3', '4 → end', '4–2677', 2674, 43, 'columns A–AQ', 28],
    ['Ads Cost', '2', '3', '4 → end', '4–20', 17, 8, 'columns A–H', 3],
    ['Referral Payments', '2', '', '4 → end', '', 0, 6, 'columns A–F', 0],
    ['Compensation and Recovery', '2', '', '4 → end', '', 0, 4, 'columns A–D', 0],
  ]);
  assert.deepEqual(ord.reading.map(row), [['Sheet1', '1', '', '2 → end', '2–2959', 2958, 13, 'columns A–M', 0]]);

  const text = fileFormulaText(pay);
  assert.ok(text.includes('How this file is read — 5 sheets in the file · 4 read · 1 skipped · 61 headers · 31 formulas'));
  assert.ok(text.includes('Order Payments — Header row 2 · Formula row 3 · Data row 4 → end · 43 headers, columns A–AQ · 28 formulas · in the sample: rows 4–2677 (2,674).'));
  assert.ok(text.includes('Referral Payments — Header row 2 · Data row 4 → end · 6 headers, columns A–F · in the sample: empty this time (still read).'));
  assert.ok(text.includes('Order Payments (28):\n'));
  assert.ok(text.includes('ms-23 Meesho Commission (Incl. GST): G = - (B + C) * F'));
  assert.ok(text.includes('Ads Cost (3):\nms-47 Ad Cost: A'));
});

test('Upload File knows a report by its sheets: Meesho Payment → every sheet but Disclaimer, header 2, values from 4', () => {
  const names = (mp, label) => seed.marketplaces.find((m) => m.name === mp).files.find((f) => f.label === label).sheets.map((x) => x.name);
  const meesho = templateLayoutFor(['Disclaimer', 'Order Payments', 'Ads Cost', 'Referral Payments', 'Compensation and Recovery'], seed);
  assert.deepEqual([meesho.marketplace, meesho.label], ['Meesho', 'Payment File']);
  const sheet = (n) => meesho.sheets.get(n.toLowerCase());
  assert.equal(sheet('Disclaimer').include, false);
  for (const n of ['Order Payments', 'Ads Cost', 'Referral Payments', 'Compensation and Recovery']) {
    assert.deepEqual([sheet(n).include, sheet(n).headerIndexes, sheet(n).headerIndexAuto, sheet(n).valueSpec], [true, [2], false, '4-end'], n);
  }
  // any case, and a month with one more sheet still matches
  assert.equal(templateLayoutFor(['DISCLAIMER', 'order payments', 'Ads Cost', 'Referral Payments', 'Compensation and Recovery', 'New Sheet'], seed).label, 'Payment File');

  assert.equal(templateLayoutFor(names('Flipkart', 'Payment File'), seed).label, 'Payment File');
  const fkOrders = templateLayoutFor(['Help', 'Orders'], seed); // "Orders" is in both Flipkart reports — the closer one wins
  assert.deepEqual([fkOrders.marketplace, fkOrders.label], ['Flipkart', 'Order File']);
  assert.equal(templateLayoutFor(['Sheet1'], seed), null); // a CSV: nothing to set
  assert.equal(templateLayoutFor(['Summary', 'Data'], seed), null); // not a known report
});

test('Header › Reads from lists every column like the All Marketplaces table: Header Id + Marketplace › File › Sheet › Header', () => {
  const cfg = withAllHeaderIds({ headers: [], marketplaces: marketplaces() });
  const me = columnChoices(cfg, ['me']);
  assert.deepEqual(me.map((c) => [c.hid, c.path]), [
    ['ms-1', 'Meesho › Payment File › Order Payments › Sub Order No'],
    ['ms-2', 'Meesho › Payment File › Order Payments › Meesho Commission (Incl. GST)'],
    ['ms-3', 'Meesho › Payment File › Ads Cost › Total Ads Cost'],
    ['ms-4', 'Meesho › Order File › Sheet1 › Sub Order No'],
    ['ms-5', 'Meesho › Order File › Sheet1 › SKU'],
    ['ms-6', 'Meesho › Old File › — › Amount'], // a file saved before sheets: id on the file
  ]);
  // the same ids the table shows
  const table = headerIdTable(cfg.marketplaces)[0].files.flatMap((f) => f.headers.map((h) => h.hid));
  assert.deepEqual(me.map((c) => c.hid), table);
  // a formula written in the header cell is left out of the name, not out of what is read
  const fl = columnChoices(cfg, ['fl']);
  assert.deepEqual(fl.map((c) => [c.hid, c.name]), [['fl-1', 'Bank Settlement Value (Rs.)'], ['fl-2', 'Sale Amount › Total (Rs.)'], ['fl-3', 'NEFT ID']]);
  assert.equal(fl[0].column.name, 'Bank Settlement Value (Rs.) \n= SUM(J:R)');
  // no ids yet → none shown
  assert.ok(columnChoices({ headers: [], marketplaces: marketplaces() }, ['me']).every((c) => c.hid === ''));
});

test('the full-page formula builder lists that marketplace only: Our Headers, its headers and its sheet columns with ids', async () => {
  const { formulaPickSections } = await import('../lib/profitLoss/formulaPicks.js');
  const cfg = withAllHeaderIds({
    headers: [
      { id: 'h_st', name: 'Status', type: 'text' },
      { id: 'h_ms', name: 'Meesho_Status', type: 'text', marketplaceLink: { headerId: 'h_st', marketplaceId: 'me' } },
      { id: 'h_fl', name: 'Flipkart_Status', type: 'text', marketplaceLink: { headerId: 'h_st', marketplaceId: 'fl' } },
      { id: 'h_cn', name: 'Meesho_Cancelled', type: 'formula', formula: 'COUNT([Meesho_Status], "Cancelled")', marketplaceLink: { headerId: 'h_c', marketplaceId: 'me' } },
      { id: 'h_c', name: 'Cancelled', type: 'number' },
    ],
    marketplaces: [
      { id: 'me', name: 'Meesho', fileSlots: [{ id: 'pay', label: 'Payment File', sheets: [{ name: 'Order Payments', include: true, headers: ['Live Order Status', 'Sub Order No'] }], mappings: [{ sheetHeader: 'Live Order Status', headerId: 'h_ms', sheet: 'Order Payments' }] }] },
      { id: 'fl', name: 'Flipkart', fileSlots: [{ id: 'set', label: 'Settled', sheets: [{ name: 'Orders', include: true, headers: ['Return Type'] }] }] },
    ],
  });
  const sections = formulaPickSections(cfg, { marketplaceId: 'me', marketplaceName: 'Meesho', ownName: 'Meesho_Cancelled', choices: columnChoices(cfg, ['me']) });
  assert.deepEqual(sections.map((s) => s.title), ['Our Headers', 'Meesho headers', 'Meesho sheet columns', 'Built in']);
  const items = (k) => sections.find((s) => s.key === k).items;
  assert.deepEqual(items('ours').map((i) => [i.label, i.id]), [['Status', 'h_st'], ['Cancelled', 'h_c']]);
  assert.deepEqual(items('subs').map((i) => i.label), ['Meesho_Status']); // not Flipkart's, not its own
  const [status, order] = items('columns');
  assert.deepEqual([status.label, status.id, status.insert, status.sub], ['Live Order Status', 'ms-1', '[Meesho_Status]', 'Payment File › Order Payments → Meesho_Status']);
  assert.deepEqual([order.label, order.id, order.insert], ['Sub Order No', 'ms-2', null]); // nothing reads it yet
  // an Our Header's own row: Our Headers and the built-ins only
  assert.deepEqual(formulaPickSections(cfg, { ownName: 'Cancelled' }).map((s) => s.key), ['ours', 'builtin']);
});

test('Title Card formulas and Graph headers list every header in columns with ids: Our Headers, each marketplace’s own', async () => {
  const { allHeaderSections } = await import('../lib/profitLoss/formulaPicks.js');
  const cfg = {
    headers: [
      { id: 'h_st', name: 'Status', type: 'text' },
      { id: 'h_ms', name: 'Meesho_Status', type: 'text', marketplaceLink: { headerId: 'h_st', marketplaceId: 'me' } },
      { id: 'h_fl', name: 'Flipkart_Status', type: 'text', marketplaceLink: { headerId: 'h_st', marketplaceId: 'fl' } },
      { id: 'h_x', name: 'ORDERS_NEFT ID', type: 'text', source: 'extracted' },
    ],
    marketplaces: [{ id: 'me', name: 'Meesho' }, { id: 'fl', name: 'Flipkart' }],
  };
  const forFormula = allHeaderSections(cfg);
  assert.deepEqual(forFormula.map((s) => s.title), ['Our Headers', 'Meesho headers', 'Flipkart headers', 'Sheet headers (copied in)', 'Built in']);
  assert.deepEqual(forFormula[1].items.map((i) => [i.label, i.id, i.insert]), [['Meesho_Status', 'h_ms', '[Meesho_Status]']]);
  // a Graph picks headers by id — the built-ins aren't headers
  const forGraph = allHeaderSections(cfg, { builtins: false, insertAs: 'id' });
  assert.ok(!forGraph.some((s) => s.key === 'builtin'));
  assert.equal(forGraph[0].items[0].insert, 'h_st');
});
