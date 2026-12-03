import { makeFileSlot } from '@/data/templateSchema';
import { makeMarketplace } from './versionMarketplaces';
import { cleanCode, defaultMarketplaceCode, fileSheets, keepHeaderIds, marketplaceCodeOf } from './headerIds';

// "Add from Payment Templates" (Template Settings › All Marketplaces): the
// marketplaces, files and sheets read from the `payment tamplate/` sample
// reports (data/paymentTemplates.json, built by
// scripts/build-payment-templates.mjs) — every sheet each report needs for
// profit & loss, with its right Header Row / Value Row — added into the
// Global Settings draft. It only ever ADDS:
//   - a marketplace is matched by name (any case), else by its code (an
//     existing "Meesho Store" is MS, the same as Meesho); no match → added;
//   - a file is matched by name inside that marketplace:
//       no match                       → 'add'    the file, every sheet
//       a match with no headers yet    → 'fill'   every sheet
//       a match missing needed sheets  → 'update' only the missing sheets
//         (a file saved before sheets existed, or read from fewer sheets)
//         are added; the sheets it already reads, its name, mappings and
//         Header Ids stay
//       a match reading every sheet    → 'keep'   unchanged.
// Header Ids of the new headers are numbered by the draft afterwards
// (headerIds.js withAllHeaderIds). Pure: → { config, plan: [{ name, isNew,
// files: [{ label, action, sheets, headers, missing: [sheet names] }] }],
// counts: { marketplaces, add, fill, update, keep } }. Run it once for the
// preview, then apply its config.

const key = (s) => String(s ?? '').trim().toLowerCase();
const readSheets = (sheets) => (sheets || []).filter((s) => s && s.include !== false);

// `sheets` → the slot's own sheet fields (extractedHeaders = every read
// sheet's headers, one sheet after another, as Save All Sheets keeps them).
const sheetFields = (sheets) => {
  const read = readSheets(sheets);
  return { sheets, extractedHeaders: read.flatMap((s) => s.headers || []), sheetNameHint: read[0]?.name || '' };
};

// The slot's earlier ids, for keepHeaderIds (a file saved before sheets: its one list).
const prevIdSheets = (slot) => (Array.isArray(slot.sheets) && slot.sheets.length
  ? slot.sheets
  : [{ name: slot.sheetNameHint || null, headerIds: slot.headerIds || {} }]);

function slotFromTemplate(file, base) {
  return {
    ...base,
    sourceFileName: base.sourceFileName || file.sourceFileName || '',
    ...sheetFields(keepHeaderIds(file.sheets || [], prevIdSheets(base))),
    sampleValues: base.sampleValues || {},
  };
}

// An existing file → its sheets with the template's missing ones added, in
// the template's order (its other sheets after). → { sheets, missing } —
// missing [] = it already reads every sheet the template does. The
// template's skipped sheets (Disclaimer, Report Help, Summary of report)
// come along as `include: false` when the file doesn't list them: a sheet
// that isn't listed is read on auto-detect (parseWorkbook.js), and a
// summary sheet would add its totals as rows.
function withMissingSheets(slot, file) {
  const own = Array.isArray(slot.sheets) ? slot.sheets : [];
  const reads = new Set(readSheets(own).filter((s) => (s.headers || []).length).map((s) => key(s.name)));
  const listed = new Set(own.map((s) => key(s?.name)));
  const needed = readSheets(file.sheets);
  const missing = needed.filter((s) => !reads.has(key(s.name)));
  if (!missing.length) return { sheets: own, missing: [] };
  const skips = (file.sheets || []).filter((s) => s.include === false && !listed.has(key(s.name)));
  const added = [...keepHeaderIds(missing, prevIdSheets(slot)), ...skips];
  const byName = new Map(added.map((s) => [key(s.name), s]));
  const ordered = (file.sheets || []).map((t) => byName.get(key(t.name)) || own.find((s) => key(s.name) === key(t.name))).filter(Boolean);
  const rest = own.filter((s) => !ordered.some((o) => key(o.name) === key(s.name)));
  return { sheets: [...ordered, ...rest], missing: missing.map((s) => s.name) };
}

