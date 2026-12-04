import { sourceKey } from './rowSources';
import { withHeaderGroups } from './headerGroups';
import { headerInfoFormulas, linkOf, marketplaceDescriptions, withMarketplaceSources } from './marketplaceHeaderLinks';

// The effective config a marketplace's dashboard renders: the shared global
// Headers / Title Cards / Graphs / Tabs / Overview Tabs, plus this
// marketplace's own `marketplace` + `fileSlots`. Each global header's
// `mappedFrom` isn't stored on the header itself (the same header maps to a
// different sheet column per marketplace) — it's rebuilt here from the
// marketplace's fileSlots[].mappings before resolveTemplate (which stays
// marketplace-agnostic) ever sees it. `sheetHeaders` = every column this
// marketplace merges into the header (readHeaderFromRow tries each);
// slot/sheetHeader stay the last mapping, as before.
//
// Every saved global header always shows, mapped for this marketplace or
// not — switching Market Place changes where the data comes from, never
// what's shown; an unmapped header just renders blank. The one exception is
// its Show / Hide switch: every header comes back with `isHidden` — true for
// the ones switched to Hidden, false for the rest — and a hidden one is still
// worked out but never a column (tabColumns.js). `headerGroups` = the live
// templates' { groups, members, hiddenHeaderIds } (headerGroups.js; null =
// not set up: nothing hidden, no groups); with it every header also carries
// its `groupId` and the config its `headerGroups` (in order) — what My
// Details groups its list by. `marketplaceId` = the marketplace shown: a
// common header with a marketplace header for it ("Cancelled" ←
// "Meesho_Cancelled" — marketplaceHeaderLinks.js) takes its value from that
// header only (not another marketplace's) and shows its own Description in
// its ⓘ when it has one. `marketplaces` = every marketplace ({ id, name |
// marketplaceName, fileSlots | config.fileSlots } — the dashboard's
// `templates`; else globalConfig.marketplaces): the other marketplaces' rows
// are read their own way (otherMarketplaceReading). Pure — used by
// DashboardWorkspace and the node tests.
export function effectiveConfig(globalConfig, marketplaceConfig, headerGroups = null, marketplaceId = null, marketplaces = null) {
  if (!globalConfig || !marketplaceConfig) return {};
  const fileSlots = marketplaceConfig.fileSlots || [];
  const mappedFromByHeaderId = new Map();
  const sourcesByHeaderId = new Map(); // headerId → [{ src (null = any sheet), column, slot, sheet }]
  for (const slot of fileSlots) {
    for (const m of slot.mappings || []) {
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
  const { otherSources, routesFor } = otherMarketplaceReading(globalConfig, fileSlots, marketplaceId, marketplaces);
  const ownDescriptions = marketplaceDescriptions(globalConfig.headers, marketplaceId);
  // What each column's ⓘ shows as its formula (infoFormula / infoFormulaFrom).
  const infoFormulas = headerInfoFormulas(globalConfig.headers, marketplaceId);
  return withHeaderGroups({
    ...globalConfig,
    headers: withMarketplaceSources(globalConfig.headers || [], marketplaceId).map((h) => ({
      ...h,
      mappedFrom: mappedFromByHeaderId.get(h.id) || null,
      ...(otherSources.has(h.id) ? { otherSources: otherSources.get(h.id) } : {}),
      ...(routesFor.has(h.id) ? { fromHeadersFor: routesFor.get(h.id) } : {}),
      ...(ownDescriptions.has(h.id) ? { description: ownDescriptions.get(h.id) } : {}),
      ...(infoFormulas.has(h.id) ? { infoFormula: infoFormulas.get(h.id).formula, infoFormulaFrom: infoFormulas.get(h.id).from } : {}),
    })),
    marketplace: marketplaceConfig.marketplace || {},
    fileSlots,
  }, headerGroups);
}

// The dashboard shows every account's rows whichever Market Place is picked,
// so a row of ANOTHER marketplace is read the way ITS marketplace is mapped —
// before this every Flipkart row showed blank (SKU ID, Transaction-Id, every
// amount) while Meesho was picked, and the other way round. A row belongs to
// a marketplace when it came from one of its file slots (row.src / srcs), or
// — a row saved before rows recorded that — when its Account Name starts
// with the marketplace's name ("Flipkart_<Brand>"). The picked marketplace's
// own rows read exactly as before: none of this ever matches them.
//  - `otherSources` on a header: the other marketplaces' mappings of it
//    ({ src, column, slot, sheet, prefix }) — readHeaderFromRow step 2b.
//  - `fromHeadersFor` on a common header: for each other marketplace, the
//    headers its rows take the value from — its own marketplace header
//    ("Flipkart_SKU ID") first, then the unlinked ones — where `fromHeaders`
//    keeps the picked marketplace's (withMarketplaceSources).
// No marketplace picked (Template Settings' preview) → nothing.
function otherMarketplaceReading(globalConfig, fileSlots, marketplaceId, marketplaces = null) {
  const otherSources = new Map(); // header id → [{ src, column, slot, sheet, prefix }]
  const routesFor = new Map(); // common header id → [{ slots, prefix, ids }]
  if (!marketplaceId) return { otherSources, routesFor };
  const activeSlots = new Set(fileSlots.map((s) => s?.id).filter(Boolean));
  const routes = [];
  // The dashboard's live config has its marketplace list taken out
  // (useLiveTemplates — it is `templates` there), so it is passed in.
  for (const m of (Array.isArray(marketplaces) && marketplaces.length ? marketplaces : globalConfig.marketplaces) || []) {
    if (!m?.id || m.id === marketplaceId) continue;
    const slots = (m.fileSlots || m.config?.fileSlots || []).filter((s) => s?.id && !activeSlots.has(s.id));
    const name = String(m.name ?? m.marketplaceName ?? '').trim();
    const prefix = name ? `${name.toLowerCase()}_` : null;
    if (!slots.length && !prefix) continue;
    routes.push({ id: m.id, slots: slots.map((s) => s.id), prefix });
    for (const slot of slots) {
      for (const mp of slot.mappings || []) {
        if (!mp?.headerId || !mp.sheetHeader) continue;
        const entry = { src: mp.sheet ? sourceKey(slot.id, mp.sheet) : null, column: mp.sheetHeader, slot: slot.id, sheet: mp.sheet || null, prefix };
        otherSources.set(mp.headerId, [...(otherSources.get(mp.headerId) || []), entry]);
      }
    }
  }
  if (!routes.length) return { otherSources, routesFor };
  const headers = globalConfig.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  for (const h of headers) {
    if (!h?.fromHeaders?.length) continue;
    const rest = h.fromHeaders.filter((id) => linkOf(byId.get(id))?.headerId !== h.id);
    const list = [];
    for (const r of routes) {
      const own = h.fromHeaders.filter((id) => { const l = linkOf(byId.get(id)); return l?.headerId === h.id && l.marketplaceId === r.id; });
      if (own.length) list.push({ slots: r.slots, prefix: r.prefix, ids: [...own, ...rest] });
    }
    if (list.length) routesFor.set(h.id, list);
  }
  return { otherSources, routesFor };
}
