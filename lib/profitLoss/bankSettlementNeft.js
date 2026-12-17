import { linkOf } from './marketplaceHeaderLinks';

// Asked for on 2026-12-17 — each marketplace's "Bank Settlement" was its
// Order Wise Settlement less the Ads Cost:
//   IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_Order Wise Settlement])-SUM([Ads Cost]), 1/0)
// A marketplace whose header of NEFT Wise Settlement exists (Flipkart's
// Settled Transaction Report: every line of a payout — orders, Ads,
// Storage… — so its Ads are already in it) gets, in its place:
//   IF(COUNT([Account Name], "Flipkart*") > 0, SUM([Flipkart_NEFT Wise Settlement]), 1/0)
// One without it keeps its formula. Either way the COUNT checks the
// marketplace's own Account Names (Amazon's checked "Meesho*"). Was offered
// by an Apply banner until applied (v470); the banner is removed. Pure.

const BANK = 'Bank Settlement';
const NEFT_NAMES = ['NEFT Wise Settlement', 'Site Amount'];
const norm = (s) => String(s ?? '').trim().toLowerCase();
const COUNT_RE = /COUNT\(\s*\[Account Name\]\s*,\s*"([^"]*)\*"\s*\)/i;

const neftFormula = (mp, neftName) => `IF(COUNT([Account Name], "${mp}*") > 0, SUM([${neftName}]), 1/0)`;

// → null, or { tab: { name }, title, done, steps, formulas: Map(header id → formula) }
export function bankNeftPlan(config) {
  const headers = config?.headers || [];
  const bank = headers.find((h) => !linkOf(h) && norm(h.name) === norm(BANK));
  if (!bank) return null;
  const neft = headers.find((h) => !linkOf(h) && NEFT_NAMES.some((n) => norm(n) === norm(h.name))) || null;
  const subOf = (base, mpId) => (base ? headers.find((h) => linkOf(h)?.headerId === base.id && linkOf(h).marketplaceId === mpId) : null);
  const formulas = new Map();
  const steps = [];
  for (const mp of config.marketplaces || []) {
    const name = String(mp?.name ?? mp?.marketplaceName ?? '').trim();
    const sub = subOf(bank, mp.id);
    if (!name || !sub || sub.type !== 'formula' || !sub.formula) continue;
    const neftSub = subOf(neft, mp.id);
    let want;
    if (neftSub) want = neftFormula(name, neftSub.name);
    else {
      const m = COUNT_RE.exec(sub.formula);
      if (!m || norm(m[1]) === norm(name)) continue;
      want = sub.formula.replace(COUNT_RE, `COUNT([Account Name], "${name}*")`);
    }
    if (want === sub.formula) continue;
    formulas.set(sub.id, want);
    steps.push(neftSub
      ? `${sub.name} = ${neftSub.name} added up (no Ads Cost — it is in it)`
      : `${sub.name}: counts ${name} accounts (it checked another marketplace's)`);
  }
  if (!formulas.size) return null;
  return { tab: { name: BANK }, title: `Formula change: ${BANK}`, done: `${BANK} formulas changed`, steps, formulas };
}

export function withBankNeft(config, plan = bankNeftPlan(config)) {
  if (!plan) return config;
  return { ...config, headers: config.headers.map((h) => (plan.formulas.has(h.id) ? { ...h, formula: plan.formulas.get(h.id) } : h)) };
}
