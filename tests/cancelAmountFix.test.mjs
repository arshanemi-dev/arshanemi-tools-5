import test from 'node:test';
import assert from 'node:assert/strict';
import { cancelAmountPlan, withCancelAmount } from '../lib/profitLoss/cancelAmountFix.js';

const mk = (id, name, extra = {}) => ({ id, name, type: 'number', format: 'money', formula: '', ...extra });
const link = (headerId, marketplaceId) => ({ marketplaceLink: { headerId, marketplaceId } });

function config() {
  return {
    headers: [
      mk('cancel', 'Cancel Amount'),
      mk('fkCancel', 'Flipkart_Cancel Amount', link('cancel', 'fk')),
      mk('mCancel', 'Meesho_Cancel Amount', link('cancel', 'me')),
      mk('fkSale', 'Flipkart_Dispatch Amount', link('disp', 'fk')),
      mk('fkRt', 'Flipkart_Return Type', { type: 'text', ...link('rt', 'fk') }),
      mk('mSt', 'Meesho_Status', { type: 'text', ...link('st', 'me') }),
    ],
    marketplaces: [
      { id: 'fk', name: 'Flipkart', fileSlots: [{ id: 's1', label: 'Settled', sheets: [{ name: 'Orders', headers: ['Sale Amount (Rs.)', 'Return Type', 'Total Offer'] }], mappings: [
        { sheet: 'Orders', headerId: 'fkSale', sheetHeader: 'Sale Amount (Rs.)' },
        { sheet: 'Orders', headerId: 'fkRt', sheetHeader: 'Return Type' },
        { sheet: 'Orders', headerId: 'fkCancel', sheetHeader: 'Total Offer' },
      ] }] },
      { id: 'me', name: 'Meesho', fileSlots: [{ id: 's2', label: 'Order File', sheets: [{ name: 'Sheet1', headers: ['Reason for Credit Entry', 'Supplier Listed Price (Incl. GST + Commission)'] }], mappings: [
        { sheet: 'Sheet1', headerId: 'mSt', sheetHeader: 'Reason for Credit Entry' },
      ] }] },
    ],
  };
}

test('Cancel Amount: Flipkart Logistics Return Sale Amount, Meesho Cancelled Listed Price', () => {
  const before = config();
  const plan = cancelAmountPlan(before);
  assert.ok(plan && plan.steps.length >= 3);
  const after = withCancelAmount(before);
  const byName = (n) => after.headers.find((h) => h.name === n);
  assert.equal(byName('Flipkart_Cancel Amount').formula, 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount], [Flipkart_Return Type], "Logistics Return"), 1/0)');
  assert.equal(byName('Flipkart_Cancel Amount').type, 'formula');
  const listed = byName('Meesho_Supplier Listed Price');
  assert.ok(listed && byName('Supplier Listed Price')?.isHidden);
  assert.equal(byName('Meesho_Cancel Amount').formula, 'IF(COUNT([Account Name], "Meesho*") > 0, SUM([Meesho_Supplier Listed Price], [Meesho_Status], "Cancelled"), 1/0)');
  const meMaps = after.marketplaces.find((m) => m.id === 'me').fileSlots[0].mappings;
  assert.ok(meMaps.some((m) => m.headerId === listed.id && m.sheet === 'Sheet1' && m.sheetHeader === 'Supplier Listed Price (Incl. GST + Commission)'));
  const fkMaps = after.marketplaces.find((m) => m.id === 'fk').fileSlots[0].mappings;
  assert.ok(!fkMaps.some((m) => m.headerId === 'fkCancel'), 'the old Total Offer mapping is gone');
  assert.equal(cancelAmountPlan(after), null, 'nothing left after Apply');
  assert.equal(withCancelAmount(after).headers.length, after.headers.length, 'Apply twice adds nothing');
});

test('Cancel Amount: no Cancel Amount header → nothing to do', () => {
  const c = config();
  c.headers = c.headers.filter((h) => !/cancel/i.test(h.name));
  assert.equal(cancelAmountPlan(c), null);
});
