import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFormulaTyped } from '../lib/profitLoss/formula.js';
import { fmtTyped } from '../lib/profitLoss/fmt.js';
import { DEMO, DEMO_NAMES, FORMULA_GUIDE, formulaWarnings, mappingInfo, templateFormulaReport } from '../lib/profitLoss/formulaGuide.js';

// Every example in "Headers Formula Info" is worked out with the real engine
// — what the guide says a formula shows is what the dashboard shows.
const shown = (formula, format) => {
  const { value, kind } = evaluateFormulaTyped(formula, DEMO.scope, DEMO_NAMES, DEMO.rows, {
    kindOf: (name) => (DEMO.dates.includes(name) ? 'date' : null),
    now: DEMO.now,
    totals: DEMO.totals,
  });
  return fmtTyped(value, kind, format || 'money');
};

test('every section has at least 4 examples', () => {
  for (const s of FORMULA_GUIDE) assert.ok(s.examples.length >= 4, s.title);
});

for (const section of FORMULA_GUIDE) {
  test(`guide examples work as written — ${section.title}`, () => {
    for (const ex of section.examples) assert.equal(shown(ex.formula, ex.format), ex.show, ex.formula);
  });
}

const H = (name, extra = {}) => ({ id: `h_${name}`, name, type: 'number', ...extra });
const HEADERS = [
  H('&MS Dispatch Order', { type: 'formula', formula: '[&MS All Orders]-[&MS Cancelled]' }),
  H('&MS All Orders', { type: 'formula', formula: 'COUNT([Order-Id])' }),
  H('&MS Cancelled', { type: 'formula', formula: 'COUNT([&MS Status], "Cancelled")' }),
  H('&MS Status', { type: 'text' }),
  H('Order-Id', { type: 'text' }),
  H('&FL Customer Return'),
  H('&MS Customer Return', { type: 'formula', formula: 'COUNT([&MS Status], "Return")' }),
];

test('flags the mistakes seen on real templates', () => {
  const warn = (formula, extra = {}) => formulaWarnings({ id: 'x', name: 'X', type: 'formula', formula, ...extra }, HEADERS, () => 'grp_ms');
  assert.match(warn('[&MS Dispatch Order]/TOTAL[&MS All Orders]').join(' '), /round brackets/);
  assert.match(warn('[&MS Dispatch Order]/TOTAL([&MS All Orders])', { format: 'pct' }).join(' '), /without ×100/);
  assert.match(warn('[&MS Dispatch Ordr]*2').join(' '), /\[&MS Dispatch Ordr\] is not a header/);
  assert.match(warn('IF([&MS Status] = "Return", 1, 0)').join(' '), /Comparing with text/);
  // …but a SUM / COUNT filter value — "=" (blank), "<>Cancelled" — is no comparison
  assert.deepEqual(warn('SUM([&MS Dispatch Order], [Order-Id], "=", [&MS Status], "<>Cancelled")'), []);
  assert.match(warn('[&MS Dispatch Order]', { name: '&MS Dispatch Contribution %' }).join(' '), /Contribution/);
  // Fine as written: nothing to say.
  assert.deepEqual(warn('([&MS Dispatch Order]*100)/TOTAL([&MS All Orders])', { format: 'pct', name: '&MS Dispatch Contribution %' }), []);
  assert.deepEqual(warn('COUNT([&MS Status], "Return")'), []);
});

test('a sub header with a value on every row, mapped before others, is flagged', () => {
  // A COUNT gives 0 — a value — on other marketplaces' rows: they stop there.
  const bad = mappingInfo(H('Customer Return', { fromHeaders: ['h_&MS Customer Return', 'h_&FL Customer Return'] }), HEADERS);
  assert.match(bad.warnings.join(' '), /&MS Customer Return gives 0 .* never reach &FL Customer Return\. Move &MS Customer Return to the end/);
  const good = mappingInfo(H('Customer Return', { fromHeaders: ['h_&FL Customer Return', 'h_&MS Customer Return'] }), HEADERS);
  assert.deepEqual(good.warnings, []);
  assert.match(good.shows, /exactly the value/);
});

test('a % sub header is blank on other rows (0 ÷ 0), so its place is fine', () => {
  const headers = [...HEADERS, H('&MS Return %', { type: 'formula', formula: '([&MS Customer Return]*100)/[&MS All Orders]' }), H('&FL Return %')];
  const info = mappingInfo(H('Return %', { fromHeaders: ['h_&MS Return %', 'h_&FL Return %'] }), headers);
  assert.deepEqual(info.warnings, []);
});

test('two sub headers with a value on every row: only the first is ever used', () => {
  const headers = [...HEADERS, H('&FL All Orders', { type: 'formula', formula: 'COUNT([Order-Id])' })];
  const info = mappingInfo(H('All Orders', { fromHeaders: ['h_&MS All Orders', 'h_&FL All Orders'] }), headers);
  assert.match(info.warnings.join(' '), /only the first of them is ever used/);
});

test('formula text kept on a Number header is noted as not used', () => {
  const info = mappingInfo(H('Customer Return', { formula: '=[&MS Customer Return]', fromHeaders: ['h_&FL Customer Return'] }), HEADERS);
  assert.match(info.notes.join(' '), /not used, because its type is Number/);
});

test('the template report lists formula and mapped headers, and filters', () => {
  const headers = [...HEADERS, H('Customer Return', { fromHeaders: ['h_&FL Customer Return', 'h_&MS Customer Return'] })];
  const all = templateFormulaReport(headers);
  assert.equal(all.formulas.length, 4);
  assert.equal(all.mapped.length, 1);
  const some = templateFormulaReport(headers, { query: 'cancelled' });
  assert.deepEqual(some.formulas.map((f) => f.header.name), ['&MS Dispatch Order', '&MS Cancelled']);
});
