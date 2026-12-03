import { AGGREGATE_BUILTIN_NAMES } from '@/data/templateSchema';
import { isOurHeader } from './headerUsage';
import { linkOf } from './marketplaceHeaderLinks';

// What the formula builder (FormulaEditor, full page) lists above the
// formula, column by column — click one and it goes in at the cursor:
//   Our Headers               every common header, with its id
//   <Marketplace> headers     that marketplace's own sub headers, with their id
//   <Marketplace> sheet columns  every column of its files, with its Header Id
//                             ("ms-12") and File › Sheet; clicking one puts in
//                             the header that reads it (a formula names headers,
//                             not sheet columns) — one nothing reads can't be used
//   Built in                  Ads %, SKU Count…
// A marketplace's row lists only that marketplace; an Our Header's own row
// (`marketplaceId` null) the Our Headers. The header being edited is left out.
// `choices` = that marketplace's columns (lib/profitLoss/headerColumns.js
// columnChoices / columnIndex.choices([id])). Pure.
//
// → [{ key, title, items: [{ key, label, id, sub, insert, hint }] }] —
// `insert` null = can't be used (says why in `hint`).

export function formulaPickSections(config, { marketplaceId = null, marketplaceName = '', ownName = '', choices = [] } = {}) {
  const headers = config?.headers || [];
  const own = String(ownName || '').trim().toLowerCase();
  const notOwn = (h) => String(h.name || '').trim().toLowerCase() !== own;
  const byName = new Map(headers.map((h) => [String(h.name).trim().toLowerCase(), h]));
  const headerItem = (h) => ({ key: h.id, label: h.name, id: h.id, sub: h.type, insert: `[${h.name}]`, hint: `${h.name} — ${h.id}` });

  const sections = [{
    key: 'ours',
    title: 'Our Headers',
    items: headers.filter((h) => isOurHeader(h) && !linkOf(h) && notOwn(h)).map(headerItem),
  }];

  if (marketplaceId) {
    sections.push({
      key: 'subs',
      title: `${marketplaceName || 'Marketplace'} headers`,
      items: headers.filter((h) => linkOf(h)?.marketplaceId === marketplaceId && notOwn(h)).map(headerItem),
    });
    sections.push({
      key: 'columns',
      title: `${marketplaceName || 'Marketplace'} sheet columns`,
      items: choices.map((c) => {
        // The header that reads this column — this marketplace's own first.
        const readers = (c.mappedTo || []).map((n) => byName.get(String(n).trim().toLowerCase())).filter(Boolean);
        const reader = readers.find((h) => linkOf(h)?.marketplaceId === marketplaceId) || readers[0] || null;
        const where = c.path ? c.path.split(' › ').slice(1, -1).join(' › ') : c.column?.path || '';
        return {
          key: c.key,
          label: c.name || c.column?.name,
          id: c.hid || '',
          sub: reader ? `${where} → ${reader.name}` : where,
          insert: reader && notOwn(reader) ? `[${reader.name}]` : null,
          hint: reader
            ? `${c.path} — read by ${reader.name}; adds [${reader.name}]`
            : `${c.path} — no header reads this column yet: tick it in Reads from first`,
        };
      }),
    });
  }

  sections.push({
    key: 'builtin',
    title: 'Built in',
    items: AGGREGATE_BUILTIN_NAMES.map((n) => ({ key: n, label: n, id: '', sub: 'filled by the dashboard', insert: `[${n}]`, hint: n })),
  });
  return sections.filter((s) => s.items.length);
}

// Every header of the template, column by column — for what works across
// every marketplace (a Title Card's formula, a Graph's headers): Our Headers,
// then each marketplace's own headers (in the marketplaces' order), then any
// copied-in sheet headers, then the built-ins (`builtins`). `insertAs` 'ref'
// = an item puts "[Name]" in a formula; 'id' = it stands for the header's id
// (a Graph picks headers by id — the built-ins aren't headers, so leave them
// out there). The header named `ownName` is left out. Pure.
export function allHeaderSections(config, { ownName = '', builtins = true, insertAs = 'ref' } = {}) {
  const headers = config?.headers || [];
  const own = String(ownName || '').trim().toLowerCase();
  const keep = (h) => String(h.name || '').trim().toLowerCase() !== own;
  const item = (h) => ({ key: h.id, label: h.name, id: h.id, sub: h.type, insert: insertAs === 'id' ? h.id : `[${h.name}]`, hint: `${h.name} — ${h.id}` });
  const sections = [{ key: 'ours', title: 'Our Headers', items: headers.filter((h) => isOurHeader(h) && !linkOf(h) && keep(h)).map(item) }];
  for (const m of config?.marketplaces || []) {
    sections.push({ key: `mp:${m.id}`, title: `${m.name || 'Marketplace'} headers`, items: headers.filter((h) => linkOf(h)?.marketplaceId === m.id && keep(h)).map(item) });
  }
  sections.push({ key: 'sheet', title: 'Sheet headers (copied in)', items: headers.filter((h) => !isOurHeader(h) && !linkOf(h) && keep(h)).map(item) });
  if (builtins) {
    sections.push({ key: 'builtin', title: 'Built in', items: AGGREGATE_BUILTIN_NAMES.map((n) => ({ key: n, label: n, id: '', sub: 'filled by the dashboard', insert: `[${n}]`, hint: n })) });
  }
  return sections.filter((s) => s.items.length);
}

// A plain list of names as one section — a builder given no sections.
export const namesSection = (names = [], title = 'Headers') => [{
  key: 'names',
  title,
  items: names.map((n) => ({ key: n, label: n, id: '', sub: '', insert: `[${n}]`, hint: n })),
}];
