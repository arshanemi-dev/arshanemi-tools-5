// What Template Settings' New tables (components/templateSettings/
// InlineTable.jsx) show for their column filters and sort. Pure.
//
//   groups  = [{ key, leadText, rows: [{ pinned?, texts: { [colKey]: text } }] }]
//   filters = { [colKey | LEAD]: { values: [text…] } | null } — a cell passes
//             when what it shows is one of the ticked values
//   sort    = { key, dir: 'asc' | 'desc' } | null
// → the groups on screen: each with its rows that pass every filter (a
// group with none left goes), sorted. A sort on LEAD orders the groups by
// `leadText`; on any other column it orders the rows in each group, and the
// groups by their first row. Natural order ("2" before "10"), blanks last
// either way. A `pinned` row (one being added) is never filtered out and
// stays on top, with its group.

export const LEAD = '__lead';
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const compareText = (a, b, sign) => (a === '' || b === '' ? (a === b ? 0 : a === '' ? 1 : -1) : sign * collator.compare(a, b));
export const cellTextOf = (row, key) => String(row?.texts?.[key] ?? '').trim();
export const leadTextOf = (group) => String(group?.leadText ?? '').trim();

export function visibleGroups(groups, filters = {}, sort = null) {
  const on = Object.entries(filters || {}).filter(([, f]) => Array.isArray(f?.values)).map(([k, f]) => [k, new Set(f.values)]);
  const passes = (g, row) => row.pinned || on.every(([k, keep]) => keep.has(k === LEAD ? leadTextOf(g) : cellTextOf(row, k)));
  let out = (groups || []).map((g) => ({ ...g, rows: g.rows.filter((r) => passes(g, r)) })).filter((g) => g.rows.length);
  if (!sort) return out;
  const sign = sort.dir === 'desc' ? -1 : 1;
  const text = (row) => cellTextOf(row, sort.key);
  if (sort.key !== LEAD) {
    out = out.map((g) => ({ ...g, rows: [...g.rows].sort((a, b) => (a.pinned || b.pinned ? (a.pinned ? -1 : 1) : compareText(text(a), text(b), sign))) }));
  }
  const pinned = (g) => g.rows.some((r) => r.pinned);
  const firstText = (g) => (sort.key === LEAD ? leadTextOf(g) : text(g.rows.find((r) => !r.pinned)));
  return [...out].sort((a, b) => (pinned(a) || pinned(b) ? (pinned(a) ? -1 : 1) : compareText(firstText(a), firstText(b), sign)));
}
