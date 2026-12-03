import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanupPlan, withCleanup } from '../lib/profitLoss/headerCleanup.js';
import { withMarketplaceHeaderLinks, linkOf } from '../lib/profitLoss/marketplaceHeaderLinks.js';
import { RESERVED_HEADER_IDS, validateGlobalConfig } from '../data/templateSchema.js';

// Template Settings › Header › Clean Up: the Our Headers with _ or - in their
// name that nothing uses go, with their sub headers and column mappings.

const h = (id, name, extra = {}) => ({ id, name, type: 'number', formula: '', ...extra });
function template() {
  return withMarketplaceHeaderLinks({
    headers: [
      h(RESERVED_HEADER_IDS.orderId, 'Order-Id', { type: 'text', reserved: true }),
      h(RESERVED_HEADER_IDS.transactionId, 'Transaction-Id', { type: 'text', reserved: true }),
      h('cancelled', 'Cancelled'), // no _ or - : not looked at
      h('raw_neft', 'FL_ORDERS_NEFT ID', { type: 'alphanumeric' }), // → "ORDERS_NEFT ID" + Flipkart_ORDERS_NEFT ID: unused
      h('ama_inv', 'AMA_GST_B2C_Invoice Date', { type: 'date' }), // no Amazon marketplace: an Our Header itself, unused
      h('ad_views', 'AD_Views'), // used by a formula
      h('ad_pct', 'AD_View To Click %', { type: 'formula', formula: '[AD_Views]*2' }), // has a formula
      h('shown', 'Seller_Orders_Reportsize', { type: 'text' }), // shown in a Tab
      h('total', 'Fee_Total'), // named in a Tab's Total row
      h('card', 'Card_Value'), // named in a Title Card
    ],
    titleCards: [{ id: 'tc', name: 'Card', mainValue: { type: 'formula', formula: 'SUM([Card_Value])' }, subValue: { type: 'formula', formula: '' } }],
    graphs: [],
    tabs: [{ id: 't', name: 'Main', headerIds: ['shown'], totals: { cancelled: { mode: 'formula', formula: '[Fee_Total]*1' } } }],
    overviewTabs: [],
    marketplaces: [{
      id: 'fl',
      name: 'Flipkart',
      fileSlots: [{ id: 's', label: 'Settled', sheets: [], mappings: [{ sheetHeader: 'NEFT ID', headerId: 'raw_neft', sheet: 'Orders' }, { sheetHeader: 'Order item ID', headerId: RESERVED_HEADER_IDS.orderId }] }],
    }],
  });
}

test('only the unused Our Headers with _ or - are offered — the used ones are kept, saying why', () => {
  const config = template();
  const plan = cleanupPlan(config);
  assert.deepEqual(plan.remove.map((x) => x.header.name).sort(), ['AMA_GST_B2C_Invoice Date', 'ORDERS_NEFT ID']);
  const neft = plan.remove.find((x) => x.header.name === 'ORDERS_NEFT ID');
  assert.deepEqual(neft.subs.map((s) => s.name), ['Flipkart_ORDERS_NEFT ID']);
  assert.equal(neft.mapped, 1);
  const why = Object.fromEntries(plan.keep.map((x) => [x.header.name, x.why.join(' · ')]));
  assert.match(why['Order-Id'], /built in/);
  assert.match(why['Transaction-Id'], /built in/);
  assert.match(why.AD_Views, /used in Header “AD_View To Click %” formula/);
  assert.match(why['AD_View To Click %'], /has a formula/);
  assert.match(why.Seller_Orders_Reportsize, /shown in Tab “Main”/);
  assert.match(why.Fee_Total, /Tab “Main” Total row/);
  assert.match(why.Card_Value, /Title Card “Card”/);
  assert.equal(why.Cancelled, undefined);
});

test('deleting takes the sub headers and their columns too, saves, and nothing comes back', () => {
  const config = template();
  const ids = cleanupPlan(config).remove.map((x) => x.header.id);
  const after = withMarketplaceHeaderLinks(withCleanup(config, ids));
  const names = after.headers.map((x) => x.name);
  for (const gone of ['ORDERS_NEFT ID', 'Flipkart_ORDERS_NEFT ID', 'AMA_GST_B2C_Invoice Date']) assert.ok(!names.includes(gone), gone);
  assert.deepEqual(after.marketplaces[0].fileSlots[0].mappings.map((m) => m.sheetHeader), ['Order item ID']);
  assert.equal(after.headers.length, config.headers.length - 3);
  assert.ok(after.headers.every((x) => !linkOf(x) || after.headers.some((b) => b.id === linkOf(x).headerId)));
  assert.deepEqual(validateGlobalConfig(after).errors, []);
  assert.equal(withMarketplaceHeaderLinks(after), after); // the rules make nothing again
  assert.deepEqual(cleanupPlan(after).remove, []);
});
