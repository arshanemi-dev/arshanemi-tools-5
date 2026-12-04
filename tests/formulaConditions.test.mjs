import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEmptyGlobalConfig, makeHeader } from '../data/templateSchema.js';
import { aggregateCalls, describeCall, evaluateFormulaTyped } from '../lib/profitLoss/formula.js';
import { resolveTemplate, resolveTransactionRows } from '../lib/profitLoss/resolveTemplate.js';

// Formula conditions (lib/profitLoss/formula.js) and how a % column adds up
// in a group (lib/profitLoss/resolveTemplate.js).

test('a header named "1" no longer turns every 1 in a formula into a blank', () => {
  const rows = (name) => ({ Status: ['Cancelled', 'Delivered'] }[name] ?? null);
  const run = (f, names) => evaluateFormulaTyped(f, { 1: 7 }, names, rows).value;
  assert.equal(run('5 - 1', ['Status', '1']), 4);
  assert.equal(run('COUNT([Status], "Cancelled") * 10', ['Status', '1']), 10); // the COUNT came to 1
  assert.equal(run('IF(COUNT([Status], "Cancelled") > 0, 3, 1/0)', ['Status', '1']), 3);
  assert.equal(run('[1] + 2', ['Status', '1']), 9); // in brackets it is still the header
});

test('SUM / COUNT with several conditions, "=" blank, "<>" has a value, "<>A" not A, COUNTUNIQUE once per order', () => {
  const rows = [
    { O: 'a', P: 100, D: 300, T: 'X', S: 'Delivered' }, { O: 'a', P: 100, D: 0, T: 'X2', S: '' },
    { O: 'b', P: 100, D: 250, T: 'X', S: 'Return' }, { O: 'c', P: 100, D: '', T: '', S: 'DELIVERED' }, { O: 'd', P: 50, D: '', T: null, S: 'CANCELLED' },
  ];
  const names = ['O', 'P', 'D', 'T', 'S'];
  const run = (f) => evaluateFormulaTyped(f, {}, names, rows).value;
  assert.equal(run('COUNT([O])'), 5);
  assert.equal(run('COUNTUNIQUE([O])'), 4); // a on 2 rows counts once
  assert.equal(run('SUM([P], [T], "=")'), 150);
  assert.equal(run('SUM([P], [T], "<>")'), 300);
  assert.equal(run('SUM([P], [T], "=", [S], "Delivered")'), 100); // both must hold — DELIVERED is Delivered
  assert.equal(run('SUM([P], [D], "<>0")'), 200); // the sale rows only
  assert.equal(run('COUNTUNIQUE([O], [S], "Delivered", "Return")'), 3);
  assert.equal(run('SUM([P], [S], "Delivered", [T], "X", [D], "300")'), 100);
  assert.equal(run('COUNT([S], "<>Delivered")'), 2); // Return and CANCELLED — DELIVERED is Delivered, a blank isn't counted
});

test('a call with several conditions is described in words', () => {
  const said = (f) => aggregateCalls(f).map(describeCall).join(' ');
  assert.equal(said('SUM([P], [T], "=", [S], "Delivered")'), 'Adds up P — only rows where T is blank and S is “Delivered”.');
  assert.equal(said('SUM([P], [D], "<>0")'), 'Adds up P — only rows where D is not “0”.');
  assert.match(said('COUNTUNIQUE([O])'), /different O values/);
});

test('a % column in a group is the average of its rows, not their sum', () => {
  const gst = { ...makeHeader({ name: 'GST Rate', type: 'number', source: 'manual' }), format: 'pct' };
  const sale = { ...makeHeader({ name: 'Sale', type: 'number', source: 'manual' }), format: 'money' };
  const config = { ...makeEmptyGlobalConfig(), headers: [gst, sale] };
  const row = (id, rate, amount) => ({ rowId: id, orderId: id, sku: 'S1', company: 'Meesho_A', meta: { 'GST Rate': rate, Sale: amount } });
  const out = resolveTemplate(config, { canonicalRows: [row('a', 5, 100), row('b', 5, 200), row('c', 12, 300)] });
  const cell = (h) => out.tableRows[0].cells[h.id].raw;
  assert.equal(cell(gst), 7.333333); // (5 + 5 + 12) / 3 — not 22
  assert.equal(cell(sale), 600); // an amount still adds up
});

test('a % column filled from its marketplace header is the average of the rows in every table (Upload File & Cost Sheet showed 270%)', () => {
  const main = { ...makeHeader({ name: 'GST Rate', type: 'number', source: 'manual' }), format: 'pct' };
  const sub = { ...makeHeader({ name: 'Meesho_GST Rate', type: 'number', source: 'manual' }), format: 'pct', marketplaceLink: { headerId: main.id, marketplaceId: 'mp_ms' } };
  const config = { ...makeEmptyGlobalConfig(), headers: [{ ...main, fromHeaders: [sub.id] }, sub] };
  const row = (id, rate) => ({ rowId: id, orderId: id, sku: 'S1', company: 'Meesho_A', meta: { 'Meesho_GST Rate': rate } });
  const rows = [5, 5, 5, 12].map((r, i) => row(`o${i}`, r));
  // One row per SKU + Size + Account (a tab like Upload File & Cost Sheet) — the rows' rates averaged.
  const out = resolveTransactionRows(config, { canonicalRows: rows, everyRow: true, rowKeyIds: [] });
  assert.equal(out.rows.length, 1);
  assert.equal(out.rows[0].cells[main.id].raw, 6.75); // (5 + 5 + 5 + 12) / 4 — not 27
  // A header set to Sum still adds up.
  const summed = resolveTransactionRows({ ...config, headers: [{ ...main, fromHeaders: [sub.id], combine: 'sum' }, sub] }, { canonicalRows: rows, everyRow: true, rowKeyIds: [] });
  assert.equal(summed.rows[0].cells[main.id].raw, 27);
});
