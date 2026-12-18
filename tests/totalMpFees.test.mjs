import test from 'node:test';
import assert from 'node:assert/strict';
import { totalMpFeesPlan, withTotalMpFees } from '../lib/profitLoss/totalMpFees.js';

test('MP Fees Order Wise becomes Total MP Fees; the old raw Total MP Fees stays as MP Fees (Sheet), hidden', () => {
  const link = (headerId) => ({ marketplaceLink: { headerId, marketplaceId: 'fk' } });
  const config = {
    headers: [
      { id: 'old', name: 'MP Fees Order Wise', formula: '=[Flipkart_MP Fees Order Wise]' },
      { id: 'oldFk', name: 'Flipkart_MP Fees Order Wise', formula: 'SUM([Flipkart_Total MP Fees])-SUM([Ship])', ...link('old') },
      { id: 'raw', name: 'Total MP Fees' },
      { id: 'rawFk', name: 'Flipkart_Total MP Fees', ...link('raw') },
      { id: 'gst', name: 'GST', formula: '[MP Fees Order Wise]*0.18' },
    ],
    titleCards: [{ id: 'c', name: 'MP Fees', mainValue: { formula: '[MP Fees Order Wise]' } }],
    overviewTabs: [{ id: 'o', name: 'Flipkart', headerIds: ['old'] }],
  };
  assert.equal(totalMpFeesPlan(config).steps.length, 4);
  const next = withTotalMpFees(config);
  const by = Object.fromEntries(next.headers.map((h) => [h.id, h]));
  assert.equal(by.old.name, 'Total MP Fees');
  assert.equal(by.old.formula, '=[Flipkart_Total MP Fees]');
  assert.equal(by.oldFk.name, 'Flipkart_Total MP Fees');
  assert.equal(by.oldFk.formula, 'SUM([Flipkart_MP Fees (Sheet)])-SUM([Ship])'); // still reads the raw fee, not itself
  assert.equal(by.raw.name, 'MP Fees (Sheet)');
  assert.equal(by.rawFk.name, 'Flipkart_MP Fees (Sheet)');
  assert.ok(by.raw.isHidden && by.rawFk.isHidden);
  assert.equal(by.gst.formula, '[Total MP Fees]*0.18');
  assert.equal(next.titleCards[0].mainValue.formula, '[Total MP Fees]');
  assert.deepEqual(next.overviewTabs[0].headerIds, ['old']); // the same column, now named Total MP Fees
  assert.equal(totalMpFeesPlan(next), null);
});
