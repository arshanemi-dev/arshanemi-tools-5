import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withFixedHeaders } from '@/data/fixedHeaders';
import { validateGlobalConfig } from '@/data/templateSchema';
import { resolveTemplate } from '@/lib/profitLoss/resolveTemplate';
import { lowSettlementTabPlan, withLowSettlementTab } from '@/lib/profitLoss/lowSettlementTab';
import { canTakeMarketplaceHeaders, withAllMarketplaceHeaders, withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Low Settlement Order-Id (lib/profitLoss/lowSettlement.js) and the Claim &
// Low Settlement tab change (lowSettlementTab.js).

const h = (id, name, extra = {}) => ({ id, name, type: 'text', format: 'text', formula: '', ...extra });
function template() {
  return withFixedHeaders({
    headers: [
      h('hdr_order_id', 'Order-Id'),
      h('hdr_transaction_id', 'Transaction-Id'),
      h('st', 'Status'),
      h('rt', 'Return Type'),
      h('ows', 'Order Wise Settlement', { type: 'number', format: 'money' }),
    ],
    marketplaces: [{ id: 'ms', name: 'Meesho', fileSlots: [] }],
    tabs: [],
    overviewTabs: [{ id: 'cl', name: 'Claim & Low Settlement', headerIds: ['st', 'ows'], hierarchyHeaderIds: ['hdr_order_id', 'hdr_transaction_id'], titleCardIds: [], graphIds: [], totals: {} }],
    titleCards: [],
    graphs: [],
  });
}
const edited = (c) => withAllMarketplaceHeaders(withMarketplaceHeaderLinks(c));

// One payment row of an order.
const row = (orderId, paid, { txn = 'T1', status = 'Delivered', ret = '', cost = 300, min } = {}) => ({
  rowId: `${orderId}-${paid}-${status}`, orderId, settlementId: txn, company: 'Meesho_AN',
  meta: { Status: status, 'Return Type': ret, 'Order Wise Settlement': paid },
  skuCost: { cogs: cost, ...(min !== undefined ? { minPayout: min } : {}) },
});

test('the tab change: Low Settlement Order-Id in Order-Id’s place, only those orders', () => {
  const cfg = edited(template());
  const low = cfg.headers.find((x) => x.name === 'Low Settlement Order-Id');
  assert.ok(low);
  // no Meesho_… copy under it — the dashboard works it out itself
  assert.equal(canTakeMarketplaceHeaders(low), false);
  assert.equal(cfg.headers.some((x) => x.name === 'Meesho_Low Settlement Order-Id'), false);
  const after = edited(withLowSettlementTab(cfg));
  assert.ok(validateGlobalConfig(after).ok, validateGlobalConfig(after).errors?.join('; '));
  const tab = after.overviewTabs[0];
  assert.deepEqual(tab.hierarchyHeaderIds, [low.id, 'hdr_transaction_id']);
  assert.equal(tab.pendingOnly, true);
  assert.equal(lowSettlementTabPlan(after), null);
});

test('on the dashboard: only settled, not returned orders paid under Min Payout (else Product Cost)', () => {
  const cfg = edited(withLowSettlementTab(edited(template())));
  const rows = [
    row('A', 250, { min: 280 }),                              // 250 < Min Payout 280 → low
    row('B', 290, { min: 280 }),                              // 290 ≥ 280 → fine (Product Cost 300 not used)
    row('C', 200), row('C', 50),                              // no Min Payout: 200 + 50 = 250 < cost 300 → low
    row('D', 250), row('D', 80),                              // 330 ≥ 300 → fine (a later correction counts)
    row('E', 100, { status: 'Return' }),                      // returned → never
    row('F', 100, { ret: 'Exchange' }),                       // exchanged → never
    row('G', 100, { txn: null }),                             // not settled yet → never
    row('H', 100, { cost: null }),                            // no cost, no Min Payout → can't tell
  ];
  const out = resolveTemplate(cfg, { canonicalRows: rows });
  assert.deepEqual(out.overviews.cl.tree.map((n) => n.value).sort(), ['A', 'C']);
});

test('a version without the tab or already changed: nothing offered', () => {
  const cfg = edited(template());
  assert.equal(lowSettlementTabPlan({ ...cfg, overviewTabs: [] }), null);
});

// Asked on 2026-12-25: an order that received no payment (only money taken
// back) is not a low settlement.
test('on the dashboard: an order with no payment above ₹0 is not shown', () => {
  const cfg = edited(withLowSettlementTab(edited(template())));
  const rows = [
    row('A', 250, { min: 280 }),                              // received 250 < 280 → low
    row('K', -350.98, { min: 280 }),                          // only taken back (Flipkart −353 sale) → never
    row('L', 0, { min: 280 }),                                // ₹0 → nothing received → never
    row('M', 300, { min: 280 }), row('M', -120, { min: 280 }), // received 300, 120 taken back = 180 → low
  ];
  const out = resolveTemplate(cfg, { canonicalRows: rows });
  assert.deepEqual(out.overviews.cl.tree.map((n) => n.value).sort(), ['A', 'M']);
});

// Asked on 2026-12-25: no Min Payout → the Final Product Cost is the floor.
test('on the dashboard: no Min Payout → paid under the Final Product Cost is low', () => {
  const cfg = edited(withLowSettlementTab(edited(template())));
  const gst = (r) => ({ ...r, skuCost: { ...r.skuCost, gstPct: 5 } }); // 300 + 5% = 315
  const rows = [gst(row('N', 310)), gst(row('P', 320))];
  const out = resolveTemplate(cfg, { canonicalRows: rows });
  assert.deepEqual(out.overviews.cl.tree.map((n) => n.value), ['N']);
});
