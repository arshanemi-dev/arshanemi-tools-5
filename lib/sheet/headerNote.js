// Some marketplaces write a column's formula INTO its header cell, on a
// second line — Flipkart's settlement report has "Bank Settlement Value
// (Rs.) \n= SUM(J:R)" and "Input GST + TCS Credits (Rs.)\n[GST+TCS]" — or
// after an " = " on the same line ("Settlement Value (Rs.) = SUM(G:K)").
// The header keeps its full text everywhere a sheet is read (that is the
// column's real name); this only splits it for display: the plain `label`
// and the formula `note`. A two-line header ("Group › Header") is split part
// by part. A second line that is not a formula (doesn't start with = [ or ()
// is just part of the name: "Order\nDate" → "Order Date".

const looksLikeFormula = (s) => /^[=[(]/.test(s);
const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

function splitPart(part) {
  const s = String(part ?? '');
  const lines = s.split(/\r?\n/);
  if (lines.length > 1) {
    const first = squash(lines[0]);
    const rest = squash(lines.slice(1).join(' '));
    if (first && looksLikeFormula(rest)) return { label: first, note: rest };
    return { label: squash(s), note: '' };
  }
  const m = /^(.*\S)\s+(=\s*\S.*)$/.exec(s.trim());
  if (m) return { label: squash(m[1]), note: squash(m[2]) };
  return { label: squash(s), note: '' };
}

// → { label, note } — `note` '' when the header carries no formula.
export function splitHeaderNote(name) {
  const parts = String(name ?? '').split(' › ').map(splitPart);
  return {
    label: parts.map((p) => p.label).filter(Boolean).join(' › '),
    note: parts.map((p) => p.note).filter(Boolean).join('; '),
  };
}
