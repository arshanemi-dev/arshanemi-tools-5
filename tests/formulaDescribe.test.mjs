import test from 'node:test';
import assert from 'node:assert/strict';
import { describeFormula } from '../lib/profitLoss/formulaDescribe.js';

// The short line above a formula with no // note of its own (Header › New).
const say = (f, prefix = 'Meesho_') => describeFormula(f, { prefix });

test('counts, sums and the rest in words', () => {
  assert.equal(say('COUNT([Order-Id])'), 'Count of Order-Id');
  assert.equal(say('COUNT([Meesho_Status], "Cancelled")'), 'Count where Status is Cancelled');
  assert.equal(say('COUNT([Myntra_Status], "C", "Cancelled")', 'Myntra_'), 'Count where Status is C or Cancelled');
  assert.equal(say('COUNT([Flipkart_Status], "*Exchange*")', 'Flipkart_'), 'Count where Status is …Exchange…');
  assert.equal(say('SUM([Meesho_Settlement], [Meesho_Status], "Delivered")'), 'Sum of Settlement where Status is Delivered');
  assert.equal(say('COUNT([Meesho_Qty], [Meesho_Status])'), 'Count of Qty where Status has a value');
  assert.equal(say('AVG([Product GST %])', ''), 'Average Product GST %');
});

test('the shapes: a % of, minus, plus, ÷, the same as', () => {
  assert.equal(say('([Meesho_Customer Return]*100)/[Meesho_Dispatch Order]'), 'Customer Return as a % of Dispatch Order');
  assert.equal(say('=[Meesho_Customer Return]*100/[Meesho_Delivered]'), 'Customer Return as a % of Delivered');
  assert.equal(say('[Meesho_RTO]/[Meesho_Dispatch Order]*100'), 'RTO as a % of Dispatch Order');
  assert.equal(say('([Meesho_Final P&L]*100)/TOTAL([Meesho_Final P&L])'), 'Final P&L as a % of total Final P&L');
  assert.equal(say('[Meesho_All Orders]-[Meesho_Cancelled]'), 'All Orders minus Cancelled');
  assert.equal(say('[Meesho_Delivered]-[Meesho_Customer Return]-[Meesho_Exchange]-[Meesho_Lost]'), 'Delivered minus Customer Return, Exchange and Lost');
  assert.equal(say('[Meesho_Forward Shipping Cost]+[Meesho_Return Shipping Cost]'), 'Forward Shipping Cost plus Return Shipping Cost');
  assert.equal(say('[A]+[B]+[C]', ''), 'A, B and C added up');
  assert.equal(say('TOTAL([Meesho_Final P&L])/[Meesho_Dispatch Order]'), 'Total Final P&L ÷ Dispatch Order');
  assert.equal(say('[Meesho_P&L Before Tax]'), 'Same as P&L Before Tax');
});

test('anything else, symbol by symbol — a dash inside a name stays a dash', () => {
  assert.equal(say('(([Product Cost]*[Product GST %])/100)+[Product Cost]', ''), '((Product Cost × Product GST %) ÷ 100) + Product Cost');
  assert.equal(say('COUNT([Order-Id])*2-[Meesho_Lost]'), 'Count of Order-Id × 2 − Lost');
  assert.equal(say('IF([Meesho_P&L] > 0, [Meesho_P&L], 0)'), 'If (P&L > 0, P&L, 0)');
  assert.equal(say(''), '');
  // another marketplace's names keep their prefix
  assert.equal(say('[Flipkart_Cancelled]'), 'Same as Flipkart_Cancelled');
});
