import test from 'node:test';
import assert from 'node:assert/strict';
import { bankNeftPlan, withBankNeft } from '../lib/profitLoss/bankSettlementNeft.js';

const old = (mp, cond = mp) => `IF(COUNT([Account Name], "${cond}*") > 0, SUM([${mp}_Order Wise Settlement])-SUM([Ads Cost]), 1/0)`;
const link = (marketplaceId, headerId) => ({ marketplaceLink: { marketplaceId, headerId } });
const config = () => ({
  marketplaces: [{ id: 'm', name: 'Meesho' }, { id: 'f', name: 'Flipkart' }, { id: 'a', name: 'Amazon' }],
  headers: [
    { id: 'bank', name: 'Bank Settlement', type: 'formula', formula: '=[Meesho_Bank Settlement]' },
    { id: 'mb', name: 'Meesho_Bank Settlement', type: 'formula', formula: old('Meesho'), ...link('m', 'bank') },
    { id: 'fb', name: 'Flipkart_Bank Settlement', type: 'formula', formula: old('Flipkart'), ...link('f', 'bank') },
    { id: 'ab', name: 'Amazon_Bank Settlement', type: 'formula', formula: old('Amazon', 'Meesho'), ...link('a', 'bank') },
    { id: 'neft', name: 'NEFT Wise Settlement', type: 'number' },
    { id: 'fneft', name: 'Flipkart_NEFT Wise Settlement', type: 'number', ...link('f', 'neft') },
  ],
});

test('Bank Settlement: NEFT Wise Settlement (no Ads Cost) where the marketplace has it; others kept; a wrong COUNT put right; done once', () => {
  const c = config();
  const plan = bankNeftPlan(c);
  const next = withBankNeft(c, plan);
  const f = (id) => next.headers.find((h) => h.id === id).formula;
  assert.equal(f('fb'), 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_NEFT Wise Settlement]), 1/0)');
  assert.equal(f('mb'), old('Meesho'));
  assert.equal(f('ab'), old('Amazon', 'Amazon'));
  assert.equal(f('bank'), '=[Meesho_Bank Settlement]');
  assert.equal(bankNeftPlan(next), null);
});
