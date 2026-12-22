import { toISODate } from '@/data/platforms/canonical';

// The toolbar's "From Date" box (Upload Sheet & Cost tab, after Brand): when
// it is filled, an uploaded file's rows dated BEFORE it are not added — not
// shown, not saved, not charged. A row's date is its Order Date, else (a row
// with none) its Settlement Date; a row with neither is added, as there is
// nothing to judge it by. Only new uploads — rows already saved stay. Pure.
// `from` = 'YYYY-MM-DD' or '' (box empty: every row is added).
// → { rows, skipped } — `rows` is the same array when nothing is left out.
export function rowsFromDate(rows, from) {
  const start = toISODate(from);
  if (!start || !Array.isArray(rows)) return { rows, skipped: 0 };
  const kept = rows.filter((r) => {
    const day = toISODate(r?.orderDate) || toISODate(r?.settlementDate);
    return !day || day >= start;
  });
  return kept.length === rows.length ? { rows, skipped: 0 } : { rows: kept, skipped: rows.length - kept.length };
}
