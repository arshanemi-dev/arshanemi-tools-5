import assert from 'node:assert/strict';
import test from 'node:test';
import { buildOurHeadersWorkbook, diffOurHeadersSheet, readOurHeadersSheet, withAcceptedSheetChanges } from '../lib/sheet/ourHeadersSheet.js';

// Template Settings › Header › Our Headers Sheet: download → edit in Excel
// → upload → review → only the accepted rows change the headers.

const header = (id, name, extra = {}) => ({ id, name, type: 'number', format: 'money', description: '', formula: '', source: 'manual', ...extra });
const CONFIG = {
  headers: [
    header('hdr_order', 'Order Id', { type: 'text', format: 'text', reserved: true }),
    header('hdr_sale', 'Sale Amount', { description: 'What the buyer paid' }),
    header('hdr_fee', 'Fee'),
    header('hdr_net', 'Net', { type: 'formula', formula: '[Sale Amount] - [Fee]' }),
    header('hdr_when', 'Paid On', { type: 'date', format: 'text' }),
    header('hdr_old', 'Old Formula Gone', { type: 'number', formula: '[Fee] * 2' }),
  ],
  titleCards: [],
};

// The downloaded workbook, edited by `edit(ws)`, read back like an upload.
async function roundTrip(edit) {
  const wb = await buildOurHeadersWorkbook(CONFIG.headers);
  const ws = wb.getWorksheet('Our Headers');
  edit(ws);
  const buf = await wb.xlsx.writeBuffer();
  const file = { name: 'our-headers.xlsx', arrayBuffer: async () => buf };
  return readOurHeadersSheet(file);
}
const rowOf = (ws, id) => { let found = null; ws.eachRow((r) => { if (r.getCell(1).value === id) found = r; }); return found; };

test('the downloaded sheet has the five columns and dropdowns', async () => {
  const wb = await buildOurHeadersWorkbook(CONFIG.headers);
  const ws = wb.getWorksheet('Our Headers');
  assert.deepEqual(ws.getRow(1).values.slice(1), ['_id', 'Header Name', 'Type', 'Description', 'Format']);
  assert.equal(ws.getCell('C2').dataValidation.type, 'list');
  assert.equal(ws.getCell('E2').dataValidation.type, 'list');
  assert.equal(rowOf(ws, 'hdr_when').getCell(5).value, ''); // a Date header has no Format
});

test('an untouched sheet changes nothing', async () => {
  const sheet = await roundTrip(() => {});
  const diff = diffOurHeadersSheet(CONFIG, sheet.rows);
  assert.equal(diff.items.length, 0);
  assert.equal(diff.unchanged, CONFIG.headers.length);
  assert.equal(diff.missing, 0);
});

test('changes, new rows, locked fields and bad cells are told apart', async () => {
  const sheet = await roundTrip((ws) => {
    rowOf(ws, 'hdr_sale').getCell(2).value = 'Sale Value'; // rename
    rowOf(ws, 'hdr_sale').getCell(5).value = '%'; // format
    rowOf(ws, 'hdr_fee').getCell(3).value = 'Text'; // type
    rowOf(ws, 'hdr_fee').getCell(4).value = 'Marketplace fee'; // description
    rowOf(ws, 'hdr_order').getCell(2).value = 'Order Number'; // locked name → ignored
    rowOf(ws, 'hdr_when').getCell(3).value = 'Formula'; // no formula → can't
    rowOf(ws, 'hdr_old').getCell(3).value = 'Formula'; // had a formula → can
    rowOf(ws, 'hdr_net').getCell(5).value = 'Bogus'; // unknown format → can't
    ws.addRow(['', 'Shipping', 'Number', 'Courier charge', 'Count']); // new
    ws.addRow(['', 'Fee', 'Number', '', '']); // new, but the name is taken
  });
  const diff = diffOurHeadersSheet(CONFIG, sheet.rows);
  const by = (key) => diff.items.find((x) => x.key === key || x.after.name === key);

  assert.deepEqual(by('hdr_sale').changed, ['name', 'format']);
  assert.equal(by('hdr_sale').after.format, 'pct');
  assert.deepEqual(by('hdr_fee').changed, ['type', 'description']);
  assert.equal(by('hdr_fee').after.format, 'money'); // its own format kept
  assert.ok(by('hdr_when').problems[0].includes('no formula'));
  assert.deepEqual(by('hdr_old').changed, ['type']);
  assert.ok(by('hdr_net').problems[0].includes('Bogus'));
  assert.equal(diff.ignored.length, 1); // Order Id's locked name
  const shipping = diff.items.find((x) => x.kind === 'new' && x.after.name === 'Shipping');
  assert.deepEqual(shipping.problems, []);
  assert.equal(shipping.after.format, 'int');
  const dupe = diff.items.find((x) => x.kind === 'new' && x.after.name === 'Fee');
  assert.ok(dupe.problems[0].includes('already called'));
});

test('only the accepted rows are applied; a rename reaches the formulas', async () => {
  const sheet = await roundTrip((ws) => {
    rowOf(ws, 'hdr_sale').getCell(2).value = 'Sale Value';
    rowOf(ws, 'hdr_fee').getCell(4).value = 'Marketplace fee';
    ws.addRow(['', 'Shipping', 'Number', 'Courier charge', 'Count']);
  });
  const diff = diffOurHeadersSheet(CONFIG, sheet.rows);
  const accepted = diff.items.filter((x) => x.id === 'hdr_sale' || x.kind === 'new'); // the Fee change is declined
  const { config, applied, skipped } = withAcceptedSheetChanges(CONFIG, accepted);
  assert.equal(applied, 2);
  assert.deepEqual(skipped, []);
  const h = (id) => config.headers.find((x) => x.id === id);
  assert.equal(h('hdr_sale').name, 'Sale Value');
  assert.equal(h('hdr_net').formula, '[Sale Value] - [Fee]');
  assert.equal(h('hdr_fee').description, ''); // declined — unchanged
  const added = config.headers.find((x) => x.name === 'Shipping');
  assert.ok(added && added.id && added.id !== 'hdr_sale');
  assert.equal(added.format, 'int');
  assert.equal(added.description, 'Courier charge');
  assert.equal(config.headers.length, CONFIG.headers.length + 1);
});

test('two rows given the same name are both refused; a missing header is never deleted', async () => {
  const sheet = await roundTrip((ws) => {
    rowOf(ws, 'hdr_fee').getCell(2).value = 'Sale Value';
    rowOf(ws, 'hdr_sale').getCell(2).value = 'Sale Value';
    ws.spliceRows(rowOf(ws, 'hdr_when').number, 1); // row removed from the sheet
  });
  const diff = diffOurHeadersSheet(CONFIG, sheet.rows);
  assert.equal(diff.missing, 1);
  assert.ok(diff.items.every((x) => x.problems.some((p) => p.includes('would also be called'))));
});
