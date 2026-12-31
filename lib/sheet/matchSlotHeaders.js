import { normHeader } from '@/data/platforms/canonical';
import { myntraColumnKnown } from '@/lib/profitLoss/myntraColumns';
import { slotExtractedHeaders } from '@/lib/profitLoss/marketplaceHeaders';

// Checks an uploaded sheet's header row against the headers the marketplace
// template saved for this file slot — captured in Template Settings when the
// slot's sample sheet was mapped (fileSlot.extractedHeaders). A slot with no
// saved headers yet (never sampled in the builder) has nothing to check
// against, so it always passes.
//
// A slot saved via "Save All Sheets" (fileSlot.sheets[]) spans several
// sheets, so its headers are checked against EVERY parsed tab of the upload
// (`wb`, the readAnyFile result) instead of the one best tab's header row.
// A saved sheet the upload also has, but with no data table this time, is
// skipped rather than reported missing.
//
// Only the columns the template USES — mapped to a header (slot.mappings) —
// must be there (asked for on 2026-12-30). A marketplace changes its file's
// other columns: Myntra's Payment file has Shipping_Fee and
// Logistics_Commission in October, delivery_charges and convenience_fee from
// November, none of them mapped — and every file of the other format was
// refused whole, its orders left unsettled. A slot with no saved column
// mapped yet is checked against all of them, as before: nothing else tells
// its file from another. A mapped column Myntra renamed may be there under
// its other name (myntraColumns.js).
function includedSheets(slot) {
  return (Array.isArray(slot?.sheets) ? slot.sheets : []).filter((s) => s && s.include !== false);
}

function expectedHeaders(slot, wb) {
  const sheets = includedSheets(slot);
  if (!sheets.length) return slotExtractedHeaders(slot);
  if (!wb) return sheets.flatMap((s) => s.headers || []);
  const parsed = new Set(wb.sheetNames || []);
  const present = new Set(wb.allSheetNames || wb.sheetNames || []);
  return sheets.filter((s) => parsed.has(s.name) || !present.has(s.name)).flatMap((s) => s.headers || []);
}

export function matchSlotHeaders(slot, headerRow = [], { wb = null } = {}) {
  const saved = expectedHeaders(slot, wb);
  if (!saved.length) return { ok: true, missing: [] };
  const acrossTabs = includedSheets(slot).length > 0 && wb?.byTab;
  const haveList = acrossTabs ? Object.values(wb.byTab).flatMap((t) => t?.headerRow || []) : headerRow;
  const have = new Set(haveList.map(normHeader));
  const used = new Set((Array.isArray(slot?.mappings) ? slot.mappings : []).filter((m) => m?.headerId).map((m) => normHeader(m.sheetHeader)));
  const mapped = saved.filter((h) => used.has(normHeader(h)));
  const missing = [...new Set((mapped.length ? mapped.filter((h) => !myntraColumnKnown(h, have)) : saved).filter((h) => !have.has(normHeader(h))))];
  return { ok: missing.length === 0, missing };
}
