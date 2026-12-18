import { makeHeader } from '@/data/templateSchema';
import { linkOf, linkedHeadersOf, withMarketplaceHeaderAdded } from './marketplaceHeaderLinks';
import { withMarketplaceConfig } from './versionMarketplaces';

// Asked for on 2026-12-18 — the Cancel Amount of an order, worked out per
// marketplace from its own file:
//
//   - Flipkart: Settled Transaction Report › Orders — the Sale Amount (Rs.)
//     of the lines whose Return Type is "Logistics Return";
//   - Meesho: Order File — the Supplier Listed Price (Incl. GST +
//     Commission) of the orders whose Reason for Credit Entry is
//     "Cancelled" (the file says CANCELLED: a SUM filter ignores case).
//
// Each marketplace's Cancel Amount header (Meesho_Cancel Amount…) gets a
// formula — SUM(<amount>, <condition>, "<value>"), like a SUMIF — in place of
// the column it was mapped to. The two columns are read through headers
// already mapped to them (Flipkart_Return Type, Meesho_Status…, found by
// their mapping, so a rename doesn't matter). The amount column needs a
// header of its own (only mapped there, no formula): Flipkart's Sale Amount
// (Rs.) has one (Flipkart_Dispatch Amount); for Meesho's Supplier Listed
// Price Apply makes an Our Header "Supplier Listed Price" (hidden) with a
// Meesho header under it, mapped to that column.
//
// Template Settings shows the plan (PendingSettlementTabBanner) and "Apply"
// puts it in the editor — nothing is saved until Save New Version. Pure.

export const CANCEL_HEADER = 'Cancel Amount';
const CANCEL_NAMES = ['cancel amount', 'cancelled amount'];

export const CANCEL_RULES = [
  { marketplace: 'Flipkart', amountColumn: 'Sale Amount (Rs.)', amountHeader: 'Sale Amount', conditionColumn: 'Return Type', value: 'Logistics Return' },
  { marketplace: 'Meesho', amountColumn: 'Supplier Listed Price (Incl. GST + Commission)', amountHeader: 'Supplier Listed Price', conditionColumn: 'Reason for Credit Entry', value: 'Cancelled' },
];

const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
const ourNamed = (headers, names) => headers.find((h) => !linkOf(h) && names.includes(norm(h.name))) || null;
const hasFormula = (h) => !!String(h?.formula ?? '').trim();

export const cancelFormula = (mpName, amountName, conditionName, value) =>
  `IF(COUNT([Account Name], "${mpName}*") > 0, SUM([${amountName}], [${conditionName}], "${value}"), 1/0)`;

// Every { slot, sheet } of the marketplace whose columns include `column`.
function sheetsWith(mp, column) {
  const out = [];
  for (const slot of mp.fileSlots || []) {
    for (const sh of slot.sheets || []) {
      if (sh.include === false) continue;
      if ((sh.headers || []).some((c) => norm(c) === norm(column))) out.push({ slot, sheet: sh.name });
    }
  }
  return out;
}

// The marketplace's headers mapped to `column` on that sheet (or on any sheet).
const mappedTo = (headers, slot, sheet, column) => (slot.mappings || [])
  .filter((m) => norm(m.sheetHeader) === norm(column) && (!m.sheet || m.sheet === sheet))
  .map((m) => headers.find((h) => h.id === m.headerId))
  .filter(Boolean);

const mappingsOf = (mp, headerId) => (mp.fileSlots || []).flatMap((s) => (s.mappings || []).filter((m) => m.headerId === headerId));

