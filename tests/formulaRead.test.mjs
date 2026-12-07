import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formulaReadProblem } from '@/lib/profitLoss/formula';
import { AGGREGATE_BUILTIN_NAMES, makeEmptyGlobalConfig, makeHeader, validateGlobalConfig } from '@/data/templateSchema';

const NAMES = ['Account Name', 'Flipkart_Dispatch Amount', 'Flipkart_Return Amount', 'Flipkart_TDS In', 'Flipkart_Claim Amount',
  'Final P&L', 'Dispatch Order', 'P&L', 'Status', 'Product Cost', 'Transaction-Id', 'Order Date', ...AGGREGATE_BUILTIN_NAMES];
const read = (f) => formulaReadProblem(f, NAMES);

test('the Flipkart_Net Sales formula an edit left broken is caught', () => {
  const broken = 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0) In])-SUM([Flipkart_TDS In])-SUM([Flipkart_Claim Amount]), 1/0)';
  assert.match(read(broken), /Can’t read “In\]”/);
  assert.equal(read('IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0)'), '');
});

test('formulas written the ways the template writes them read fine', () => {
  for (const f of [
    '[P&L]',
    '=[Final P&L]',
    '[Final P&L]/[Dispatch Order]',
    '([Final P&L]*100)/TOTAL([Final P&L])',
    'SUM([Product Cost], [Transaction-Id], "<>", [Status], "Cancelled", "RTO")',
    'IF([Final P&L] > 0, [Final P&L], 0)',
    'ROUND(ABS([Final P&L]) * 18%, 2)',
    'TODAY() - [Order Date]',
    'Final P&L - P&L', // bare names
    '[Final P&L] − [P&L]', // a phone's minus
    '1/0',
  ]) assert.equal(read(f), '', f);
});

test('what can’t be read says why', () => {
  assert.match(read('[Final P&L] + "abc"'), /Can’t read “"abc"”/, 'text in quotes outside SUM / COUNT is never read');
  assert.match(read('([Final P&L] + 1'), /doesn’t add up/, 'a "(" not closed');
  assert.match(read('[Final P&L] + 1)'), /doesn’t add up/, 'an extra ")"');
  assert.match(read('[Final P&L] *'), /doesn’t add up/, 'an operator with nothing after it');
  assert.match(read('IF([P&L] > 0)'), /doesn’t add up/, 'IF needs 2 or 3 parts');
  assert.equal(read(''), '');
  assert.equal(read('[Not A Header] + 1'), '', 'an unknown [name] is said elsewhere (“Not a header”)');
});

test('Save New Version refuses a formula that can’t be read — headers, Title Cards, Total rules', () => {
  const cfg = makeEmptyGlobalConfig();
  const pl = makeHeader({ name: 'P&L', type: 'number' });
  const bad = { ...makeHeader({ name: 'Net Sales', type: 'formula' }), formula: '[P&L] + 1) In])' };
  cfg.headers = [...cfg.headers, pl, bad];
  let res = validateGlobalConfig(cfg);
  assert.equal(res.ok, false);
  assert.ok(res.errors.some((e) => /header "Net Sales" formula: Can’t read/.test(e)), res.errors.join(' | '));

  bad.formula = '[P&L] + 1';
  assert.equal(validateGlobalConfig(cfg).ok, true, validateGlobalConfig(cfg).errors.join(' | '));

  cfg.overviewTabs = [{ id: 'ov', name: 'Meesho', headerIds: [pl.id], hierarchyHeaderIds: [cfg.headers[0].id], totals: { [pl.id]: { mode: 'formula', formula: '[P&L] /' } } }];
  res = validateGlobalConfig(cfg);
  assert.ok(res.errors.some((e) => /overview tab "Meesho" Total rule of "P&L"/.test(e)), res.errors.join(' | '));
});
