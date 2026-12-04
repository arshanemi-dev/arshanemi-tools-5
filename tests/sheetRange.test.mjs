import test from 'node:test';
import assert from 'node:assert/strict';
import { fitSheetRanges, sheetBase } from '../lib/sheet/sheetLayout.js';

// A file that says its sheet is smaller than it is (a Flipkart Order Report
// says "A1:AM1" over 700 rows) — lib/sheet/sheetLayout.js fitSheetRanges.

const cell = (v) => ({ t: typeof v === 'number' ? 'n' : 's', v });

test('a sheet that says it is one line long but holds more is read in full', () => {
  const ws = {
    '!ref': 'A1:B1', // what the file says
    A1: cell('order_id'), B1: cell('sku'),
    A2: cell('OD1'), B2: cell('S1'),
    A3: cell('OD2'), B3: cell('S2'), C3: cell('extra'),
  };
  const wb = { SheetNames: ['Orders'], Sheets: { Orders: ws } };
  assert.equal(sheetBase(ws, wb).matrix.length, 1); // before: only the column names
  fitSheetRanges(wb);
  assert.equal(ws['!ref'], 'A1:C3');
  assert.deepEqual(sheetBase(ws, wb).matrix.map((line) => line[0]), ['order_id', 'OD1', 'OD2']);
});

test('a sheet whose size is right is left exactly as it is', () => {
  // Data from B2 — it still starts at B2, so saved header lines keep pointing at the same place.
  const ws = { '!ref': 'B2:C3', B2: cell('a'), C2: cell('b'), B3: cell(1), C3: cell(2), '!merges': [] };
  const wb = { SheetNames: ['S'], Sheets: { S: ws } };
  fitSheetRanges(wb);
  assert.equal(ws['!ref'], 'B2:C3');
  // A sheet with no stated size but cells gets one; an empty one stays empty.
  const bare = { A1: cell('x'), B2: cell('y') };
  const empty = {};
  fitSheetRanges({ SheetNames: ['bare', 'empty'], Sheets: { bare, empty } });
  assert.equal(bare['!ref'], 'A1:B2');
  assert.equal(empty['!ref'], undefined);
});
