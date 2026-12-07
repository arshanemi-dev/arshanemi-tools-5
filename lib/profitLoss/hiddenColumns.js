// Columns hidden for now — the header bar's Columns dropdown
// (components/dashboard/ColumnsFilter.jsx). Not saved anywhere: kept for the
// open page only (DashboardWorkspace), so opening another page and coming
// back shows every column again. Only what is SHOWN changes — the rows, their
// totals and every formula stay as they are. Pure.

// A table's columns without the hidden ones. `pinned` = how many leading
// columns are never hidden — a normal table's first (sticky key) column. An
// Overview's hierarchy levels aren't in its column list at all. Same array
// back when nothing is hidden.
export function withoutHidden(defs, hiddenIds, pinned = 0) {
  if (!Array.isArray(defs) || !hiddenIds?.length) return defs;
  const hidden = new Set(hiddenIds);
  return defs.filter((d, i) => i < pinned || !hidden.has(d?.id));
}

// The columns the dropdown lists — every column the table shows but its
// pinned ones (`pinned` as above), each once, by id.
export function hideableColumns(defs, pinned = 0) {
  const seen = new Set();
  const out = [];
  for (const d of (Array.isArray(defs) ? defs : []).slice(pinned)) {
    if (!d?.id || seen.has(d.id)) continue;
    seen.add(d.id);
    out.push({ id: d.id, name: String(d.name ?? d.id) });
  }
  return out;
}
