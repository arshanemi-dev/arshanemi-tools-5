import test from 'node:test';
import assert from 'node:assert/strict';
import { RESERVED_HEADER_IDS } from '../data/templateSchema.js';
import { settlementSplitPlan, withSettlementSplit } from '../lib/profitLoss/settlementSplit.js';

const link = (marketplaceId, headerId) => ({ marketplaceLink: { marketplaceId, headerId } });
const config = () => ({
  marketplaces: [
    { id: 'm', name: 'Meesho', fileSlots: [{ id: 's0', mappings: [{ sheet: 'Pay', headerId: 'mows', sheetHeader: 'Final' }] }] },
    { id: 'f', name: 'Flipkart', fileSlots: [{ id: 's1', mappings: [
      { sheet: 'Orders', headerId: RESERVED_HEADER_IDS.orderId, sheetHeader: 'Order item ID' },
      { sheet: 'Orders', headerId: 'fows', sheetHeader: 'Bank Settlement Value' },
      { sheet: 'Orders', headerId: 'fneft', sheetHeader: 'Bank Settlement Value' },
      { sheet: 'Ads', headerId: 'fows', sheetHeader: 'Settlement Value' },
      { sheet: 'Ads', headerId: 'fneft', sheetHeader: 'Settlement Value' },
      { sheet: 'Storage_Recall', headerId: 'fows', sheetHeader: 'Settlement Value' },
      { sheet: 'Storage_Recall', headerId: 'fneft', sheetHeader: 'Settlement Value' },
    ] }] },
  ],
  headers: [
    { id: 'ows', name: 'Order Wise Settlement', type: 'number' },
    { id: 'mows', name: 'Meesho_Order Wise Settlement', type: 'number', ...link('m', 'ows') },
    { id: 'fows', name: 'Flipkart_Order Wise Settlement', type: 'number', ...link('f', 'ows') },
    { id: 'neft', name: 'NEFT Wise Deductions', type: 'number' },
    { id: 'fneft', name: 'Flipkart_NEFT Wise Deductions', type: 'number', ...link('f', 'neft') },
    { id: 'bank', name: 'Bank/NEFT Settlement', type: 'number' },
    { id: 'mbank', name: 'Meesho_Bank/NEFT Settlement', type: 'formula', formula: 'X', ...link('m', 'bank') },
    { id: 'fbank', name: 'Flipkart_Bank/NEFT Settlement', type: 'formula', formula: 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_NEFT Wise Deductions]), 1/0)', ...link('f', 'bank') },
  ],
});

test('Order Wise Settlement = order lines, NEFT Wise Deductions = the rest, Bank/NEFT = both; Meesho untouched; done once', () => {
  const c = config();
  const next = withSettlementSplit(c, settlementSplitPlan(c));
  const maps = next.marketplaces[1].fileSlots[0].mappings.map((m) => `${m.sheet}:${m.headerId}`);
  assert.deepEqual(maps, [`Orders:${RESERVED_HEADER_IDS.orderId}`, 'Orders:fows', 'Ads:fneft', 'Storage_Recall:fneft']);
  assert.deepEqual(next.marketplaces[0], c.marketplaces[0]);
  const f = (id) => next.headers.find((h) => h.id === id).formula;
  assert.equal(f('fbank'), 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Order Wise Settlement]) + SUM([Flipkart_NEFT Wise Deductions]), 1/0)');
  assert.equal(f('mbank'), 'X');
  assert.equal(settlementSplitPlan(next), null);
});
