import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_ORDER_ID, withPendingOrderId } from '@/lib/profitLoss/pendingOrderId';
import { PENDING_ONLY_KEY, pendingSettlementPlan, withPendingSettlementTab } from '@/lib/profitLoss/pendingSettlementTab';
import { withAllMarketplaceHeaders, withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { resolveTemplate } from '@/lib/profitLoss/resolveTemplate';
import { withFixedHeaders } from '@/data/fixedHeaders';
import { validateGlobalConfig } from '@/data/templateSchema';

// Template Settings › Header — the Pending Settlement tab change
// (lib/profitLoss/pendingSettlementTab.js): Pending Order Id at Level 1,
// Order-Id off, only unpaid not-cancelled orders, Unsettled Amount →
// Dispatch Amount.

const MPS = [['ms', 'Meesho'], ['fk', 'Flipkart'], ['my', 'Myntra']];
const h = (id, name, extra = {}) => ({ id, name, type: 'text', format: 'text', formula: '', ...extra });

function template({ dispatch = true } = {}) {
  const status = MPS.map(([mid, name]) => h(`st_${mid}`, `${name}_Status`, { marketplaceLink: { headerId: 'st', marketplaceId: mid } }));
  return withFixedHeaders({
    headers: [
      h('hdr_order_id', 'Order-Id'),
      h('hdr_transaction_id', 'Transaction-Id'),
      h('st', 'Status', { fromHeaders: status.map((x) => x.id) }),
      ...status,
      h('uo', 'Unsettled Order', { type: 'number', format: 'int' }),
      h('ua', 'Unsettled Amount', { type: 'number', format: 'money' }),
      ...(dispatch ? [h('da', 'Dispatch Amount', { type: 'number', format: 'money' })] : []),
      h('od', 'Order Date', { type: 'date' }),
    ],
    marketplaces: MPS.map(([id, name]) => ({ id, name, fileSlots: [] })),
    tabs: [],
    overviewTabs: [{ id: 'ps', name: 'Pending Settlement', headerIds: ['od', 'uo', 'ua', 'st'], hierarchyHeaderIds: ['hdr_order_id'], titleCardIds: [], graphIds: [], totals: {} }],
    titleCards: [],
    graphs: [],
  });
}
const edited = (c) => withAllMarketplaceHeaders(withMarketplaceHeaderLinks(c));
const withPending = (c) => edited(withPendingOrderId(c));

test('without Pending Order Id it asks for that first and changes nothing', () => {
  const cfg = template();
  const plan = pendingSettlementPlan(cfg);
  assert.match(plan.problem, /Pending Order Id/);
  assert.equal(withPendingSettlementTab(cfg, plan), cfg);
});

test('Apply: Pending Order Id is Level 1, Order-Id off, Unsettled Amount → Dispatch Amount, only pending orders', () => {
  const cfg = withPending(template());
  const pending = cfg.headers.find((x) => x.name === PENDING_ORDER_ID && !x.marketplaceLink);
  const plan = pendingSettlementPlan(cfg);
  assert.equal(plan.problem, '');
  const after = edited(withPendingSettlementTab(cfg, plan));
  assert.ok(validateGlobalConfig(after).ok, validateGlobalConfig(after).errors?.join('; '));
  const tab = after.overviewTabs[0];
  assert.deepEqual(tab.hierarchyHeaderIds, [pending.id]);
  assert.deepEqual(tab.headerIds, ['od', 'uo', 'da', 'st']);
  assert.equal(tab[PENDING_ONLY_KEY], true);
  // done → the offer is gone
  assert.equal(pendingSettlementPlan(after), null);
});

test('no Dispatch Amount header: it says so', () => {
  const plan = pendingSettlementPlan(withPending(template({ dispatch: false })));
  assert.match(plan.problem, /Dispatch Amount/);
});

test('on the dashboard: paid and cancelled orders are left out of the tab', () => {
  const cfg = edited(withPendingSettlementTab(withPending(template())));
  const row = (company, orderId, status, settlementId = null) => ({ rowId: orderId, orderId, settlementId, company, meta: { [`${company.split('_')[0]}_Status`]: status } });
  const rows = [
    row('Meesho_AN', 'M1', 'DELIVERED'),
    row('Meesho_AN', 'M2', 'Cancelled'),
    row('Meesho_AN', 'M3', 'DELIVERED', 'AXIS1'),
    row('Flipkart_AN', 'F1', 'RETURNED'),
    row('Myntra_AN', 'Y1', 'F'),
  ];
  const out = resolveTemplate(cfg, { canonicalRows: rows });
  const values = out.overviews.ps.tree.map((n) => n.value).sort();
  assert.deepEqual(values, ['F1', 'M1']);
});
