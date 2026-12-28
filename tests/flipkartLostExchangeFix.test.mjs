import test from 'node:test';
import assert from 'node:assert/strict';
import { flipkartLostExchangePlan, withFlipkartLostExchangeFix, flipkartExchangeFormula, flipkartLostFormula } from '../lib/profitLoss/flipkartLostExchangeFix.js';
import { evaluateFormula } from '../lib/profitLoss/formula.js';

const mk = (id, name, extra = {}) => ({ id, name, type: 'number', format: 'money', formula: '', ...extra });
const link = (headerId) => ({ marketplaceLink: { headerId, marketplaceId: 'fk' } });
const NET = '[Flipkart_Delivered]-[Flipkart_Customer Return]-[Flipkart_Exchange]-[Flipkart_Lost]';
const SHEET = ['Order item ID', 'Protection Fund (Rs.)', 'Additional Information', 'Return Type', 'Item Return Status'];

const config = () => ({
  headers: [
    mk('ex', 'Exchange'), mk('lo', 'Lost'), mk('ne', 'Net Order'), mk('cl', 'Claim Amount'),
    mk('fex', 'Flipkart_Exchange', { type: 'formula', format: 'int', formula: 'COUNTUNIQUE([Order-Id], [Flipkart_Return Type], "*replace*")', ...link('ex') }),
    mk('flo', 'Flipkart_Lost', { type: 'formula', formula: 'COUNTUNIQUE([Order-Id], [Flipkart_Status], "Lost")', ...link('lo') }),
    mk('fne', 'Flipkart_Net Order', { type: 'formula', format: 'int', formula: NET, description: 'All Orders − Customer Return − Exchange − Lost', ...link('ne') }),
    mk('fcl', 'Flipkart_Claim Amount', link('cl')),
  ],
  marketplaces: [{ id: 'fk', name: 'Flipkart', fileSlots: [
    { id: 's0', label: 'Order report', sheets: [{ name: 'Orders', headers: ['order_item_id'] }], mappings: [] },
    { id: 's1', label: 'Settled', sheets: [{ name: 'Orders', headers: SHEET }], mappings: [{ sheet: 'Orders', headerId: 'fcl', sheetHeader: 'Protection Fund (Rs.)' }] },
  ] }],
});

test('Apply: two headers made and mapped, three formulas set, then nothing left', () => {
  const before = config();
  const plan = flipkartLostExchangePlan(before);
  assert.deepEqual(plan.columns, ['Additional Information', 'Item Return Status']);
  assert.equal(plan.problem, '');
  const after = withFlipkartLostExchangeFix(before);
  const by = (n) => after.headers.find((h) => h.name === n);
  assert.equal(by('Flipkart_Exchange').formula, flipkartExchangeFormula());
  assert.equal(by('Flipkart_Lost').formula, flipkartLostFormula());
  assert.equal(by('Flipkart_Lost').format, 'int');
  assert.equal(by('Flipkart_Net Order').formula, '[Flipkart_Delivered]-[Flipkart_Customer Return]-[Flipkart_Lost]');
  assert.equal(by('Flipkart_Net Order').description, 'All Orders − Customer Return − Lost');
  const maps = after.marketplaces[0].fileSlots[1].mappings;
  for (const c of plan.columns) {
    assert.equal(by(`Flipkart_${c}`).type, 'text');
    assert.ok(maps.some((m) => m.headerId === by(`Flipkart_${c}`).id && m.sheetHeader === c));
  }
  assert.deepEqual(after.marketplaces[0].fileSlots[0].mappings, []);
  assert.equal(flipkartLostExchangePlan(after), null);
  assert.equal(withFlipkartLostExchangeFix(after), after);
  assert.deepEqual(before, config(), 'the config given is not changed');
});

test('a missing column: a problem, and nothing changed', () => {
  const c = config();
  c.marketplaces[0].fileSlots[1].sheets[0].headers = ['Return Type'];
  assert.match(flipkartLostExchangePlan(c).problem, /Additional Information/);
  assert.equal(withFlipkartLostExchangeFix(c), c);
  assert.equal(flipkartLostExchangePlan({ headers: [] }), null);
});

test('the formulas count each order once; a claim for a product that came back is not Lost', () => {
  const row = (id, info, claim, status) => ({ 'Account Name': 'Flipkart_X', 'Order-Id': id, 'Flipkart_Additional Information': info, 'Flipkart_Claim Amount': claim, 'Flipkart_Item Return Status': status });
  const rows = [
    row('A', 'REPLACEMENT_ITEM', 0, 'NA'), row('A', 'REPLACEMENT_ITEM', 0, 'NA'), row('B', 'NA', 252, 'Expect Product'),
    row('C', 'NA', 211.6, 'Product Delivered'), row('D', 'NA', 0, 'Expect Product'), row('E', 'NA', 90, "Don't Expect Product"), row('F', '', '', ''),
  ];
  assert.equal(evaluateFormula(flipkartExchangeFormula(), {}, Object.keys(rows[0]), rows), 1);
  assert.equal(evaluateFormula(flipkartLostFormula(), {}, Object.keys(rows[0]), rows), 1);
});
