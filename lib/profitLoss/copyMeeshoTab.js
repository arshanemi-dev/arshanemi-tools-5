import { linkOf } from './marketplaceHeaderLinks';
import { marketplaceList } from './tabMarketplace';

// One-time Apply (asked for on 2026-12-18): the Meesho Overview tab's set-up
// copied onto the Flipkart, Myntra and Amazon tabs — its columns (in
// order), hierarchy levels, "Rows must have", Title Cards, Graphs, cards per
// row, column colours and Total row rules: everything but each tab's own
// id, name, icon, place in the strip and Marketplace. A Meesho_ header on
// it becomes the other marketplace's own one (Flipkart_…) — or is left out
// when that marketplace has none. Pure.
export const SOURCE = 'Meesho';
export const TARGETS = ['Flipkart', 'Myntra', 'Amazon'];
const OWN_KEYS = ['id', 'name', 'icon', 'order', 'marketplaceId'];
const norm = (s) => String(s ?? '').trim().toLowerCase();
const tabNamed = (config, name) => (config?.overviewTabs || []).find((t) => norm(t.name) === norm(name)) || null;

// The source tab as `target` would have it.
function copyFor(config, source, target) {
  const mps = marketplaceList(config);
  const targetMp = mps.find((m) => m.id === target.marketplaceId) || mps.find((m) => norm(m.name) === norm(target.name)) || null;
  const headers = config.headers || [];
  const byId = new Map(headers.map((h) => [h.id, h]));
  // header id on the Meesho tab → the id the target uses (null = left out)
  const idFor = (id) => {
    const h = byId.get(id);
    const l = linkOf(h);
    if (!l) return id;
    if (targetMp && l.marketplaceId === targetMp.id) return id;
    const twin = targetMp ? headers.find((x) => linkOf(x)?.headerId === l.headerId && linkOf(x).marketplaceId === targetMp.id) : null;
    return twin ? twin.id : null;
  };
  const ids = (list) => (Array.isArray(list) ? [...new Set(list.map(idFor).filter(Boolean))] : list);
  const keyed = (obj) => (obj && typeof obj === 'object'
    // a header's key follows it (left out with it); any other key (the
    // hierarchy column's) stays as it is
    ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [byId.has(k) ? idFor(k) : k, v]).filter(([k]) => k != null))
    : obj);
  const out = {};
  for (const [k, v] of Object.entries(source)) {
    if (OWN_KEYS.includes(k)) continue;
    out[k] = JSON.parse(JSON.stringify(v ?? null));
  }
  for (const k of ['headerIds', 'hierarchyHeaderIds', 'requiredHeaderIds']) if (k in out) out[k] = ids(out[k]);
  if (out.fixedHeaderId) out.fixedHeaderId = idFor(out.fixedHeaderId) || out.hierarchyHeaderIds?.[0] || null;
  if (out.headerColors) out.headerColors = keyed(out.headerColors);
  if (out.totals) out.totals = keyed(out.totals);
  const kept = Object.fromEntries(OWN_KEYS.filter((k) => k in target).map((k) => [k, target[k]]));
  return { ...out, ...kept };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function todo(config) {
  const source = tabNamed(config, SOURCE);
  if (!source) return [];
  return TARGETS.map((name) => tabNamed(config, name)).filter(Boolean)
    .map((target) => ({ target, next: copyFor(config, source, target) }))
    .filter(({ target, next }) => !same(Object.fromEntries(Object.keys(next).sort().map((k) => [k, next[k]])), Object.fromEntries(Object.keys(target).sort().map((k) => [k, target[k]]))));
}

export function copyMeeshoTabPlan(config) {
  const list = todo(config);
  if (!list.length) return null;
  const source = tabNamed(config, SOURCE);
  return {
    tab: { name: list.map((t) => t.target.name).join(', ') },
    title: `Copy the ${SOURCE} tab to ${list.map((t) => t.target.name).join(', ')}`,
    done: `${list.map((t) => t.target.name).join(', ')} now set up like ${SOURCE}`,
    steps: [
      `${(source.headerIds || []).length} columns, ${(source.titleCardIds || []).length} Title Cards, ${Object.keys(source.headerColors || {}).length} column colours, ${Object.keys(source.totals || {}).length} Total row rules, the same hierarchy`,
      ...list.map(({ target, next }) => `${target.name}: ${(target.headerIds || []).length} → ${(next.headerIds || []).length} columns, ${(target.titleCardIds || []).length} → ${(next.titleCardIds || []).length} cards — keeps its own name, icon and marketplace`),
    ],
  };
}

export function withMeeshoTabCopied(config) {
  const list = todo(config);
  if (!list.length) return config;
  const nextOf = new Map(list.map(({ target, next }) => [target.id, next]));
  return { ...config, overviewTabs: config.overviewTabs.map((t) => nextOf.get(t.id) || t) };
}
