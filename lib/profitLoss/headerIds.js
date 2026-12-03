import { splitHeaderNote } from '@/lib/sheet/headerNote';
import { sheetReadInfo } from '@/lib/sheet/sheetSummary';
import { slotExtractedHeaders } from './marketplaceHeaders';

// Header Ids — every header of every Marketplace › File › Sheet in the All
// Marketplaces table (Template Settings) has its own short Header Id: the
// marketplace's code and a number — Meesho ms-1, ms-2, ms-3 …, Flipkart
// fl-1 …, Myntra myn-1 …, Amazon ama-1 … (any other marketplace: the first
// three letters of its name). Numbers go in table order (file › sheet ›
// header) and are given out once: an id is stored with its sheet —
// sheet.headerIds { [header name as the sheet has it]: id } (a file saved
// before sheets existed: slot.headerIds) — and never changes after that. A
// re-upload keeps the id of every header still there (keepHeaderIds); a new
// header gets the next free number. Only the sheets a file reads are
// numbered. The header's own name stays in its path, Marketplace › File ›
// Sheet › Header.
//
// withAllHeaderIds gives the ids: the Global Settings draft runs it after
// every edit (useGlobalTemplateDraft), so an upload, a new file or Add from
// Payment Templates numbers its headers by itself.
//
// A formula written inside the header cell ("Bank Settlement Value (Rs.)
// \n= SUM(J:R)") is shown as the header's note (lib/sheet/headerNote.js).

// Marketplace codes — only used to recognise a marketplace that is already
// there under another name ("Flipkart Store" is Flipkart) when adding the
// payment templates (paymentTemplates.js); never shown. The codes the app
// already reads in header names ("&MS Cancelled" —
// lib/profitLoss/marketplaceHeaderLinks.js codeFits); any other marketplace
// gets its name's first three letters.
const KNOWN_CODES = [['meesho', 'MS'], ['flipkart', 'FL'], ['myntra', 'MYN'], ['amazon', 'AMA']];

export const cleanCode = (code) => String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

export function defaultMarketplaceCode(name) {
  const n = String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  for (const [prefix, code] of KNOWN_CODES) if (n.startsWith(prefix)) return code;
  return cleanCode(n).slice(0, 3) || 'MP';
}

export const marketplaceCodeOf = (entry) => cleanCode(entry?.code) || defaultMarketplaceCode(entry?.name);

const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const norm = (h) => squash(h).toLowerCase();

