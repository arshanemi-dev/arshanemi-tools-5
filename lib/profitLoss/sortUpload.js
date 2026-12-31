import { normHeader } from '@/data/platforms/canonical';
import { matchSlotHeaders } from '@/lib/sheet/matchSlotHeaders';
import { rowOverrideFor } from '@/lib/sheet/rowOverride';
import { ingestWorkbook } from './ingest';

// Many files at once, any type, on any upload button (asked for on
// 2026-12-31, every marketplace). Each button is one type of file (a file
// slot); 59 files picked on one button used to be refused but for that type.
// Now each file's own columns say which slot it is:
//   1. it must have every column the slot uses (matchSlotHeaders);
//   2. of the slots it fits, the one whose saved columns are most like the
//      file's (Myntra's two return reports fit each other's button);
//   3. as alike: the button that was clicked.
// The files are then put in order (orderUploads) and added in ONE go, so they
// are joined first and saved once. Runs in the calculation worker. Pure.

const savedHeaders = (slot) => {
  const sheets = (Array.isArray(slot?.sheets) ? slot.sheets : []).filter((s) => s && s.include !== false);
  const list = sheets.length ? sheets.flatMap((s) => s.headers || []) : slot?.extractedHeaders || [];
  return new Set(list.map((h) => normHeader(typeof h === 'string' ? h : h?.name)).filter(Boolean));
};
const headersOf = (wb) => new Set(Object.values(wb?.byTab || {}).flatMap((t) => t?.headerRow || []).map(normHeader).filter(Boolean));
// 0…1: the columns both have, of all the columns either has.
function likeness(slot, wb) {
  const saved = savedHeaders(slot);
  const have = headersOf(wb);
  if (!saved.size || !have.size) return 0;
  let both = 0;
  for (const h of have) if (saved.has(h)) both += 1;
  return both / (saved.size + have.size - both);
}

// `readAs(slot)` → the file read with that slot's header / value rows.
// → { slot, wb, score } or { slot: null, missing } (of the slot it is most like).
export async function chooseSlot(slots, clickedId, readAs) {
  const tried = [];
  for (const slot of slots || []) {
    const wb = await readAs(slot);
    if (!wb?.sheetNames?.length) continue;
    const { ok, missing } = matchSlotHeaders(slot, wb.byTab[wb.sheetNames[0]]?.headerRow || [], { wb });
    // A slot never set up fits any file: only when it was clicked.
    const known = savedHeaders(slot).size > 0;
    tried.push({ slot, wb, missing, score: likeness(slot, wb), fits: ok && (known || slot.id === clickedId), clicked: slot.id === clickedId });
  }
  if (!tried.length) return { slot: null, empty: true };
  const best = (list) => list.sort((a, b) => b.score - a.score || Number(b.clicked) - Number(a.clicked))[0];
  const fit = best(tried.filter((t) => t.fits));
  if (fit) return fit;
  const nearest = best(tried);
  return { slot: null, near: nearest.score > 0 ? nearest.slot : null, missing: nearest.missing, wb: nearest.wb };
}

const isCostSheet = (wb) => { const h = headersOf(wb); return h.has('sku') && h.has('productcost'); };
const nameOf = (slot) => slot?.label || slot?.name || 'file';

// Why a file fits no button, in plain words. `others` = the other
// marketplaces' [{ name, slots }].
async function whyNot(found, others, readAs) {
  if (isCostSheet(found.wb)) return 'This is a SKU Cost sheet — upload it with the SKU Cost button';
  for (const other of others || []) {
    const hit = await chooseSlot((other.slots || []).filter((s) => (s.mappings || []).length), null, readAs);
    if (hit.slot && hit.score >= 0.5) return `This is a ${other.name} file (${nameOf(hit.slot)}) — pick ${other.name} first, then upload it`;
  }
  const names = (found.missing || []).slice(0, 4).join(', ');
  const more = (found.missing || []).length > 4 ? ` and ${found.missing.length - 4} more` : '';
  return found.near ? `Not one of this marketplace’s files. Nearest: ${nameOf(found.near)}, but these columns are missing: ${names}${more}` : 'Not one of this marketplace’s files';
}

function noOrderNote(lines) {
  const column = Object.keys(lines[0] || {}).find((k) => normHeader(k) === normHeader('Settled_Amount'));
  const total = column ? lines.reduce((sum, l) => sum + (Number(String(l[column] ?? '').replace(/,/g, '')) || 0), 0) : 0;
  const amount = total ? `, ${total < 0 ? '−' : ''}₹${Math.abs(total).toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : '';
  return `Only lines with no order number (${lines.length} line${lines.length === 1 ? '' : 's'}${amount}). They belong to no order, so they are in no total`;
}

async function fingerprint(file) {
  try {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch { return null; } // no secure context — the merge drops repeated rows anyway
}

// One file → { ok, slotId, parts, lastDate, print } or { ok: false, why }.
// `file`, or `workbook` when it was read already (a PDF).
export async function sortUpload({ file = null, workbook = null, fileName = '', slots = [], clickedId = null, config = {}, tag = null, others = [] }) {
  const readings = new Map(); // the slots' header / value rows → the file read that way
  const readAs = async (slot) => {
    if (workbook) return workbook;
    const override = rowOverrideFor(slot);
    const key = JSON.stringify(override);
    if (!readings.has(key)) {
      const { parseAllTabs } = await import('@/lib/sheet/parseWorkbook');
      readings.set(key, await parseAllTabs(file, override));
    }
    return readings.get(key);
  };
  const found = await chooseSlot(slots, clickedId, readAs);
  if (found.empty) return { ok: false, empty: true, why: 'Empty file, or no table found in it' };
  if (!found.slot) return { ok: false, missing: found.missing, why: await whyNot(found, others, readAs) };
  const res = ingestWorkbook(found.wb, { slotDef: found.slot, config, tag, fileName });
  if (!res.ok) return { ok: false, missing: res.missing, why: `Missing columns: ${res.missing.join(', ')}` };
  // Lines, but not one with an order (a Myntra Payment file of NOD deductions
  // only): said with their amount, as they are in no total.
  const note = res.parts.some((p) => p.rows.length) ? null : noOrderNote(res.parts.flatMap((p) => found.wb.byTab[p.sheetName]?.rows || []));
  let lastDate = '';
  for (const part of res.parts) for (const r of part.rows) {
    if (r.orderDate > lastDate) lastDate = r.orderDate;
    if (r.settlementDate > lastDate) lastDate = r.settlementDate;
  }
  return { ...res, slotId: found.slot.id, note, lastDate, print: file ? await fingerprint(file) : null };
}

// The order the files are added in: order files first, then the others in
// their button order; one type's files oldest first (by the newest date in
// them, then by when the file was saved), so a newer copy of a row wins.
// `read` = [{ slotId, lastDate, modified, … }].
export function orderUploads(read, slots) {
  const isOrder = (s) => /order/i.test(nameOf(s)) && !/return/i.test(nameOf(s));
  const ranked = [...(slots || []).filter(isOrder), ...(slots || []).filter((s) => !isOrder(s))].map((s) => s.id);
  return read.map((r, i) => ({ r, i })).sort((a, b) => ranked.indexOf(a.r.slotId) - ranked.indexOf(b.r.slotId)
    || (a.r.lastDate || '').localeCompare(b.r.lastDate || '') || (a.r.modified || 0) - (b.r.modified || 0) || a.i - b.i).map((x) => x.r);
}
