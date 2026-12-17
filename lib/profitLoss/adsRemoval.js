import { formulaUsages, withoutHeaders } from './headerUsage';
import { linkOf } from './marketplaceHeaderLinks';
import { withoutHeaderMappings } from './marketplaceHeaders';

// Asked for on 2026-12-17 — the dashboard no longer works out ads: every
// Ads header goes, each with every marketplace's header under it —
//   Ads Cost, AD_Views, AD_Clicks, AD_Unit Sold, AD_View To Click %,
//   AD_Click To Sold %, Final P&L After Ads, Goggle Ads (Flipkart's Google Ads
//   Services sheet — its money is in NEFT Wise Deductions already)
// — out of every tab, graph and mapping. What still names one is put right
// first: "- SUM([Ads Cost])" / "- [Ads Cost]" comes off a formula (Meesho_
// Bank/NEFT Settlement = its Order Wise Settlement), a Title Card whose main
// value needs one goes (AD Cost, Final P&L After Ads), one whose sub value
// needs one keeps its main value only (Bank Settlement), a Total-row rule
// needing one goes. Offered by PendingSettlementTabBanner.jsx while there is
// something left to do. Pure.

const ADS_NAME = /^(ads? cost|ad_.+|.*after ads|goo?g+le ads)$/i;
export const isAdsHeader = (h) => !!h && !linkOf(h) && (h.primitive === 'adsCost' || ADS_NAME.test(String(h.name ?? '').trim()));

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// "a - SUM([Ads Cost])" → "a"; "[P&L]-[Ads Cost]" → "[P&L]".
function withoutTerms(formula, names) {
  if (typeof formula !== 'string' || !formula) return formula;
  let out = formula;
  for (const n of names) {
    const ref = `\\[\\s*${esc(n)}\\s*\\]`;
    out = out.replace(new RegExp(`\\s*[-+]\\s*SUM\\(\\s*${ref}\\s*\\)`, 'gi'), '').replace(new RegExp(`\\s*[-+]\\s*${ref}`, 'gi'), '');
  }
  return out;
}
const names = (family) => family.map((h) => h.name);
const refsAny = (formula, family) => typeof formula === 'string' && family.some((h) => new RegExp(`\\[\\s*${esc(h.name)}\\s*\\]`, 'i').test(formula));

// The config with the ads terms off every formula and the cards / Total rules
// that can't do without them gone — the headers themselves still there.
function withoutAdsUses(config, family) {
  const ns = names(family);
  const strip = (v) => (v?.formula ? { ...v, formula: withoutTerms(v.formula, ns) } : v);
  const cards = [];
  for (const c of config.titleCards || []) {
    const main = strip(c.mainValue);
    const sub = strip(c.subValue);
    if (refsAny(main?.formula, family)) continue; // its value is an ads one — the card goes
    cards.push({ ...c, mainValue: main, subValue: refsAny(sub?.formula, family) ? { ...sub, formula: '' } : sub });
  }
  const cardIds = new Set(cards.map((c) => c.id));
  const gone = new Set(family.map((h) => h.id));
  const tab = (t) => ({
    ...t,
    ...(Array.isArray(t.titleCardIds) ? { titleCardIds: t.titleCardIds.filter((id) => cardIds.has(id)) } : {}),
    ...(t.totals ? {
      totals: Object.fromEntries(Object.entries(t.totals)
        .filter(([id]) => !gone.has(id))
        .map(([id, r]) => [id, r?.formula ? { ...r, formula: withoutTerms(r.formula, ns) } : r])
        .filter(([, r]) => !refsAny(r?.formula, family))),
    } : {}),
  });
  return {
    ...config,
    headers: (config.headers || []).map((h) => (h.formula && !gone.has(h.id) ? { ...h, formula: withoutTerms(h.formula, ns) } : h)),
    titleCards: cards,
    tabs: (config.tabs || []).map(tab),
    overviewTabs: (config.overviewTabs || []).map(tab),
  };
}

// → null, or { tab: { name }, title, done, steps, ids, problem }
export function adsRemovalPlan(config) {
  const headers = config?.headers || [];
  const ours = headers.filter(isAdsHeader);
  if (!ours.length) return null;
  const family = [...ours, ...headers.filter((h) => ours.some((o) => linkOf(h)?.headerId === o.id))];
  const fixed = withoutAdsUses(config, family);
  const changed = (fixed.headers || []).filter((h, i) => h.formula !== headers[i]?.formula).map((h) => h.name);
  const cardsGone = (config.titleCards || []).filter((c) => !fixed.titleCards.some((x) => x.id === c.id)).map((c) => c.name);
  const subsCleared = fixed.titleCards.filter((c) => {
    const was = (config.titleCards || []).find((x) => x.id === c.id);
    return was?.subValue?.formula && !c.subValue?.formula;
  }).map((c) => c.name);
  const left = family.flatMap((h) => formulaUsages(fixed, h)).filter((u) => !family.some((f) => u === `Header “${f.name}” formula`));
  const steps = [
    `Deleted (${family.length}): ${ours.map((h) => h.name).join(', ')} — with their marketplace headers`,
    ...(changed.length ? [`“- Ads Cost” taken off: ${changed.join(', ')}`] : []),
    ...(cardsGone.length ? [`Title Cards deleted: ${cardsGone.join(', ')}`] : []),
    ...(subsCleared.length ? [`Title Card sub value cleared (it was ads): ${subsCleared.join(', ')}`] : []),
  ];
  return {
    tab: { name: 'Ads' }, title: 'Delete: every Ads header', done: 'Ads headers deleted',
    steps, ids: family.map((h) => h.id), problem: left.length ? `still used by ${[...new Set(left)].join(', ')}` : '',
  };
}

export function withoutAds(config, plan = adsRemovalPlan(config)) {
  if (!plan || plan.problem) return config;
  const gone = new Set(plan.ids);
  const family = (config.headers || []).filter((h) => gone.has(h.id));
  let next = withoutAdsUses(config, family);
  next = withoutHeaders(next, plan.ids);
  return { ...next, marketplaces: (next.marketplaces || []).map((m) => ({ ...m, ...withoutHeaderMappings(m, gone) })) };
}
