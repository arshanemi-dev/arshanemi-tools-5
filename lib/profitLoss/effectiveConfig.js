import { RESERVED_HEADER_IDS } from '@/data/templateSchema';
import { sourceKey } from './rowSources';
import { withHeaderGroups } from './headerGroups';
import { isMyntraMarketplace, myntraTransactionReading } from './myntraRules';
import { withMyntraColumnNames } from './myntraColumns';
import { headerInfoFormulas, linkOf, marketplaceDescriptions, withMarketplaceSources } from './marketplaceHeaderLinks';

// The effective config of ONE marketplace: the shared global Headers / Title
// Cards / Graphs / Tabs / Overview Tabs, plus this marketplace's own
// `marketplace` + `fileSlots`. Each global header's `mappedFrom` isn't stored
// on the header itself (the same header maps to a different sheet column per
// marketplace) — it's rebuilt here from the marketplace's
// fileSlots[].mappings before resolveTemplate (which stays
// marketplace-agnostic) ever sees it. `sheetHeaders` = every column this
// marketplace merges into the header (readHeaderFromRow tries each);
// slot/sheetHeader stay the last mapping, as before.
//
// On the dashboard this is what an UPLOAD writes with — the picked Market
// Place's files and mappings (DashboardWorkspace `writeConfig`). Rows are READ
// with readingConfig (below), the same whichever marketplace is picked.
//
// Every saved global header always shows, mapped for this marketplace or
// not; an unmapped header just renders blank. The one exception is its Show /
// Hide switch: every header comes back with `isHidden` — true for the ones
// switched to Hidden, false for the rest — and a hidden one is still worked
// out but never a column (tabColumns.js). `headerGroups` = the live templates'
// { groups, members, hiddenHeaderIds } (headerGroups.js; null = not set up:
// nothing hidden, no groups); with it every header also carries its `groupId`
// and the config its `headerGroups` (in order) — what My Details groups its
// list by. `marketplaceId` = the marketplace: a common header with a
// marketplace header for it ("Cancelled" ← "Meesho_Cancelled" —
// marketplaceHeaderLinks.js) takes its value from that header (not another
// marketplace's) and shows its own Description in its ⓘ when it has one.
// Pure — used by DashboardWorkspace, Position Settings and the node tests.
export function effectiveConfig(globalConfig, marketplaceConfig, headerGroups = null, marketplaceId = null) {
  if (!globalConfig || !marketplaceConfig) return {};
  const fileSlots = marketplaceConfig.fileSlots || [];
  const mappedFromByHeaderId = new Map();
  // Myntra's renamed Payment columns: a mapping to one reads both.
  const mappingsOf = (slot) => (isMyntraMarketplace(marketplaceConfig.marketplace?.name) ? withMyntraColumnNames(slot.mappings) : slot.mappings || []);
  const sourcesByHeaderId = new Map(); // headerId → [{ src (null = any sheet), column, slot, sheet }]
  for (const slot of fileSlots) {
    for (const m of mappingsOf(slot)) {
      const prev = mappedFromByHeaderId.get(m.headerId)?.sheetHeaders || [];
      const sheetHeaders = prev.includes(m.sheetHeader) ? prev : [...prev, m.sheetHeader];
      mappedFromByHeaderId.set(m.headerId, { slot: slot.id, sheetHeader: m.sheetHeader, sheetHeaders });
      const src = m.sheet ? sourceKey(slot.id, m.sheet) : null;
      sourcesByHeaderId.set(m.headerId, [...(sourcesByHeaderId.get(m.headerId) || []), { src, column: m.sheetHeader, slot: slot.id, sheet: m.sheet || null }]);
    }
  }
  // A header mapped to a named sheet's column (Template Settings › Header:
  // File › Sheet › Header) also carries `sources`, in mapping order, for
  // readHeaderFromRow to read each from its own sheet (rowSources.js); when
  // EVERY mapping of it names a sheet it is `exact` — read from those
  // sheets only, never from a same-named column of another. A header with
  // only older "any sheet" mappings stays exactly as it was.
  for (const [headerId, sources] of sourcesByHeaderId) {
    if (!sources.some((s) => s.src)) continue;
    const mf = mappedFromByHeaderId.get(headerId);
    mappedFromByHeaderId.set(headerId, { ...mf, sources, ...(sources.every((s) => s.src) ? { exact: true } : {}) });
  }
  const ownDescriptions = marketplaceDescriptions(globalConfig.headers, marketplaceId);
  // What each column's ⓘ shows as its formula (infoFormula / infoFormulaFrom).
  const infoFormulas = headerInfoFormulas(globalConfig.headers, marketplaceId);
  return withHeaderGroups({
    ...globalConfig,
    headers: withMarketplaceSources(globalConfig.headers || [], marketplaceId).map((h) => ({
      ...h,
      mappedFrom: mappedFromByHeaderId.get(h.id) || null,
      ...(ownDescriptions.has(h.id) ? { description: ownDescriptions.get(h.id) } : {}),
      ...(infoFormulas.has(h.id) ? { infoFormula: infoFormulas.get(h.id).formula, infoFormulaFrom: infoFormulas.get(h.id).from } : {}),
    })),
    marketplace: marketplaceConfig.marketplace || {},
    fileSlots,
  }, headerGroups);
}

