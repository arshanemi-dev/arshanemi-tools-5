import { formulaUsages, withRefsSwapped, withoutHeaders } from './headerUsage';
import { linkOf } from './marketplaceHeaderLinks';
import { withoutHeaderMappings } from './marketplaceHeaders';

// Asked for on 2026-12-17 — the headers "Final P&L" and "Final P&L After
// Ads" are deleted, each with every marketplace's header under it
// ("Meesho_Final P&L After Ads"…), out of every tab, graph and mapping.
//
// What still used them is put right first, so nothing breaks:
//   - [Final P&L] was just [P&L] — every formula naming it (Profit
//     Contribution %, the Avg P&L / Order card, a Total-row rule) names
//     [P&L] now: the same value;
//   - [Final P&L After Ads] was named only by its own Title Card;
//   - the Title Cards "Final P&L" and "Final P&L After Ads" — they only
//     showed these headers — go too, off every tab.
// Offered by PendingSettlementTabBanner.jsx while there is something left to
// do. Pure.

const GONE = ['Final P&L', 'Final P&L After Ads'];
const INSTEAD = { 'final p&l': 'P&L' }; // a name still used → what to name instead
const norm = (s) => String(s ?? '').trim().toLowerCase();

// → null, or { tab: { name }, title, done, steps, ids, swaps, cardIds, problem }
export function finalPlRemovalPlan(config) {
  const headers = config?.headers || [];
  const ours = headers.filter((h) => !linkOf(h) && GONE.some((n) => norm(n) === norm(h.name)));
  if (!ours.length) return null;
  const family = [...ours, ...headers.filter((h) => ours.some((o) => linkOf(h)?.headerId === o.id))];
  const ids = family.map((h) => h.id);
  const swaps = new Map();
  for (const o of ours) if (INSTEAD[norm(o.name)] && headers.some((h) => norm(h.name) === norm(INSTEAD[norm(o.name)]))) swaps.set(norm(o.name), INSTEAD[norm(o.name)]);
  const cards = (config.titleCards || []).filter((c) => GONE.some((n) => norm(n) === norm(c.name)));
  const steps = [
    `Deleted: ${family.map((h) => h.name).join(', ')}`,
    ...[...swaps].map(([from, to]) => `Formulas naming [${ours.find((o) => norm(o.name) === from).name}] name [${to}] instead (the same value)`),
    ...(cards.length ? [`Title Cards deleted: ${cards.map((c) => c.name).join(', ')}`] : []),
  ];
  // Anything left still naming one of them (after the swaps and the cards).
  const after = withRefsSwapped({ ...config, titleCards: (config.titleCards || []).filter((c) => !cards.includes(c)) }, swaps);
  const left = family.flatMap((h) => formulaUsages(after, h).filter((u) => !family.some((f) => u === `Header “${f.name}” formula`)));
  const problem = left.length ? `still used by ${left.join(', ')}` : '';
  return { tab: { name: 'Final P&L' }, title: 'Delete: Final P&L and Final P&L After Ads', done: 'Final P&L headers deleted', steps, ids, swaps, cardIds: cards.map((c) => c.id), problem };
}

export function withFinalPlRemoved(config, plan = finalPlRemovalPlan(config)) {
  if (!plan || plan.problem) return config;
  const cardGone = new Set(plan.cardIds);
  const idGone = new Set(plan.ids);
  let next = withRefsSwapped(config, plan.swaps);
  const offTab = (t) => ({
    ...t,
    ...(Array.isArray(t.titleCardIds) ? { titleCardIds: t.titleCardIds.filter((id) => !cardGone.has(id)) } : {}),
    ...(t.totals && Object.keys(t.totals).some((id) => idGone.has(id)) ? { totals: Object.fromEntries(Object.entries(t.totals).filter(([id]) => !idGone.has(id))) } : {}),
  });
  next = {
    ...next,
    titleCards: (next.titleCards || []).filter((c) => !cardGone.has(c.id)),
    tabs: (next.tabs || []).map(offTab),
    overviewTabs: (next.overviewTabs || []).map(offTab),
  };
  next = withoutHeaders(next, plan.ids);
  return { ...next, marketplaces: (next.marketplaces || []).map((m) => ({ ...m, ...withoutHeaderMappings(m, idGone) })) };
}
