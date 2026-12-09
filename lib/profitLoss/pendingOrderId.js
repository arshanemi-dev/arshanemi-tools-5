import { makeHeader } from '@/data/templateSchema';
import { SKIP_KEY, headerNameProblem } from './headerUsage';
import { finalHeaderName, linkOf, withMarketplaceHeaderAdded } from './marketplaceHeaderLinks';

// A template addition asked for on 2026-12-08 — Template Settings › Header
// shows it (PendingOrderIdBanner.jsx) while there is no "Pending Order Id"
// header, and "Apply" puts it in the editor. Nothing is saved: Save New
// Version does that. Once the header is there the offer is gone for good —
// taking its column off the tab later is the admin's own choice.
//
//   - "Pending Order Id" (Text) — an Our Header that shows an order's
//     Order-Id when the order has no Transaction-Id (not paid yet) and is not
//     cancelled; blank when it is paid or cancelled;
//   - under it one formula header per marketplace (Meesho_Pending Order Id…),
//     each working only on its own marketplace's rows. Cancelled is Status
//     "Cancelled" on Meesho and Flipkart, "F" on Myntra — the same rule as
//     Unsettled Order. No Amazon one (the P&L is Meesho, Flipkart and Myntra):
//     every other marketplace goes on the Our Header's "left out on purpose"
//     list (SKIP_KEY), so the editor doesn't make it by itself;
//   - put in the "Pending Settlement" tab, after Unsettled Order.
//
// Found by name, so it works on any version. Pure.

export const PENDING_ORDER_ID = 'Pending Order Id';
const TAB = 'Pending Settlement';
const AFTER = 'Unsettled Order';
export const PENDING_ORDER_ID_DESCRIPTION = 'The Order Id of an order not paid yet (no Transaction-Id) that is not cancelled — blank when it is paid or cancelled.';
// Each marketplace's Status value for a cancelled order.
const CANCELLED = [
  { name: 'Meesho', cancelled: 'Cancelled' },
  { name: 'Flipkart', cancelled: 'Cancelled' },
  { name: 'Myntra', cancelled: 'F' },
];
const NEEDED = ['Account Name', 'Order-Id', 'Transaction-Id'];

const norm = (s) => String(s ?? '').trim().toLowerCase();
const named = (headers, name) => headers.find((h) => norm(h.name) === norm(name)) || null;

// The marketplace's own rows are picked by a condition on Account Name
// ("Meesho_<Brand>"), not IF(COUNT(…) > 0, …, 1/0) like the count headers:
// IF answers with numbers only, so an Order Id like "3037…_1" would come out
// blank (and an all-digit one as a rounded number).
export function pendingOrderIdFormula(marketplaceName, cancelled) {
  return `VALUE([Order-Id], [Transaction-Id], "=", [${finalHeaderName(marketplaceName, 'Status')}], "<>${cancelled}", [Account Name], "${marketplaceName}*")`;
}

// → null when the header is there already, else
// { subs: [{ marketplace, name, status, formula }], skip: [marketplace…],
//   tab, tabKey, after, problem } — `skip` the marketplaces left out (Amazon),
// `tab` the Pending Settlement tab it goes in (null = there is none),
// `tabKey` 'overviewTabs' | 'tabs', `after` the header it goes after (null =
// at the end), `problem` why it can't be done ('' = it can).
export function pendingOrderIdPlan(config) {
  const headers = config?.headers || [];
  const mps = config?.marketplaces || [];
  if (headers.some((h) => !linkOf(h) && norm(h.name) === norm(PENDING_ORDER_ID))) return null;
  const tabKey = (config?.overviewTabs || []).some((t) => norm(t.name) === norm(TAB)) ? 'overviewTabs' : 'tabs';
  const tab = (config?.[tabKey] || []).find((t) => norm(t.name) === norm(TAB)) || null;

  const subs = CANCELLED
    .map(({ name, cancelled }) => ({ marketplace: mps.find((m) => norm(m.name) === norm(name)) || null, cancelled }))
    .filter((s) => s.marketplace)
    .map(({ marketplace, cancelled }) => ({
      marketplace,
      name: finalHeaderName(marketplace.name, PENDING_ORDER_ID),
      status: finalHeaderName(marketplace.name, 'Status'),
      formula: pendingOrderIdFormula(marketplace.name, cancelled),
    }));
  const skip = mps.filter((m) => !subs.some((s) => s.marketplace.id === m.id));
  const after = tab ? (tab.headerIds || []).map((id) => headers.find((h) => h.id === id)).find((h) => h && norm(h.name) === norm(AFTER)) || null : null;

  const missing = [...NEEDED, ...subs.map((s) => s.status)].filter((n) => !named(headers, n));
  const taken = [PENDING_ORDER_ID, ...subs.map((s) => s.name)].map((n) => headerNameProblem(config, null, n)).find(Boolean);
  const problem = !subs.length ? 'There is no Meesho, Flipkart or Myntra marketplace'
    : missing.length ? `There is no header named ${missing.map((n) => `“${n}”`).join(', ')}`
      : taken || '';
  return { subs, skip, tab, tabKey, after, problem };
}

// The addition done (pendingOrderIdPlan) — the config as it is when there is
// nothing to do or it can't be done.
export function withPendingOrderId(config, plan = pendingOrderIdPlan(config)) {
  if (!plan || plan.problem) return config;
  const base = {
    ...makeHeader({ name: PENDING_ORDER_ID, type: 'text' }),
    description: PENDING_ORDER_ID_DESCRIPTION,
    details: '',
    ...(plan.skip.length ? { [SKIP_KEY]: plan.skip.map((m) => m.id) } : {}),
  };
  const { id } = base;
  let next = { ...config, headers: [...(config.headers || []), base] };
  for (const s of plan.subs) next = withMarketplaceHeaderAdded(next, id, s.marketplace.id, { formula: s.formula }).config;
  if (plan.tab) {
    next = {
      ...next,
      [plan.tabKey]: next[plan.tabKey].map((t) => {
        if (t.id !== plan.tab.id || (t.headerIds || []).includes(id)) return t;
        const ids = [...(t.headerIds || [])];
        const at = plan.after ? ids.indexOf(plan.after.id) : -1;
        ids.splice(at >= 0 ? at + 1 : ids.length, 0, id);
        return { ...t, headerIds: ids };
      }),
    };
  }
  return next;
}
