import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { MAX_OVERVIEW_LEVELS, overviewLevelIds } from './overviewTree';
import { linkOf } from './marketplaceHeaderLinks';
import { PENDING_ORDER_ID } from './pendingOrderId';

// A tab change asked for on 2026-12-14 — the "Pending Settlement" tab shows
// only the orders not paid yet:
//   - "Pending Order Id" (pendingOrderId.js: the Order-Id when the order has
//     no Transaction-Id and is not cancelled) comes first — Level 1 of an
//     Overview tab, the first column of a plain tab;
//   - Order-Id is taken off the tab;
//   - an Overview tab gets `pendingOnly`: rows with no Pending Order Id
//     (paid or cancelled) are left out (resolveTemplate.js), so there is no
//     "(No Pending Order Id)" row;
//   - Unsettled Amount is taken off and Dispatch Amount put in its place.
// Template Settings › Header shows it (PendingSettlementTabBanner.jsx) while
// there is something left to do; "Apply" only changes the editor. Found by
// name, so it works on any version. Pure.

export const PENDING_ONLY_KEY = 'pendingOnly';
const TAB = 'Pending Settlement';
const REMOVE = 'Unsettled Amount';
const ADD = 'Dispatch Amount';

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourHeader = (headers, name) => headers.find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;

// The tab as it should be — a new object, or the same one when it already is.
function fixedTab(tab, isOverview, ids) {
  const { pending, order, remove, add } = ids;
  let headerIds = [...(tab.headerIds || [])];
  // Unsettled Amount → Dispatch Amount, in its place.
  if (remove && headerIds.includes(remove)) {
    const at = headerIds.indexOf(remove);
    if (add && !headerIds.includes(add)) headerIds.splice(at, 1, add);
    else headerIds.splice(at, 1);
  } else if (add && !headerIds.includes(add)) headerIds.push(add);
  headerIds = headerIds.filter((id) => id !== order);

  if (!isOverview) {
    headerIds = [pending, ...headerIds.filter((id) => id !== pending)];
    const same = headerIds.length === (tab.headerIds || []).length && headerIds.every((id, i) => id === tab.headerIds[i]);
    return same ? tab : { ...tab, headerIds };
  }

  headerIds = headerIds.filter((id) => id !== pending); // a level, not a column
  const levels = [pending, ...overviewLevelIds(tab).filter((id) => id !== pending && id !== order)].slice(0, MAX_OVERVIEW_LEVELS);
  const oldLevels = overviewLevelIds(tab);
  const same = tab[PENDING_ONLY_KEY] === true
    && levels.length === oldLevels.length && levels.every((id, i) => id === oldLevels[i])
    && headerIds.length === (tab.headerIds || []).length && headerIds.every((id, i) => id === tab.headerIds[i]);
  if (same) return tab;
  const { fixedHeaderId, ...rest } = tab; // the old 1-level field — the levels say it now
  return { ...rest, hierarchyHeaderIds: levels, headerIds, [PENDING_ONLY_KEY]: true };
}

// → null when there is no Pending Settlement tab or it is already done, else
// { tab, tabKey, next, steps, problem } — `next` the tab as it will be,
// `steps` what changes in plain words, `problem` why it can't be done yet
// ('' = it can).
export function pendingSettlementPlan(config) {
  const headers = config?.headers || [];
  const tabKey = (config?.overviewTabs || []).some((t) => norm(t.name) === norm(TAB)) ? 'overviewTabs' : 'tabs';
  const tab = (config?.[tabKey] || []).find((t) => norm(t.name) === norm(TAB)) || null;
  if (!tab) return null;
  const isOverview = tabKey === 'overviewTabs';

  const pending = ourHeader(headers, PENDING_ORDER_ID);
  const removeH = ourHeader(headers, REMOVE);
  const addH = ourHeader(headers, ADD);
  if (!pending) {
    return { tab, tabKey, next: tab, steps: [], problem: `There is no “${PENDING_ORDER_ID}” header yet — Apply the ${PENDING_ORDER_ID} header first` };
  }
  const ids = { pending: pending.id, order: RESERVED_HEADER_IDS.orderId, remove: removeH?.id || null, add: addH?.id || null };
  const next = fixedTab(tab, isOverview, ids);
  if (next === tab) return null;

  const had = new Set([...(tab.headerIds || []), ...(isOverview ? overviewLevelIds(tab) : [])]);
  const steps = [
    isOverview ? `${PENDING_ORDER_ID} becomes Level 1` : `${PENDING_ORDER_ID} becomes the first column`,
    had.has(ids.order) && 'Order-Id is taken off the tab',
    isOverview && 'Only orders with a Pending Order Id are shown — paid and cancelled ones are left out',
    removeH && had.has(removeH.id) && `${REMOVE} is taken off`,
    addH && !had.has(addH.id) && `${ADD} is added${removeH && had.has(removeH.id) ? ' in its place' : ''}`,
  ].filter(Boolean);
  const problem = !addH ? `There is no “${ADD}” header` : '';
  return { tab, tabKey, next, steps, problem };
}

// The change done — the config as it is when there is nothing to do or it
// can't be done.
export function withPendingSettlementTab(config, plan = pendingSettlementPlan(config)) {
  if (!plan || plan.problem) return config;
  return { ...config, [plan.tabKey]: config[plan.tabKey].map((t) => (t.id === plan.tab.id ? plan.next : t)) };
}
