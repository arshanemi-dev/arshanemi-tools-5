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
//     deleted too ("Final P&L After Ads" keeps its own [Final P&L]-[Ads Cost]);
//   - a formula known to be broken by an edit is put right (FORMULA_FIXES).
//
// Deleted marketplace headers stay deleted: their Our Header remembers the
// marketplace (headerUsage.js SKIP_KEY), so the editor doesn't make them
// again. Found by name, not id, so it works on any version that has them.
// Pure.

const FINAL = 'Final P&L';
const PL = 'P&L';
const AFTER_ADS = 'Final P&L After Ads';
const AFTER_ADS_GONE = ['Flipkart_Final P&L After Ads', 'Myntra_Final P&L After Ads'];

// Formulas an edit left broken — only this exact text is changed. Flipkart_Net
// Sales was rewritten to Dispatch + Return (like Meesho's) but the end of the
// old formula was left after it, so it can't be read: it gives nothing, and
// neither do Flipkart's Selling GST Out, Tax Ledger and P&L that use it.
const FORMULA_FIXES = [{
  name: 'Flipkart_Net Sales',
  broken: 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0) In])-SUM([Flipkart_TDS In])-SUM([Flipkart_Marketplace GST In])-SUM([Flipkart_Claim Amount]), 1/0)',
  fixed: 'IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Dispatch Amount])+SUM([Flipkart_Return Amount]), 1/0)',
}];

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourHeaderNamed = (headers, name) => headers.find((h) => norm(h.name) === norm(name) && !linkOf(h)) || null;
const swapMapOf = (swaps) => new Map(swaps.map((s) => [norm(s.from.name), s.to.name]));

// → null when there is nothing (left) to do, else
// { final, pl, swaps: [{ from, to }], remove: [header…], formulaFixes: [{ header, from, to }], problem }
// `swaps` = each Final P&L marketplace header and the P&L one it becomes;
// `remove` = every header that goes; `problem` = why it can't be done ('' =
// it can).
export function finalPlFixPlan(config) {
  const headers = config?.headers || [];
  const final = ourHeaderNamed(headers, FINAL);
  const subs = final ? [...linkedHeadersOf(headers, final.id)] : [];
  const afterAds = ourHeaderNamed(headers, AFTER_ADS);
  const extra = afterAds
    ? [...linkedHeadersOf(headers, afterAds.id).values()].filter((h) => AFTER_ADS_GONE.some((n) => norm(n) === norm(h.name)))
    : [];
  const formulaFixes = FORMULA_FIXES
    .map((f) => ({ f, header: headers.find((h) => norm(h.name) === norm(f.name) && h.type === 'formula') }))
    .filter(({ f, header }) => header && String(header.formula ?? '').trim() === f.broken)
    .map(({ f, header }) => ({ header, from: header.formula, to: f.fixed }));
  if (!subs.length && !extra.length && !formulaFixes.length) return null;

  const pl = ourHeaderNamed(headers, PL);
  const plSubs = pl ? linkedHeadersOf(headers, pl.id) : new Map();
  const swaps = subs.map(([marketplaceId, from]) => ({ from, to: plSubs.get(marketplaceId) || null }));
  const remove = [...subs.map(([, h]) => h), ...extra];
  const missing = swaps.filter((s) => !s.to).map((s) => s.from.name);
  let problem = subs.length && !pl ? `There is no “${PL}” header for “${FINAL}” to read`
    : missing.length ? `${missing.join(', ')} ha${missing.length === 1 ? 's' : 've'} no marketplace P&L header to switch to`
      : '';
  if (!problem && remove.length) {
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
  return { final, pl, swaps, remove, formulaFixes, problem };
}

// The update done (finalPlFixPlan) — the config as it is when there is
// nothing to do or it can't be done.
export function withFinalPlFix(config, plan = finalPlFixPlan(config)) {
  if (!plan || plan.problem) return config;
  let next = plan.formulaFixes.reduce((c, x) => withHeaderUpdate(c, x.header.id, { formula: x.to }), config);
  if (plan.swaps.length) {
    next = withRefsSwapped(next, swapMapOf(plan.swaps));
    next = withHeaderUpdate(next, plan.final.id, { type: 'formula', formula: `[${plan.pl.name}]` });
  }
  // Gone from every Tab / Overview Tab / Graph pick and every marketplace's
  // mappings too (headerCleanup.js) — and their Our Headers remember them.
  return plan.remove.length ? withCleanup(next, plan.remove.map((h) => h.id)) : next;
}
