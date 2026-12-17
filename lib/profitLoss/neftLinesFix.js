import { linkOf, linkedHeadersOf, withMarketplaceHeaderAdded } from './marketplaceHeaderLinks';
import { withMarketplaceConfig } from './versionMarketplaces';
import { settlementSplitPlan, withSettlementSplit } from './settlementSplit';

// One-time Apply (asked for on 2026-12-17 — Meesho's Ads Cost lines, which
// now take the Transaction-Id paid on their Deduction Date:
// txnByPaymentDate.js). So those lines count everywhere the NEFT lines do:
//
//   1. Bank/NEFT Settlement = Order Wise Settlement + NEFT Wise Deductions
//      for every marketplace with a NEFT Wise Deductions header of its own
//      (settlementSplit.js — Meesho's was Order Wise Settlement only).
//   2. A sheet whose NEFT Wise Deductions line has an id ("<MP>_NEFT
//      Sheet/Id" — Meesho's Ads Cost › Campaign ID) but no Deduction Id
//      gets that same column as "<MP>_Deduction Id" too (made when missing):
//      the NEFT Wise Deductions tab shows only lines with a Deduction Id.
//   3. A Title Card that takes NEFT Wise Deductions OFF ("Final P&L" =
//      [P&L]-[NEFT Wise Deductions]) adds it instead: the deductions are
//      already negative, so taking them off added them to the profit.
// Pure.

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ourNamed = (headers, name) => headers.find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;
const MINUS_NEFT = /-\s*(\[neft wise deductions\])/gi;

function deductionIdGaps(config) {
  const headers = config?.headers || [];
  const ours = { neft: ourNamed(headers, 'NEFT Wise Deductions'), sheetId: ourNamed(headers, 'NEFT Sheet/Id'), dedId: ourNamed(headers, 'Deduction Id') };
  if (!ours.neft || !ours.sheetId || !ours.dedId) return [];
  const out = [];
  for (const mp of config.marketplaces || []) {
    const subs = (base) => headers.filter((h) => linkOf(h)?.headerId === base.id && linkOf(h).marketplaceId === mp.id).map((h) => h.id);
    const neftIds = new Set([ours.neft.id, ...subs(ours.neft)]);
    const sheetIds = new Set([ours.sheetId.id, ...subs(ours.sheetId)]);
    const dedIds = new Set([ours.dedId.id, ...subs(ours.dedId)]);
    for (const slot of mp.fileSlots || []) {
      const maps = slot.mappings || [];
      const sheets = new Set(maps.filter((m) => m.sheet && neftIds.has(m.headerId)).map((m) => m.sheet));
      for (const sheet of sheets) {
        if (maps.some((m) => m.sheet === sheet && dedIds.has(m.headerId))) continue;
        const idMap = maps.find((m) => m.sheet === sheet && sheetIds.has(m.headerId));
        if (idMap) out.push({ mp, slotId: slot.id, sheet, column: idMap.sheetHeader, base: ours.dedId });
      }
    }
  }
  return out;
}

const MINUS_NEFT_TEST = /-\s*\[neft wise deductions\]/i;
const takesNeftOff = (c) => MINUS_NEFT_TEST.test(`${c.mainValue?.formula || ''} ${c.subValue?.formula || ''}`);
const flip = (f) => String(f || '').replace(MINUS_NEFT, '+ $1');

export function neftLinesPlan(config) {
  const split = settlementSplitPlan(config);
  const gaps = deductionIdGaps(config);
  const cards = (config?.titleCards || []).filter(takesNeftOff);
  if (!split && !gaps.length && !cards.length) return null;
  const steps = [
    ...(split?.steps || []),
    ...gaps.map((g) => `${g.mp.name} › ${g.sheet}: ${g.column} → ${g.mp.name}_Deduction Id (so the NEFT Wise Deductions tab shows these lines)`),
    ...cards.map((c) => `Title Card “${c.name}”: ${c.mainValue?.formula} → ${flip(c.mainValue?.formula)} (the deductions are already minus)`),
  ];
  return { tab: { name: 'NEFT lines' }, title: 'NEFT lines: Bank/NEFT, Deduction Id, Final P&L', done: 'NEFT lines fixed', steps };
}

export function withNeftLinesFixed(config) {
  let next = withSettlementSplit(config);
  for (const g of deductionIdGaps(next)) {
    let subId = linkedHeadersOf(next.headers, g.base.id).get(g.mp.id)?.id;
    if (!subId) {
      const made = withMarketplaceHeaderAdded(next, g.base.id, g.mp.id);
      if (!made.header) continue;
      next = made.config;
      subId = made.header.id;
    }
    next = withMarketplaceConfig(next, g.mp.id, (mc) => ({
      ...mc,
      fileSlots: mc.fileSlots.map((slot) => (slot.id === g.slotId ? { ...slot, mappings: [...(slot.mappings || []), { sheet: g.sheet, headerId: subId, sheetHeader: g.column }] } : slot)),
    }));
  }
  if ((next.titleCards || []).some(takesNeftOff)) {
    next = {
      ...next,
      titleCards: next.titleCards.map((c) => (!takesNeftOff(c) ? c : {
        ...c,
        ...(c.mainValue ? { mainValue: { ...c.mainValue, formula: flip(c.mainValue.formula) } } : {}),
        ...(c.subValue ? { subValue: { ...c.subValue, formula: flip(c.subValue.formula) } } : {}),
      })),
    };
  }
  return next;
}

