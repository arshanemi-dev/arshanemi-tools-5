import { marketplaceColumns, withAddedMappings } from './marketplaceHeaders';
import { headerIdOf } from './headerIds';
import { splitHeaderNote } from '@/lib/sheet/headerNote';
import { marketplaceConfigOf, withMarketplaceConfig } from './versionMarketplaces';

// The sheet columns a header reads its value from — its column mappings
// (fileSlots[].mappings) — as Template Settings › Header › New edits them in
// a row's "Reads from": every column of a marketplace's files, ticked or not.
// A pick is `${marketplaceId}::${column key}` (column key = file + sheet +
// column — marketplaceHeaders.js marketplaceColumns). A row of one
// marketplace (Meesho_Status) offers only that marketplace's columns; an Our
// Header's own row offers every marketplace's. All pure.

const norm = (s) => String(s ?? '').trim().toLowerCase();
export const pickKey = (marketplaceId, column) => `${marketplaceId}::${column.key}`;
// Does mapping `m` cover `column`? Same column, and its sheet — or any sheet
// (a mapping saved before sheets were named).
const covers = (m, column) => norm(m.sheetHeader) === norm(column.name) && (m.sheet == null || m.sheet === column.sheet);
const inScope = (config, marketplaceIds) => (config?.marketplaces || []).filter((m) => !marketplaceIds || marketplaceIds.includes(m.id));

// Every column of the marketplaces `marketplaceIds` (all when null) → [{ key,
// marketplaceId, marketplace, column, label, name, hid, path, mappedTo:
// [header names] }] — `name` the column's own name (without a formula
// written in its cell), `hid` its Header Id ("ms-12", '' until it has one),
// `path` "Meesho › Payment File › Order Payments › Sub Order No" (the All
// Marketplaces table shows both the same way), `mappedTo` = the headers it
// already feeds.
export function columnChoices(config, marketplaceIds = null) {
  const names = new Map((config?.headers || []).map((h) => [h.id, h.name]));
  return inScope(config, marketplaceIds).flatMap((mp) => {
    const slots = new Map((mp.fileSlots || []).map((s) => [s.id, s]));
    return marketplaceColumns(marketplaceConfigOf(mp)).map((column) => ({
      key: pickKey(mp.id, column),
      marketplaceId: mp.id,
      marketplace: mp.name,
      column,
      label: column.label,
      name: splitHeaderNote(column.name).label || column.name,
      hid: headerIdOf(slots.get(column.slotId), column.sheet, column.name),
      path: [mp.name || 'Marketplace', column.slotLabel, column.sheet ?? '—', splitHeaderNote(column.name).label || column.name].join(' › '),
      mappedTo: [...new Set((slots.get(column.slotId)?.mappings || []).filter((m) => covers(m, column)).map((m) => names.get(m.headerId)).filter(Boolean))],
    }));
  });
}

// The columns `headerId` reads in those marketplaces → their picks.
export function columnsOf(config, headerId, marketplaceIds = null) {
  return inScope(config, marketplaceIds).flatMap((mp) => {
    const slots = new Map((mp.fileSlots || []).map((s) => [s.id, s]));
    return marketplaceColumns(marketplaceConfigOf(mp))
      .filter((column) => (slots.get(column.slotId)?.mappings || []).some((m) => m.headerId === headerId && covers(m, column)))
      .map((column) => pickKey(mp.id, column));
  });
}

// `headerId` reads exactly the columns `picks` in the marketplaces
// `marketplaceIds` (all when null): a column ticked now is mapped (to its own
// file and sheet), one unticked is unmapped. An older "any sheet" mapping
// stays only while every column it covers is ticked — untick one and it is
// swapped for mappings of the ones still ticked. Other headers' mappings and
// other marketplaces are left as they are.
export function withHeaderColumns(config, headerId, picks, marketplaceIds = null) {
  const keep = new Set(picks);
  let next = config;
  for (const mp of inScope(config, marketplaceIds)) {
    const columns = marketplaceColumns(marketplaceConfigOf(mp));
    const ticked = (c) => keep.has(pickKey(mp.id, c));
    next = withMarketplaceConfig(next, mp.id, (mc) => {
      const fileSlots = (mc.fileSlots || []).map((slot) => ({
        ...slot,
        mappings: (slot.mappings || []).filter((m) => m.headerId !== headerId
          || columns.filter((c) => c.slotId === slot.id && covers(m, c)).every(ticked)),
      }));
      const kept = new Map(fileSlots.map((s) => [s.id, s.mappings]));
      const add = columns.filter((c) => ticked(c) && !(kept.get(c.slotId) || []).some((m) => m.headerId === headerId && covers(m, c)));
      return withAddedMappings({ ...mc, fileSlots }, headerId, add);
    });
  }
  return next;
}

// Everything above, worked out once for a config — for a table that shows
// every header's columns (Header › New has 1,000+ rows).
// → { choices(marketplaceIds) → choices, picksOf(headerId, marketplaceIds) → picks, byKey: Map(pick → choice) }
export function columnIndex(config) {
  const all = columnChoices(config);
  const byKey = new Map(all.map((c) => [c.key, c]));
  const byMp = new Map();
  for (const c of all) byMp.set(c.marketplaceId, [...(byMp.get(c.marketplaceId) || []), c]);
  const reads = new Map(); // header id → picks, every marketplace
  for (const mp of config?.marketplaces || []) {
    const columns = marketplaceColumns(marketplaceConfigOf(mp));
    for (const slot of mp.fileSlots || []) {
      for (const m of slot.mappings || []) {
        for (const c of columns) {
          if (c.slotId !== slot.id || !covers(m, c)) continue;
          const list = reads.get(m.headerId) || [];
          const key = pickKey(mp.id, c);
          if (!list.includes(key)) reads.set(m.headerId, [...list, key]);
        }
      }
    }
  }
  const order = new Map(all.map((c, i) => [c.key, i])); // sheet order, like everywhere else
  for (const [id, list] of reads) reads.set(id, [...list].sort((a, b) => order.get(a) - order.get(b)));
  const scoped = (list, ids) => (ids ? list.filter((k) => ids.includes(byKey.get(k)?.marketplaceId)) : list);
  return {
    byKey,
    choices: (ids = null) => (ids ? ids.flatMap((id) => byMp.get(id) || []) : all),
    picksOf: (headerId, ids = null) => scoped(reads.get(headerId) || [], ids),
  };
}
