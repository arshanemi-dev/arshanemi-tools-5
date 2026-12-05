import { normHeader } from '@/data/platforms/canonical';

// Which marketplace and which of its file slots an uploaded file is — so the
// dashboard needs no Market Place picked: the file says it. Every slot set
// up in Template Settings remembers its sample's sheets and their column
// headers (fileSlots[].sheets — { name, headers, include }); a file is the
// slot whose included sheets' headers it carries most of, the same-named
// sheet first. It is then read with that slot's own settings and mappings,
// and its rows are tagged with that marketplace (DashboardWorkspace).
//
// A file that matches no slot well enough (MIN_SCORE) is no slot's: it is
// turned down, never guessed. Two slots matching it as well (a marketplace
// with the same report set up twice — Myntra's "Seller_Order_Report" and
// "Order File") → the one with more mappings (it reads more of the file),
// then the one named most like the file, then the first. Pure.

export const MIN_SCORE = 0.6; // at least 60% of a slot's columns in the file
const TIE = 0.02;
const LINES = 15; // a header is within a sheet's first lines

// A file's sheets as read (worker: `fileSignature`) → what is matched:
// [{ name, key, rows, tokens }] — `rows`: each pair of neighbouring lines of
// its first ones, as a set of normalised cells (a header is ONE line, or two
// for a two-line header — Flipkart's "Sale Amount › Total (Rs.)"); `tokens`:
// every cell of those lines (a sheet set up column-wise).
export function fileSignature(sheets) {
  return (sheets || []).map((s) => {
    const lines = (s.lines || []).slice(0, LINES).map((line) => (line || []).map((cell) => normHeader(cell)).filter(Boolean));
    const rows = lines.map((line, i) => new Set([...line, ...(lines[i + 1] || [])]));
    return { name: String(s.name ?? ''), key: normHeader(s.name), rows, tokens: new Set(lines.flat()) };
  });
}

// A saved header as its sheet shows it: the last part of a two-line header
// ("Sale Amount › Total (Rs.)" → "Total (Rs.)" is on the second line).
const leafOf = (header) => {
  const text = String(header ?? '');
  const parts = text.split(' › ');
  return normHeader(parts[parts.length - 1]);
};

// How much of one saved sheet a file sheet holds: 0…1 — its headers found on
// one header line (or two neighbouring ones), never gathered from all over
// the sheet: a sheet that only LISTS the names down a column (a mapping
// notes file) isn't that report. A sheet set up column-wise (`orientation`)
// is matched against all its cells.
function overlap(saved, fileSheet) {
  const wanted = [...new Set((saved.headers || []).map(leafOf).filter(Boolean))];
  if (!wanted.length) return 0;
  const count = (set) => wanted.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0);
  const best = saved.orientation === 'column'
    ? count(fileSheet.tokens)
    : fileSheet.rows.reduce((m, set) => Math.max(m, count(set)), 0);
  return best / wanted.length;
}

// One slot against the file: the average, over its included sheets, of how
// much of each the file holds — its same-named sheet if it has one, else its
// best sheet (a little less: the name didn't agree). → 0…1.
export function slotScore(slot, signature) {
  const sheets = (slot?.sheets || []).filter((s) => s && s.include !== false && (s.headers || []).length);
  const saved = sheets.length ? sheets : (slot?.extractedHeaders?.length ? [{ name: '', headers: slot.extractedHeaders }] : []);
  if (!saved.length || !signature.length) return 0;
  let total = 0;
  for (const s of saved) {
    const named = signature.find((f) => f.key && f.key === normHeader(s.name));
    const best = signature.reduce((m, f) => Math.max(m, overlap(s, f)), 0);
    total += named ? Math.max(overlap(s, named), best * 0.95) : best * 0.95;
  }
  return total / saved.length;
}

// How alike two names are (shared letters-and-digits words) — a tie-breaker.
const words = (s) => new Set(String(s ?? '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !/^\d+$/.test(w)));
function nameLikeness(a, b) {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let n = 0;
  for (const w of x) if (y.has(w)) n += 1;
  return n / Math.max(x.size, y.size);
}

// → { template, slot, score } — the file's marketplace and slot — or null
// (no slot holds MIN_SCORE of it). `templates` = [{ id, marketplaceName,
// config: { fileSlots } }]; `fileName` breaks a tie.
export function pickFileTarget(signature, templates, fileName = '') {
  const found = [];
  (templates || []).forEach((template, ti) => {
    (template?.config?.fileSlots || []).forEach((slot, si) => {
      const score = slotScore(slot, signature);
      if (score >= MIN_SCORE) found.push({ template, slot, score, order: ti * 1000 + si });
    });
  });
  if (!found.length) return null;
  const top = Math.max(...found.map((f) => f.score));
  const close = found.filter((f) => top - f.score <= TIE);
  close.sort((a, b) => (b.slot.mappings?.length || 0) - (a.slot.mappings?.length || 0)
    || nameLikeness(fileName, b.slot.label) + nameLikeness(fileName, b.slot.sourceFileName) - nameLikeness(fileName, a.slot.label) - nameLikeness(fileName, a.slot.sourceFileName)
    || a.order - b.order);
  const { template, slot, score } = close[0];
  return { template, slot, score };
}
