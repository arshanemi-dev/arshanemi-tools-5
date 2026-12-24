// Date-filter presets for the "Date ▾" popover. '1m' is the dashboard's
// default (see DEFAULT_RANGE in DashboardWorkspace.jsx) — the page opens on
// the last month, and Reset goes back to it; Download PDF/Excel always ignores it and exports
// every row regardless of preset.
export const DATE_PRESETS = [
  { id: '7d', label: '7 Days', days: 7 },
  { id: '1m', label: '1 Month', months: 1 },
  { id: '6m', label: '6 Months', months: 6 },
  { id: '1y', label: '1 Year', months: 12 },
  { id: 'custom', label: 'Custom', months: null },
];

const pad = (n) => String(n).padStart(2, '0');

// The viewer's own calendar day — NOT toISOString(), which is the UTC day:
// from midnight to 5:30 AM in India that's still yesterday, so "today"
// couldn't be picked and every preset stopped a day short.
function iso(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO() {
  return iso(new Date());
}

// `n` calendar months before `d`, same day of the month — clamped to that
// month's last day. (setMonth alone overflows: 31 March minus one month is
// "31 February", which JavaScript rolls forward to 3 March.)
function monthsBefore(d, n) {
  const first = new Date(d.getFullYear(), d.getMonth() - n, 1);
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  first.setDate(Math.min(d.getDate(), lastDay));
  return first;
}

// preset id → { from, to } (ISO date strings). 'custom' returns nulls — the
// caller supplies from/to itself.
export function rangeForPreset(id) {
  if (id === 'custom') return { from: null, to: null };
  const preset = DATE_PRESETS.find((p) => p.id === id) ?? DATE_PRESETS[0];
  const to = new Date();
  let from = new Date();
  if (preset.days) from.setDate(from.getDate() - preset.days);
  else from = monthsBefore(to, preset.months || 0);
  return { from: iso(from), to: iso(to) };
}

// Validate a custom range. Returns { ok, error }.
export function validateCustomRange(from, to, minFrom = null) {
  if (!from || !to) return { ok: false, error: 'Pick both a From and a To date' };
  if (minFrom && from < minFrom) return { ok: false, error: `From date can’t be before your Default From Date (${minFrom}) — set in Position Settings › Default Date` };
  if (from > to) return { ok: false, error: 'From date must be on or before To date' };
  if (to > todayISO()) return { ok: false, error: 'To date can’t be in the future' };
  return { ok: true, error: null };
}

// Position Settings › Default Date (asked for on 2026-12-24): each user's own
// "From Date" floor — saved per user (preferences.minFromDate, 'YYYY-MM-DD').
// The dashboard never shows a day before it: every tab, card, graph,
// export and saved report starts on it at the earliest, whatever the Date
// filter says. Pure.
export const isISODay = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

// `range` ({ from, to } — either may be null) with its From raised to
// `minFrom`; a To before it is raised too (the range is then just that day).
// The same object back when nothing changes (or there is no floor).
export function clampRangeToMin(range, minFrom) {
  if (!isISODay(minFrom) || !range) return range;
  const from = !range.from || range.from < minFrom ? minFrom : range.from;
  const to = range.to && range.to < minFrom ? minFrom : range.to;
  return from === range.from && to === range.to ? range : { ...range, from, to };
}
