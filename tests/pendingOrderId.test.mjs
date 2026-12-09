import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PENDING_ORDER_ID, pendingOrderIdPlan, withPendingOrderId } from '@/lib/profitLoss/pendingOrderId';
import { withAllMarketplaceHeaders, withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { readHeaderFromRow, rowValueReader } from '@/lib/profitLoss/resolveTemplate';
import { withFixedHeaders } from '@/data/fixedHeaders';
import { validateGlobalConfig } from '@/data/templateSchema';
import { SKIP_KEY } from '@/lib/profitLoss/headerUsage';

const MPS = [['ms', 'Meesho'], ['fk', 'Flipkart'], ['my', 'Myntra'], ['am', 'Amazon']];
const h = (id, name, extra = {}) => ({ id, name, type: 'text', format: 'text', formula: '', ...extra });

// Order-Id / Transaction-Id (the built-in ones), each marketplace's Status
// under "Status", "Unsettled Order" in a Pending Settlement tab.
function template() {
  const status = MPS.map(([mid, name]) => h(`st_${mid}`, `${name}_Status`, { marketplaceLink: { headerId: 'st', marketplaceId: mid } }));
  return withFixedHeaders({
    headers: [
      h('hdr_order_id', 'Order-Id'),
      h('hdr_transaction_id', 'Transaction-Id'),
      h('st', 'Status', { fromHeaders: status.map((x) => x.id) }),
      ...status,
      h('uo', 'Unsettled Order', { type: 'number', format: 'int' }),
      h('od', 'Order Date', { type: 'date' }),
    ],
    marketplaces: MPS.map(([id, name]) => ({ id, name, fileSlots: [] })),
    tabs: [],
    overviewTabs: [{ id: 'ps', name: 'Pending Settlement', headerIds: ['od', 'uo', 'st'], hierarchyHeaderIds: ['hdr_order_id'], titleCardIds: [], graphIds: [], totals: {} }],
    titleCards: [],
    graphs: [],
  });
}
// What the editor does after every change (useGlobalTemplateDraft setConfig).
const edited = (c) => withAllMarketplaceHeaders(withMarketplaceHeaderLinks(c));

test('Apply makes Pending Order Id with a Meesho, Flipkart and Myntra header — never an Amazon one — in Pending Settlement', () => {
  const cfg = template();
  const plan = pendingOrderIdPlan(cfg);
  assert.equal(plan.problem, '');
  assert.deepEqual(plan.subs.map((s) => s.name), ['Meesho_Pending Order Id', 'Flipkart_Pending Order Id', 'Myntra_Pending Order Id']);
  assert.deepEqual(plan.skip.map((m) => m.name), ['Amazon']);
  assert.equal(plan.subs[0].formula, 'VALUE([Order-Id], [Transaction-Id], "=", [Meesho_Status], "<>Cancelled", [Account Name], "Meesho*")');
  assert.equal(plan.subs[2].formula, 'VALUE([Order-Id], [Transaction-Id], "=", [Myntra_Status], "<>F", [Account Name], "Myntra*")');

  const after = edited(withPendingOrderId(cfg, plan));
  assert.ok(validateGlobalConfig(after).ok, validateGlobalConfig(after).errors?.join('; '));
  const base = after.headers.find((x) => x.name === PENDING_ORDER_ID);
  assert.equal(base.type, 'text');
  assert.deepEqual(base[SKIP_KEY], ['am']);
  const subs = base.fromHeaders.map((id) => after.headers.find((x) => x.id === id));
  assert.deepEqual(subs.map((s) => [s.name, s.type, s.format, s.isHidden, s.marketplaceLink.marketplaceId]), [
    ['Meesho_Pending Order Id', 'formula', 'text', true, 'ms'],
    ['Flipkart_Pending Order Id', 'formula', 'text', true, 'fk'],
    ['Myntra_Pending Order Id', 'formula', 'text', true, 'my'],
  ]);
  // the editor doesn't make the Amazon one by itself
  assert.equal(after.headers.some((x) => x.name === 'Amazon_Pending Order Id'), false);
  // right after Unsettled Order
  assert.deepEqual(after.overviewTabs[0].headerIds, ['od', 'uo', base.id, 'st']);
  // once it's there the offer is gone — even with its column taken off the tab later
  assert.equal(pendingOrderIdPlan(after), null);
  assert.equal(pendingOrderIdPlan({ ...after, overviewTabs: [{ ...after.overviewTabs[0], headerIds: ['od'] }] }), null);
});

test('it says why it can’t be done — and changes nothing', () => {
  const cfg = template();
  const noStatus = { ...cfg, headers: cfg.headers.filter((x) => x.name !== 'Flipkart_Status') };
  assert.match(pendingOrderIdPlan(noStatus).problem, /no header named “Flipkart_Status”/);
  assert.equal(withPendingOrderId(noStatus), noStatus);
  const taken = { ...cfg, headers: [...cfg.headers, h('x', 'Meesho_Pending Order Id')] };
  assert.match(pendingOrderIdPlan(taken).problem, /already called “Meesho_Pending Order Id”/);
});

test('on the rows: an order not cancelled and not paid shows its Order Id; paid, cancelled or another marketplace’s — blank', () => {
  const cfg = edited(withPendingOrderId(template()));
  const read = rowValueReader(cfg.headers);
  const named = (n) => cfg.headers.find((x) => x.name === n);
  const row = (company, orderId, status, settlementId = null) => ({ rowId: orderId, orderId, settlementId, company, meta: { [`${company.split('_')[0]}_Status`]: status } });
  const pending = (r) => read(named(PENDING_ORDER_ID), r);
  assert.equal(pending(row('Meesho_AN', '303723025609857217_1', 'DELIVERED')), '303723025609857217_1');
  assert.equal(pending(row('Meesho_AN', 'M2', 'RTO_COMPLETE')), 'M2');
  assert.equal(pending(row('Meesho_AN', 'M3', 'Cancelled')), undefined);
  assert.equal(pending(row('Meesho_AN', 'M4', 'DELIVERED', 'AXIS123')), undefined);
  // all digits: kept as written, not turned into a rounded number
  assert.equal(pending(row('Flipkart_AN', '337787077862566101', 'RETURNED')), '337787077862566101');
  assert.equal(pending(row('Flipkart_AN', 'F2', 'CANCELLED')), undefined);
  assert.equal(pending(row('Myntra_AN', '0a207bfc-7767', 'C')), '0a207bfc-7767');
  assert.equal(pending(row('Myntra_AN', 'Y2', 'F')), undefined);
  // each marketplace header only answers on its own rows
  assert.equal(read(named('Meesho_Pending Order Id'), row('Flipkart_AN', 'F3', 'DELIVERED')), undefined);
});

test('a header named "… Order Id" that takes its value from other headers isn’t guessed to be the row’s Order Id', () => {
  const r = { rowId: 'r', orderId: 'A1', company: 'Meesho_AN', meta: {} };
  assert.equal(readHeaderFromRow({ id: 'p', name: 'Pending Order Id', type: 'text', fromHeaders: ['x'] }, r), undefined);
  // …a plain one still is, and the built-in Order-Id always
  assert.equal(readHeaderFromRow({ id: 's', name: 'Seller Order Id', type: 'text' }, r), 'A1');
  assert.equal(readHeaderFromRow({ id: 'hdr_order_id', name: 'Order-Id', type: 'text', fromHeaders: ['x'] }, r), 'A1');
});