// The config the dashboard READS rows with — the same whichever Market Place
// is picked. Every header is common to every marketplace; the picked one
// only decides what an upload WRITES (effectiveConfig above). Reading, each
// row goes by its OWN marketplace:
//  - its marketplace: the one whose file slot it came from (row.src / srcs),
//    else — a row saved before rows recorded that — the one its Account Name
//    starts with ("Flipkart_<Brand>") — `routing`, shared by every header;
//  - a mapped header reads only that marketplace's mappings of it
//    (`marketplaceReading.byMarketplace[id]`: a sheet-named one from its own
//    sheet, an "any sheet" one by column name), and strictly — no column-name
//    guesses — when every one of them names a sheet: what `mappedFrom` did
//    for the picked marketplace alone, now for each row's own;
//  - a common header takes the row's value from that marketplace's own
//    header ("Flipkart_SKU ID"), then the unlinked ones
//    (`fromHeadersByMarketplace`).
// A row of no known marketplace reads every marketplace's columns by name.
// `config` = effectiveConfig(...) of the picked marketplace (its fileSlots,
// descriptions, groups and Show / Hide stay as they are); `globalConfig` =
// the headers as saved (each common header with EVERY marketplace header);
// `marketplaces` = [{ id, name | marketplaceName, fileSlots | config.fileSlots }]
// — the dashboard's `templates`. Pure.
export function readingConfig(config, globalConfig, marketplaces) {
  const list = (marketplaces || []).filter((m) => m?.id);
  if (!list.length || !Array.isArray(config?.headers)) return config;
  const routing = { slots: {}, prefixes: [] };
  const byHeader = new Map(); // header id → { [marketplace id]: { exact, sources } }
  const columnsOf = new Map(); // header id → every marketplace's columns of it
  for (const m of list) {
    const name = String(m.name ?? m.marketplaceName ?? m.config?.marketplace?.name ?? '').trim();
    if (name) routing.prefixes.push([`${name.toLowerCase()}_`, m.id]);
    for (const slot of m.fileSlots || m.config?.fileSlots || []) {
      if (!slot?.id) continue;
      routing.slots[slot.id] = m.id;
      for (const mp of isMyntraMarketplace(name) ? withMyntraColumnNames(slot.mappings) : slot.mappings || []) {
        if (!mp?.headerId || !mp.sheetHeader) continue;
        if (!byHeader.has(mp.headerId)) byHeader.set(mp.headerId, {});
        const per = byHeader.get(mp.headerId);
        if (!per[m.id]) per[m.id] = { exact: true, sources: [] };
        per[m.id].sources.push({ src: mp.sheet ? sourceKey(slot.id, mp.sheet) : null, column: mp.sheetHeader, slot: slot.id, sheet: mp.sheet || null });
        if (!mp.sheet) per[m.id].exact = false;
        const cols = columnsOf.get(mp.headerId) || [];
        if (!cols.includes(mp.sheetHeader)) columnsOf.set(mp.headerId, [...cols, mp.sheetHeader]);
      }
    }
  }
  routing.prefixes.sort((a, b) => b[0].length - a[0].length); // "meesho mall_" before "meesho_"
  // Each common header's marketplace headers, per marketplace, as saved.
  const saved = new Map((globalConfig?.headers || []).map((h) => [h.id, h]));
  const routes = new Map(); // common header id → { [marketplace id]: header ids }
  for (const h of saved.values()) {
    if (!h?.fromHeaders?.length) continue;
    const rest = h.fromHeaders.filter((id) => linkOf(saved.get(id))?.headerId !== h.id);
    const per = {};
    for (const id of h.fromHeaders) {
      const l = linkOf(saved.get(id));
      if (l?.headerId !== h.id || !l.marketplaceId) continue;
      (per[l.marketplaceId] ||= []).push(id);
    }
    const ids = Object.keys(per);
    if (ids.length) routes.set(h.id, Object.fromEntries(ids.map((mp) => [mp, [...per[mp], ...rest]])));
  }
  // Myntra's NEFT_Ref is the Transaction-Id (myntraRules.js Rule 3): the
  // merge and the save read the common header's own columns only.
  for (const m of list) {
    if (!isMyntraMarketplace(m.name ?? m.marketplaceName ?? m.config?.marketplace?.name)) continue;
    const id = RESERVED_HEADER_IDS.transactionId;
    const own = myntraTransactionReading(byHeader, { marketplaceId: m.id, fromHeaderIds: routes.get(id)?.[m.id] });
    if (!own) continue;
    byHeader.set(id, { ...byHeader.get(id), [m.id]: own });
    columnsOf.set(id, [...new Set([...(columnsOf.get(id) || []), ...own.sources.map((s) => s.column)])]);
  }
  return {
    ...config,
    // Each marketplace's name by id — what a tab set to a marketplace
    // filters by (tabMarketplace.js).
    marketplaceNames: Object.fromEntries(list.map((m) => [m.id, String(m.name ?? m.marketplaceName ?? m.config?.marketplace?.name ?? '').trim()])),
    headers: config.headers.map((h) => {
      const reading = byHeader.get(h.id);
      const route = routes.get(h.id);
      if (!reading && !route) return h;
      return {
        ...h,
        // Read through `marketplaceReading`; `sheetHeaders` (every
        // marketplace's columns) only tells the merge which columns are
        // amounts (mergeRows.js additiveColumnTest).
        ...(reading ? { mappedFrom: { sheetHeaders: columnsOf.get(h.id) || [] }, marketplaceReading: { routing, byMarketplace: reading } } : {}),
        // Every marketplace header in its saved order — the picked one isn't first.
        ...(route ? { fromHeaders: saved.get(h.id).fromHeaders, fromHeadersByMarketplace: route, marketplaceRouting: routing } : {}),
      };
    }),
  };
}
