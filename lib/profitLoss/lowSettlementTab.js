import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { LOW_SETTLEMENT_KEY } from '@/data/fixedHeaders';
import { MAX_OVERVIEW_LEVELS, overviewLevelIds } from './overviewTree';
import { PENDING_ONLY_KEY } from './pendingSettlementTab';

// A tab change asked for on 2026-12-14 — the "Claim & Low Settlement" tab
// lists the orders paid too little (lowSettlement.js):
//   - "Low Settlement Order-Id" takes Order-Id's place: Level 1 of an
//     Overview tab (the levels under it — Transaction-Id — stay), the first
//     column of a plain tab;
//   - Order-Id is taken off the tab;
//   - an Overview tab gets `pendingOnly` (only rows with a Level 1 value —
//     resolveTemplate.js), so every other order is left out.
// Template Settings › Header shows it (TabChangeBanner.jsx) while there is
// something left to do; "Apply" only changes the editor. Pure.

const TAB = /claim|low settlement/i;
const norm = (s) => String(s ?? '').trim().toLowerCase();
const same = (a = [], b = []) => a.length === b.length && a.every((x, i) => x === b[i]);

// → null when there is no such tab or it is already done, else
// { tab, tabKey, next, steps, problem }.
export function lowSettlementTabPlan(config) {
  const headers = config?.headers || [];
  const tabKey = (config?.overviewTabs || []).some((t) => TAB.test(t.name || '')) ? 'overviewTabs' : 'tabs';
  const tab = (config?.[tabKey] || []).find((t) => TAB.test(t.name || '')) || null;
  if (!tab) return null;
  const low = headers.find((h) => h.fixedKey === LOW_SETTLEMENT_KEY);
  if (!low) return { tab, tabKey, next: tab, steps: [], problem: 'There is no “Low Settlement Order-Id” header — refresh the page' };
  const order = RESERVED_HEADER_IDS.orderId;
  const isOverview = tabKey === 'overviewTabs';
  const oldIds = tab.headerIds || [];
  let next;
  if (isOverview) {
    const oldLevels = overviewLevelIds(tab);
    const at = oldLevels.indexOf(order);
    const rest = oldLevels.filter((id) => id !== low.id);
    const levels = (at >= 0 ? rest.map((id) => (id === order ? low.id : id)) : [low.id, ...rest]).filter((id, i, a) => a.indexOf(id) === i);
    // Level 1 is what the tab keeps rows by — Low Settlement Order-Id first.
    const ordered = [low.id, ...levels.filter((id) => id !== low.id)].slice(0, MAX_OVERVIEW_LEVELS);
    const headerIds = oldIds.filter((id) => id !== order && id !== low.id);
    if (tab[PENDING_ONLY_KEY] === true && same(ordered, oldLevels) && same(headerIds, oldIds)) return null;
    const { fixedHeaderId, ...rest2 } = tab;
    next = { ...rest2, hierarchyHeaderIds: ordered, headerIds, [PENDING_ONLY_KEY]: true };
  } else {
    const headerIds = [low.id, ...oldIds.filter((id) => id !== order && id !== low.id)];
    if (same(headerIds, oldIds)) return null;
    next = { ...tab, headerIds };
  }
  const had = new Set([...oldIds, ...(isOverview ? overviewLevelIds(tab) : [])]);
  const steps = [
    isOverview ? 'Low Settlement Order-Id becomes Level 1 (the levels under it stay)' : 'Low Settlement Order-Id becomes the first column',
    had.has(order) && 'Order-Id is taken off the tab',
    isOverview && 'Only low-settled orders are shown — every other order is left out',
  ].filter(Boolean);
  return { tab, tabKey, next, steps, problem: '' };
}

export function withLowSettlementTab(config, plan = lowSettlementTabPlan(config)) {
  if (!plan || plan.problem) return config;
  return { ...config, [plan.tabKey]: config[plan.tabKey].map((t) => (t.id === plan.tab.id ? plan.next : t)) };
}

// What the tab is for, for the banner.
export const LOW_SETTLEMENT_TAB_TEXT = 'List the orders the platform paid too little: settled, never returned, exchanged or cancelled, and paid less than the SKU’s Min Payout (or its Product Cost when no Min Payout is set).';
export const isLowSettlementTabName = (name) => TAB.test(norm(name));