// An uploaded workbook's sheet names → the payment template report it is
// (the template file whose sheets best match), so the Upload File step can
// start every sheet from the settings that report needs — Meesho's Payment
// file: Disclaimer not read, the other sheets header row 2, values from row
// 4 (past Meesho's formula row). → { marketplace, label, sheets: Map(sheet
// name, any case → template sheet) } or null: a one-sheet file (a CSV has
// nothing to set — auto-detect reads it right), or no report whose sheets
// mostly match (at least half of both lists).
export function templateLayoutFor(sheetNames = [], seed = null) {
  const names = (sheetNames || []).map(key).filter(Boolean);
  if (names.length < 2) return null;
  let best = null;
  for (const m of seed?.marketplaces || []) {
    for (const f of m.files || []) {
      const own = new Map((f.sheets || []).map((s) => [key(s.name), s]));
      const hits = names.filter((n) => own.has(n)).length;
      const score = hits / Math.max(names.length, own.size);
      if (hits && (!best || score > best.score)) best = { score, marketplace: m.name, label: f.label, sheets: own };
    }
  }
  return best && best.score >= 0.5 ? { marketplace: best.marketplace, label: best.label, sheets: best.sheets } : null;
}

export function withPaymentTemplates(config, seed) {
  const marketplaces = [...(config?.marketplaces || [])];
  const plan = [];
  const counts = { marketplaces: 0, add: 0, fill: 0, update: 0, keep: 0 };

  for (const tm of seed?.marketplaces || []) {
    const code = cleanCode(tm.code) || defaultMarketplaceCode(tm.name);
    let idx = marketplaces.findIndex((m) => key(m.name) === key(tm.name));
    if (idx === -1) idx = marketplaces.findIndex((m) => marketplaceCodeOf(m) === code);
    const isNew = idx === -1;
    let entry;
    if (isNew) {
      entry = makeMarketplace(tm.name);
      counts.marketplaces += 1;
    } else {
      entry = marketplaces[idx];
    }

    const slots = [...(entry.fileSlots || [])];
    const files = [];
    for (const file of tm.files || []) {
      const at = slots.findIndex((s) => key(s.label) === key(file.label));
      const sheets = readSheets(file.sheets).length;
      const headers = (file.extractedHeaders || []).length;
      const note = (action, label, missing = []) => {
        files.push({ label, action, sheets, headers, missing });
        counts[action] += 1;
      };
      if (at === -1) {
        slots.push(slotFromTemplate(file, makeFileSlot(file.label, file.kind || 'aux')));
        note('add', file.label, readSheets(file.sheets).map((s) => s.name));
      } else if (!fileSheets(slots[at]).length) {
        slots[at] = slotFromTemplate(file, slots[at]);
        note('fill', slots[at].label, readSheets(file.sheets).map((s) => s.name));
      } else if (!(Array.isArray(slots[at].sheets) && slots[at].sheets.length)) {
        // saved before sheets existed: one list, no sheet settings → every needed sheet
        slots[at] = slotFromTemplate(file, slots[at]);
        note('update', slots[at].label, readSheets(file.sheets).map((s) => s.name));
      } else {
        const { sheets: next, missing } = withMissingSheets(slots[at], file);
        if (!missing.length) { note('keep', slots[at].label); continue; }
        slots[at] = { ...slots[at], ...sheetFields(next) };
        note('update', slots[at].label, missing);
      }
    }

    entry = { ...entry, fileSlots: slots };
    if (isNew) marketplaces.push(entry);
    else marketplaces[idx] = entry;
    plan.push({ name: isNew ? tm.name : entry.name, isNew, files });
  }

  return { config: { ...config, marketplaces }, plan, counts };
}
