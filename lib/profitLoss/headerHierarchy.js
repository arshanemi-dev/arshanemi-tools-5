import { sortItems } from './listSort';
import { linkOf, linkedHeadersOf, prefixSplitter } from './marketplaceHeaderLinks';

// Template Settings › Header › New — which headers are the Our Headers
// (each one a group of the table) and which marketplace headers sit under
// each. The table (HeaderMarketplaceTable.jsx) and its Excel download
// (lib/sheet/headerHierarchyWorkbook.js) both read it, so the two always
// list the same headers in the same order. Pure.

// The Our Headers, in the list sort `sort`: every header that isn't a
// marketplace's own one ("Meesho_Cancelled"), nor only ever mapped into
// another header (an old "&MS Cancelled" — listed under the header it
// feeds), nor named after a marketplace without being made one yet.
// `marketplaces` = the draft's marketplaces ([{ id, name }]).
export function ourHeaderBases(headers = [], marketplaces = [], sort) {
  const feedsAnother = new Set(headers.flatMap((h) => (h.fromHeaders || []).filter((id) => id !== h.id)));
  const split = prefixSplitter(marketplaces || []);
  return sortItems(
    headers.filter((h) => !linkOf(h) && (!feedsAnother.has(h.id) || h.fromHeaders?.length) && (h.fromHeaders?.length || !split(h.name))),
    sort,
  );
}

// Every Our Header with what sits under it → [{ base, subs: [{ marketplace,
// header }], extras: [header] }] — `subs` its marketplace headers that are
// made, in the marketplaces' order (`marketplaces` = [{ id, name }], oldest
// first); `extras` headers mapped into it that aren't linked to a
// marketplace yet.
export function headerHierarchy({ headers = [], marketplaces = [], draftMarketplaces = marketplaces, sort } = {}) {
  const byId = new Map(headers.map((h) => [h.id, h]));
  return ourHeaderBases(headers, draftMarketplaces, sort).map((base) => {
    const linked = linkedHeadersOf(headers, base.id);
    return {
      base,
      subs: marketplaces.filter((m) => linked.has(m.id)).map((m) => ({ marketplace: m, header: linked.get(m.id) })),
      extras: (base.fromHeaders || []).map((id) => byId.get(id)).filter((h) => h && h.id !== base.id && linkOf(h)?.headerId !== base.id),
    };
  });
}