const once = (list) => {
  const seen = new Set();
  return (list || []).filter((h) => {
    const k = norm(h);
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

// "ms-12" — a marketplace code, a dash, a number.
const SHORT_ID = /^([a-z0-9]+)-(\d+)$/;
export const isShortHeaderId = (id) => SHORT_ID.test(String(id ?? ''));
export const headerIdPrefix = (entry) => marketplaceCodeOf(entry).toLowerCase();

// `sheets` (as a file is about to save them) keeping each header's id from
// `prevSheets` (the file's sheets before this upload): the same sheet and
// header, or the same header when only one old sheet had it (a re-upload
// whose sheet got another name). Headers without one are left for
// withAllHeaderIds to number. Pure.
export function keepHeaderIds(sheets = [], prevSheets = []) {
  const bySheet = new Map();
  const byName = new Map();
  for (const s of prevSheets || []) {
    for (const [h, id] of Object.entries(s?.headerIds || {})) {
      if (!isShortHeaderId(id)) continue;
      bySheet.set(JSON.stringify([s.name ?? '', norm(h)]), id);
      byName.set(norm(h), byName.has(norm(h)) ? null : id);
    }
  }
  const used = new Set();
  return (sheets || []).map((s) => {
    const headerIds = {};
    for (const h of s?.headers || []) {
      const old = s.headerIds?.[h] || bySheet.get(JSON.stringify([s.name ?? '', norm(h)])) || byName.get(norm(h));
      if (isShortHeaderId(old) && !used.has(old)) {
        used.add(old);
        headerIds[h] = old;
      }
    }
    return { ...s, headerIds };
  });
}

// The header lists of a file that get ids: every sheet it reads (its index
// in slot.sheets), or — a file saved before sheets — its one list (-1).
function idLists(slot) {
  const sheets = Array.isArray(slot?.sheets) ? slot.sheets : [];
  if (sheets.length) {
    return sheets.map((s, i) => (s && s.include !== false ? { i, headers: once(s.headers), ids: s.headerIds || {} } : null)).filter(Boolean);
  }
  const legacy = once(slotExtractedHeaders(slot));
  return legacy.length ? [{ i: -1, headers: legacy, ids: slot?.headerIds || {} }] : [];
}

// Every read header of every marketplace with its short id: kept when it has
// one (the first header holding an id keeps it, a copy gets a new one),
// else the next number after the highest one its marketplace's code has
// used. The same config object back when nothing was missing. Pure.
export function withAllHeaderIds(config) {
  const marketplaces = config?.marketplaces || [];
  const high = new Map(); // code → highest number in use
  for (const m of marketplaces) {
    for (const slot of m.fileSlots || []) {
      for (const list of idLists(slot)) {
        for (const h of list.headers) {
          const hit = SHORT_ID.exec(String(list.ids[h] ?? ''));
          if (hit) high.set(hit[1], Math.max(high.get(hit[1]) || 0, Number(hit[2])));
        }
      }
    }
  }
  const claimed = new Set();
  let changed = false;
  const next = marketplaces.map((m) => {
    const prefix = headerIdPrefix(m);
    let mChanged = false;
    const fileSlots = (m.fileSlots || []).map((slot) => {
      let slotNext = slot;
      for (const list of idLists(slot)) {
        let ids = null;
        for (const h of list.headers) {
          const id = list.ids[h];
          if (isShortHeaderId(id) && !claimed.has(id)) { claimed.add(id); continue; }
          const n = (high.get(prefix) || 0) + 1;
          high.set(prefix, n);
          const fresh = `${prefix}-${n}`;
          claimed.add(fresh);
          ids = { ...(ids || list.ids), [h]: fresh };
        }
        if (!ids) continue;
        if (slotNext === slot) slotNext = { ...slot, ...(list.i >= 0 ? { sheets: [...slot.sheets] } : {}) };
        if (list.i >= 0) slotNext.sheets[list.i] = { ...slotNext.sheets[list.i], headerIds: ids };
        else slotNext.headerIds = ids;
      }
      if (slotNext !== slot) mChanged = true;
      return slotNext;
    });
    if (!mChanged) return m;
    changed = true;
    return { ...m, fileSlots };
  });
  return changed ? { ...config, marketplaces: next } : config;
}

// A file's read sheets → [{ name, headers, formulas, cells, headerIds }], each sheet's
// headers once (case-insensitive). A file saved before sheets existed: its
// one header list, sheet name unknown (null).
export function fileSheets(slot) {
  const sheets = (Array.isArray(slot?.sheets) ? slot.sheets : []).filter((s) => s && s.include !== false);
  if (sheets.length) {
    return sheets.map((s) => ({ name: s.name ?? null, headers: once(s.headers), formulas: s.formulas || {}, cells: s.cells || {}, headerIds: s.headerIds || {} }));
  }
  const legacy = once(slotExtractedHeaders(slot));
  return legacy.length ? [{ name: slot?.sheetNameHint || null, headers: legacy, formulas: {}, cells: {}, headerIds: slot?.headerIds || {} }] : [];
}

// Every marketplace (version `marketplaces` entries) → the table, grouped
// the way it's drawn: [{ id, name, files: [{ id, label, kind,
// sourceFileName, sheetCount, reading, headers: [{ key, hid, header,
// label, note, formula, cell, sheet, path:[mp, file, sheet, header] }] }] }].
// `hid` = the Header Id ("ms-12"; '' until withAllHeaderIds gives one); `header` = the column's full name as the sheet
// has it; `label` = without its in-cell formula; `note` = that formula;
// `formula` = the sheet's legend line for it; `cell` = its column letter.
export function headerIdTable(marketplaces = []) {
  return (marketplaces || []).map((m) => {
    const files = (m.fileSlots || []).map((slot) => {
      const sheets = fileSheets(slot);
      const fileLabel = squash(slot.label) || 'File';
      const headers = [];
      for (const sh of sheets) {
        for (const header of sh.headers) {
          const { label, note } = splitHeaderNote(header);
          headers.push({
            key: JSON.stringify([slot.id, sh.name ?? '', squash(header).toLowerCase()]),
            hid: isShortHeaderId(sh.headerIds?.[header]) ? sh.headerIds[header] : '',
            header,
            label,
            note,
            formula: squash(sh.formulas?.[header]),
            cell: sh.cells?.[header] || '',
            sheet: sh.name,
            path: [squash(m.name) || 'Marketplace', fileLabel, sh.name ?? '—', label],
          });
        }
      }
      return {
        id: slot.id,
        label: fileLabel,
        kind: slot.kind || 'aux',
        sourceFileName: slot.sourceFileName || '',
        sheetCount: sheets.length,
        // How each sheet of the file is read, skipped ones too (lib/sheet/sheetSummary.js).
        reading: (Array.isArray(slot.sheets) ? slot.sheets : []).filter(Boolean).map(sheetReadInfo),
        headers,
      };
    });
    return { id: m.id, name: m.name || 'Marketplace', files };
  });
}

// Does a table header row match a search? Id, path, formula and note all count.
export function headerMatches(h, q) {
  const s = String(q || '').trim().toLowerCase();
  if (!s) return true;
  return [h.hid, h.header, h.formula, h.note, ...h.path].some((t) => String(t || '').toLowerCase().includes(s));
}

// A file of the table → every header that has a formula (the sheet's
// formula row, or one written in the header), sheet by sheet in sheet
// order: [{ sheet, list: [header rows] }].
export function formulasBySheet(file) {
  const groups = [];
  for (const h of file?.headers || []) {
    if (!h.formula && !h.note) continue;
    let g = groups.find((x) => x.sheet === h.sheet);
    if (!g) {
      g = { sheet: h.sheet, list: [] };
      groups.push(g);
    }
    g.list.push(h);
  }
  return groups;
}

// The Header Id of one column of a file — `sheet` its sheet's name (null: a
// file saved before sheets), `name` the column as the sheet has it. '' when
// it has none yet.
export function headerIdOf(slot, sheet, name) {
  const sheets = Array.isArray(slot?.sheets) ? slot.sheets : [];
  const lists = sheets.length ? sheets.filter((s) => (s?.name ?? null) === (sheet ?? null)).map((s) => s.headerIds) : [slot?.headerIds];
  const k = norm(name);
  for (const ids of lists) {
    if (!ids) continue;
    if (isShortHeaderId(ids[name])) return ids[name];
    for (const [h, id] of Object.entries(ids)) if (norm(h) === k && isShortHeaderId(id)) return id;
  }
  return '';
}

// "Meesho › Payment File › Order Payments › Sub Order No"
export const headerPath = (h, sep = ' › ') => h.path.join(sep);
