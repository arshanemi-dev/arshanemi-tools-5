import { refsIn } from '@/data/templateSchema';
import { linkOf, linkedHeadersOf } from './marketplaceHeaderLinks';
import { formulaUsages, withHeaderUpdate, withRefsSwapped } from './headerUsage';
import { withCleanup } from './headerCleanup';

// A one-time template update, asked for on 2026-12-07 — Template Settings ›
// Header shows it (FinalPlFixBanner.jsx) for as long as there is something
// left to do, and "Apply & Save New Version" does it:
//
//   - "Final P&L" becomes ONE formula, [P&L], instead of one header per
//     marketplace that only copied that marketplace's P&L
//     ("Meesho_Final P&L" = [Meesho_P&L], "Flipkart_Final P&L" = …);
//   - every formula and Total rule that named one of those
//     ([Meesho_Final P&L]) names that marketplace's P&L instead
//     ([Meesho_P&L]) — the same value, so the same numbers — and then they
//     are deleted;
//   - "Flipkart_Final P&L After Ads" and "Myntra_Final P&L After Ads" are
//     deleted too ("Final P&L After Ads" keeps its own [Final P&L]-[Ads Cost]).
//
// Found by name, not id, so it works on any version that has them. Pure.

const FINAL = 'Final P&L';
const PL = 'P&L';
const AFTER_ADS = 'Final P&L After Ads';
const AFTER_ADS_GONE = ['Flipkart_Final P&L After Ads', 'Myntra_Final P&L After Ads'];

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourHeaderNamed = (headers, name) => headers.find((h) => norm(h.name) === norm(name) && !linkOf(h)) || null;

// → null when there is nothing (left) to do, else
// { final, pl, swaps: [{ from, to }], remove: [header…], problem }
// `swaps` = each Final P&L marketplace header and the P&L one it becomes;
// `remove` = every header that goes; `problem` = why it can't be done ('' =
// it can).
export function finalPlFixPlan(config) {
  const headers = config?.headers || [];
  const final = ourHeaderNamed(headers, FINAL);
  if (!final) return null;
  const subs = [...linkedHeadersOf(headers, final.id)];
  const afterAds = ourHeaderNamed(headers, AFTER_ADS);
  const extra = afterAds
    ? [...linkedHeadersOf(headers, afterAds.id).values()].filter((h) => AFTER_ADS_GONE.some((n) => norm(n) === norm(h.name)))
    : [];
  if (!subs.length && !extra.length) return null;

  const pl = ourHeaderNamed(headers, PL);
  const plSubs = pl ? linkedHeadersOf(headers, pl.id) : new Map();
  const swaps = subs.map(([marketplaceId, from]) => ({ from, to: plSubs.get(marketplaceId) || null }));
  const remove = [...subs.map(([, h]) => h), ...extra];
  const missing = swaps.filter((s) => !s.to).map((s) => s.from.name);
  let problem = !pl ? `There is no “${PL}” header for “${FINAL}” to read`
    : missing.length ? `${missing.join(', ')} ha${missing.length === 1 ? 's' : 've'} no marketplace P&L header to switch to`
      : '';
  if (!problem) {
    // After the switch, nothing that stays may still name a header that goes
    // (an "After Ads" one a formula uses) — it would be left reading nothing.
    const swapped = withRefsSwapped(config, swapMapOf(swaps));
    const own = new Set(remove.map((h) => `Header “${h.name}” formula`));
    const gone = new Set(remove.map((h) => norm(h.name)));
    const used = [
      ...remove.flatMap((h) => formulaUsages(swapped, h)).filter((u) => !own.has(u)),
      ...[...(swapped.tabs || []), ...(swapped.overviewTabs || [])]
        .filter((t) => Object.values(t.totals || {}).some((r) => r?.formula && refsIn(r.formula).some((n) => gone.has(norm(n)))))
        .map((t) => `the Total rules of “${t.name}”`),
    ];
    if (used.length) problem = `Still used in ${[...new Set(used)].join(', ')} — change that first`;
  }
  return { final, pl, swaps, remove, problem };
}

const swapMapOf = (swaps) => new Map(swaps.map((s) => [norm(s.from.name), s.to.name]));

// The update done (finalPlFixPlan) — the config as it is when there is
// nothing to do or it can't be done.
export function withFinalPlFix(config, plan = finalPlFixPlan(config)) {
  if (!plan || plan.problem) return config;
  let next = withRefsSwapped(config, swapMapOf(plan.swaps));
  next = withHeaderUpdate(next, plan.final.id, { type: 'formula', formula: `[${plan.pl.name}]` });
  // Gone from every Tab / Overview Tab / Graph pick and every marketplace's
  // mappings too (headerCleanup.js).
  return withCleanup(next, plan.remove.map((h) => h.id));
}