// One marketplace's work: null when it is done (or can't be done — `why`).
function ruleWork(config, rule) {
  const headers = config.headers || [];
  const mp = (config.marketplaces || []).find((m) => norm(m.name) === norm(rule.marketplace));
  if (!mp) return null;
  const cancelOur = ourNamed(headers, CANCEL_NAMES);
  if (!cancelOur) return null;
  const ownOf = (h) => linkOf(h)?.marketplaceId === mp.id;

  // The sheet holding both columns, and its condition header.
  let at = null;
  let condition = null;
  for (const s of sheetsWith(mp, rule.amountColumn)) {
    const sh = (s.slot.sheets || []).find((x) => x.name === s.sheet);
    if (!(sh.headers || []).some((c) => norm(c) === norm(rule.conditionColumn))) continue;
    at = s;
    condition = mappedTo(headers, s.slot, s.sheet, rule.conditionColumn).find((h) => ownOf(h) && !hasFormula(h)) || null;
    if (condition) break;
  }
  if (!at || !condition) return null;

  // A header reading only the amount column, else one to be made.
  const amount = mappedTo(headers, at.slot, at.sheet, rule.amountColumn)
    .find((h) => ownOf(h) && !hasFormula(h) && mappingsOf(mp, h.id).length === 1) || null;
  const amountName = amount?.name ?? `${mp.name}_${rule.amountHeader}`;

  const target = linkedHeadersOf(headers, cancelOur.id).get(mp.id) || null;
  const formula = cancelFormula(mp.name, amountName, condition.name, rule.value);
  const targetMaps = target ? mappingsOf(mp, target.id) : [];
  if (amount && target && norm(target.formula) === norm(formula) && !targetMaps.length) return null;
  return { mp, rule, at, condition, amount, amountName, cancelOur, target, formula, targetMaps };
}

export function cancelAmountPlan(config) {
  const work = CANCEL_RULES.map((r) => ruleWork(config, r)).filter(Boolean);
  if (!work.length) return null;
  const steps = work.flatMap((w) => [
    ...(w.amount ? [] : [`New Our Header “${w.rule.amountHeader}” (hidden) with ${w.amountName} mapped to ${w.mp.name} › ${w.at.slot.label} › ${w.at.sheet} › ${w.rule.amountColumn}`]),
    `${w.mp.name}_${w.cancelOur.name} = the ${w.rule.amountColumn} of the lines whose ${w.rule.conditionColumn} is “${w.rule.value}”: ${w.formula}`,
    ...w.targetMaps.map((m) => `${w.mp.name}_${w.cancelOur.name}: no longer mapped to ${m.sheetHeader.replace(/\s+/g, ' ')} (the formula gives it now)`),
  ]);
  return { tab: { name: 'Cancel Amount' }, title: 'Cancel Amount: Flipkart Logistics Return, Meesho Cancelled', done: 'Cancel Amount formulas set', steps };
}

export function withCancelAmount(config) {
  let next = config;
  for (const rule of CANCEL_RULES) {
    const w = ruleWork(next, rule);
    if (!w) continue;
    // The amount header, made when there is none.
    if (!w.amount) {
      const our = { ...makeHeader({ name: rule.amountHeader, type: 'number', source: 'manual' }), isHidden: true, description: `${rule.marketplace}’s ${rule.amountColumn} — what its Cancel Amount adds up.` };
      next = { ...next, headers: [...next.headers, our] };
      const made = withMarketplaceHeaderAdded(next, our.id, w.mp.id);
      if (!made.header) continue;
      next = withMarketplaceConfig(made.config, w.mp.id, (mc) => ({
        ...mc,
        fileSlots: mc.fileSlots.map((slot) => (slot.id !== w.at.slot.id ? slot : {
          ...slot, mappings: [...(slot.mappings || []), { sheet: w.at.sheet, headerId: made.header.id, sheetHeader: rule.amountColumn }],
        })),
      }));
      const madeName = made.header.name;
      w.formula = cancelFormula(w.mp.name, madeName, w.condition.name, rule.value);
    }
    // The marketplace's Cancel Amount header — made when there is none.
    let targetId = w.target?.id;
    if (!targetId) {
      const made = withMarketplaceHeaderAdded(next, w.cancelOur.id, w.mp.id);
      if (!made.header) continue;
      next = made.config;
      targetId = made.header.id;
    }
    next = {
      ...next,
      headers: next.headers.map((h) => (h.id === targetId ? { ...h, type: 'formula', format: h.format || 'money', formula: w.formula, description: h.description || `The ${rule.amountColumn} of the lines whose ${rule.conditionColumn} is “${rule.value}”.` } : h)),
    };
    next = withMarketplaceConfig(next, w.mp.id, (mc) => ({
      ...mc,
      fileSlots: mc.fileSlots.map((slot) => ({ ...slot, mappings: (slot.mappings || []).filter((m) => m.headerId !== targetId) })),
    }));
  }
  return next;
}
