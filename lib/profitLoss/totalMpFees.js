import { withHeadersHidden } from './headerGroups';
import { withHeadersRenamed } from './headerUsage';
import { linkOf } from './marketplaceHeaderLinks';

// One-time Apply (asked for on 2026-12-18): "MP Fees Order Wise" becomes
// "Total MP Fees" — its formulas (each marketplace's), and everywhere it is
// used: every Tab / Overview Tab column with its colour and Total row, the
// Title Cards, other formulas. So MP Fees Order Wise is gone.
//
// The header called "Total MP Fees" before held the sheet's raw fee
// (Flipkart Orders › Marketplace Fee (Rs.) = SUM(V:AI)), and Flipkart's MP
// Fees formula reads it (Total MP Fees − shipping). It stays, renamed
// "MP Fees (Sheet)" and Hidden, so that formula still reads it.
// All renames at once (withHeadersRenamed — one pass, so the two names can
// swap): the Our Headers and every marketplace header under them. Pure.
export const OLD = 'MP Fees Order Wise';
export const NEW = 'Total MP Fees';
export const RAW = 'MP Fees (Sheet)';

const norm = (s) => String(s ?? '').trim().toLowerCase();
const ours = (config, name) => (config?.headers || []).find((h) => !linkOf(h) && norm(h.name) === norm(name)) || null;
const subsOf = (config, base) => (base ? (config.headers || []).filter((h) => linkOf(h)?.headerId === base.id) : []);
// "Flipkart_MP Fees Order Wise" → "Flipkart_Total MP Fees"
const renamed = (name, from, to) => (norm(name).endsWith(norm(from)) ? `${String(name).slice(0, String(name).length - from.length)}${to}` : null);

function renamesOf(config) {
  const old = ours(config, OLD);
  if (!old) return null;
  const raw = ours(config, NEW);
  if (ours(config, RAW)) return null; // already done (or a name in the way)
  const map = new Map([[old.id, NEW]]);
  for (const h of subsOf(config, old)) { const to = renamed(h.name, OLD, NEW); if (to) map.set(h.id, to); }
  const hide = [];
  if (raw) {
    map.set(raw.id, RAW);
    hide.push(raw.id);
    for (const h of subsOf(config, raw)) { const to = renamed(h.name, NEW, RAW); if (to) { map.set(h.id, to); hide.push(h.id); } }
  }
  return { old, raw, map, hide };
}

export function totalMpFeesPlan(config) {
  const r = renamesOf(config);
  if (!r) return null;
  const tabs = [...(config.tabs || []), ...(config.overviewTabs || [])].filter((t) => (t.headerIds || []).includes(r.old.id)).map((t) => t.name);
  return {
    tab: { name: NEW },
    title: `${OLD} → ${NEW}`,
    done: `${OLD} is now ${NEW}`,
    steps: [
      ...(r.raw ? [`The old “${NEW}” (the sheet’s raw fee) → “${RAW}”, hidden — Flipkart’s MP Fees formula keeps reading it`] : []),
      `“${OLD}” → “${NEW}”, with its formulas for every marketplace`,
      ...(tabs.length ? [`Tabs now showing ${NEW}: ${tabs.join(', ')} (same colours and Total row)`] : []),
      `Every formula and Title Card that read [${OLD}] reads [${NEW}]`,
    ],
  };
}

export function withTotalMpFees(config) {
  const r = renamesOf(config);
  if (!r) return config;
  const next = withHeadersRenamed(config, r.map);
  return r.hide.length ? withHeadersHidden(next, r.hide, true) : next;
}
