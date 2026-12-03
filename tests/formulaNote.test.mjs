import test from 'node:test';
import assert from 'node:assert/strict';
import { joinFormulaText, splitFormulaText } from '../lib/profitLoss/formulaNote.js';

// Header › New: a formula cell is two lines — "// a note for you", then the formula.

test('the // lines are the note, the rest the formula', () => {
  assert.deepEqual(splitFormulaText('// Description: counts Meesho\'s cancelled orders\nCOUNT([Meesho_Status], "Cancelled")'), {
    note: 'Description: counts Meesho\'s cancelled orders',
    formula: 'COUNT([Meesho_Status], "Cancelled")',
  });
  assert.deepEqual(splitFormulaText('[A]-[B]'), { note: '', formula: '[A]-[B]' });
  assert.deepEqual(splitFormulaText('// just a note'), { note: 'just a note', formula: '' });
  // Windows line breaks, spaces, a formula over two lines, a note over two
  assert.deepEqual(splitFormulaText('  //  first\r\n// second\r\n[A]\r\n  - [B]  '), { note: 'first second', formula: '[A] - [B]' });
  assert.deepEqual(splitFormulaText(''), { note: '', formula: '' });
});

test('joined back, it reads the same', () => {
  assert.equal(joinFormulaText('counts cancelled', 'COUNT([S], "C")'), '// counts cancelled\nCOUNT([S], "C")');
  assert.equal(joinFormulaText('', '[A]'), '[A]');
  assert.equal(joinFormulaText('only a note', ''), '// only a note');
  const text = joinFormulaText('a note', '[A]/[B]');
  assert.deepEqual(splitFormulaText(text), { note: 'a note', formula: '[A]/[B]' });
});
