import { headerMatches } from './headerIds';

// Template Settings › All Marketplaces — what its table shows: the
// marketplaces picked (the chips above it), each column's filter and sort
// (the funnel in each column head — like the other tables), and the search.
// `table` = headerIdTable(marketplaces) (lib/profitLoss/headerIds.js).
//
// The four columns, each filtering at its own level:
//   mp       Marketplace name — keeps those marketplaces; sorts them by name
//   file     File Name — keeps those files; sorts each marketplace's files
//   formula  the sheets a file reads — keeps files reading one of them and,
//            in them, only those sheets' headers; sorts files by their sheets
//   header   Header Id — keeps headers of those names (e.g. every "Order
//            Date"); sorts each file's headers by name
// A file left with no header to show (a header / sheet filter, the search)
// isn't shown, and a marketplace left with no file isn't either. Pure.

export const TABLE_COLUMNS = ['mp', 'file', 'formula', 'header'];
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const clean = (v) => String(v ?? '').trim();

export const mpText = (m) => clean(m?.name);
export const fileText = (f) => clean(f?.label);
export const headerText = (h) => clean(h?.label ?? h?.header);
const sheetText = (name) => clean(name) || '—';
// The sheets a file reads (its Formula column), in sheet order.
export const fileSheets = (f) => {
  const read = (f?.reading || []).filter((r) => r.include).map((r) => sheetText(r.name));
  return read.length ? read : [...new Set((f?.headers || []).map((h) => sheetText(h.sheet)))];
};

const valuesOf = (f) => (Array.isArray(f?.values) ? new Set(f.values) : null);

// → [{ ...marketplace, files: [{ ...file, matched: [headers shown] }] }]
export function marketplaceTableView(table, { mpIds = null, filters = {}, sort = null, search = '' } = {}) {
  const s = clean(search).toLowerCase();
  const byMp = valuesOf(filters.mp);
  const byFile = valuesOf(filters.file);
  const bySheet = valuesOf(filters.formula);
  const byHeader = valuesOf(filters.header);
  const dir = sort?.dir === 'desc' ? -1 : 1;
  const order = (list, textOf) => [...list].sort((a, b) => dir * collator.compare(textOf(a), textOf(b)));
  const fileNarrowed = !!(byFile || bySheet || byHeader);

  let out = (table || [])
    .filter((m) => (!mpIds || mpIds.has(m.id)) && (!byMp || byMp.has(mpText(m))))
    .map((m) => {
      const mpHit = !s || mpText(m).toLowerCase().includes(s);
      let files = (m.files || [])
        .filter((f) => !byFile || byFile.has(fileText(f)))
        .filter((f) => !bySheet || fileSheets(f).some((n) => bySheet.has(n)))
        .map((f) => {
          const fileHit = mpHit || [f.label, f.sourceFileName].some((t) => clean(t).toLowerCase().includes(s));
          let matched = f.headers || [];
          if (bySheet) matched = matched.filter((h) => bySheet.has(sheetText(h.sheet)));
          if (byHeader) matched = matched.filter((h) => byHeader.has(headerText(h)));
          if (s && !fileHit) matched = matched.filter((h) => headerMatches(h, s));
          if (sort?.key === 'header') matched = order(matched, headerText);
          const narrowed = !!(byHeader || bySheet || (s && !fileHit));
          return { ...f, matched, hidden: narrowed && !matched.length };
        })
        .filter((f) => !f.hidden);
      if (sort?.key === 'file') files = order(files, fileText);
      if (sort?.key === 'formula') files = order(files, (f) => fileSheets(f).join(', '));
      const hidden = (fileNarrowed && !files.length) || (!!s && !mpHit && !files.length);
      return { ...m, files, hidden };
    })
    .filter((m) => !m.hidden);
  if (sort?.key === 'mp') out = order(out, mpText);
  return out;
}

// Each column's values for its funnel menu — [{ text, count }], over the
// marketplaces picked (`mpIds`): marketplaces, files (count = how many
// marketplaces have one by that name), sheets read (count = files reading
// it), header names (count = how many sheets have one).
export function marketplaceTableOptions(table, key, { mpIds = null } = {}) {
  const mps = (table || []).filter((m) => !mpIds || mpIds.has(m.id));
  const files = mps.flatMap((m) => m.files || []);
  const texts = key === 'mp' ? mps.map(mpText)
    : key === 'file' ? files.map(fileText)
      : key === 'formula' ? files.flatMap(fileSheets)
        : files.flatMap((f) => (f.headers || []).map(headerText));
  const counts = new Map();
  for (const t of texts) counts.set(t, (counts.get(t) || 0) + 1);
  return [...counts].map(([text, count]) => ({ text, count })).sort((a, b) => collator.compare(a.text, b.text));
}
