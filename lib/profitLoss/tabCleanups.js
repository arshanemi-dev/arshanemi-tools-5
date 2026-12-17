import { finalHeaderName, linkOf } from './marketplaceHeaderLinks';
import { withHeadersRenamed } from './headerUsage';

// One-time changes asked for on 2026-12-17 (offered by an Apply banner in
// Template Settings › Header until applied — the banner removed since):
//
//  1. The marketplace Overview Tabs (Meesho, Flipkart, Myntra, Amazon — a tab
//     named as a marketplace) show only Our Headers: every marketplace's own
//     header ("Meesho_Status", "Flipkart_Order-Id"…) comes off their columns
//     (with its Total rule and Header colour). The headers themselves stay.
//  2. Site Settlement shows only lines that have a Site Id — an order line
//     (Orders-Order item ID, no Site Id) never: the tab's `requiredHeaderIds`
//     (resolveTemplate: a row blank on one of them is left out).

const norm = (s) => String(s ?? '').trim().toLowerCase();

// A marketplace's own header: linked under an Our Header, or named
// "<Marketplace>_…".
function isMarketplaceHeader(h, prefixes) {
  if (!h) return false;
  if (linkOf(h)) return true;
  const n = norm(h.name);
  return prefixes.some((p) => n.startsWith(p));
}

const without = (obj, gone) => (obj && typeof obj === 'object' && Object.keys(obj).some((k) => gone.has(k))
  ? Object.fromEntries(Object.entries(obj).filter(([k]) => !gone.has(k)))
  : obj);

// → null, or { tab: { name }, tabs: [{ id, name, ids }], steps }
export function marketplaceColumnsPlan(config) {
  const names = (config?.marketplaces || []).map((m) => String(m?.name ?? m?.marketplaceName ?? '').trim()).filter(Boolean);
  if (!names.length) return null;
  const prefixes = names.map((n) => `${norm(n)}_`);
  const byId = new Map((config.headers || []).map((h) => [h.id, h]));
  const tabs = [];
  for (const t of config.overviewTabs || []) {
    if (!names.some((n) => norm(n) === norm(t.name))) continue;
    const ids = (t.headerIds || []).filter((id) => isMarketplaceHeader(byId.get(id), prefixes));
    if (ids.length) tabs.push({ id: t.id, name: t.name, ids });
  }
  if (!tabs.length) return null;
  return {
    tab: { name: tabs.map((t) => t.name).join(', ') },
    tabs,
    steps: tabs.map((t) => `${t.name}: ${t.ids.length} marketplace headers off (${t.ids.slice(0, 3).map((id) => byId.get(id).name).join(', ')}${t.ids.length > 3 ? '…' : ''})`),
  };
}

export function withoutMarketplaceColumns(config, plan = marketplaceColumnsPlan(config)) {
  if (!plan) return config;
  const off = new Map(plan.tabs.map((t) => [t.id, new Set(t.ids)]));
  return {
    ...config,
    overviewTabs: config.overviewTabs.map((t) => {
      const gone = off.get(t.id);
      if (!gone) return t;
      return {
        ...t,
        headerIds: t.headerIds.filter((id) => !gone.has(id)),
        ...(t.totals ? { totals: without(t.totals, gone) } : {}),
        ...(t.headerColors ? { headerColors: without(t.headerColors, gone) } : {}),
        ...(Array.isArray(t.requiredHeaderIds) ? { requiredHeaderIds: t.requiredHeaderIds.filter((id) => !gone.has(id)) } : {}),
      };
    }),
  };
}

export const SITE_TAB_NAME = 'Site Settlement';
const SITE_ID_NAMES = ['Site Id', 'Deduction Id'];

// → null, or { tab, siteId, steps }
export function siteOnlyPlan(config) {
  const tab = (config?.overviewTabs || []).find((t) => norm(t.name) === norm(SITE_TAB_NAME));
  const siteId = (config?.headers || []).find((h) => !linkOf(h) && SITE_ID_NAMES.some((n) => norm(n) === norm(h.name)));
  if (!tab || !siteId || (tab.requiredHeaderIds || []).includes(siteId.id)) return null;
  return { tab, siteId, steps: [] };
}

export function withSiteOnly(config, plan = siteOnlyPlan(config)) {
  if (!plan) return config;
  return {
    ...config,
    overviewTabs: config.overviewTabs.map((t) => (t.id === plan.tab.id
      ? { ...t, requiredHeaderIds: [...(t.requiredHeaderIds || []), plan.siteId.id] }
      : t)),
  };
}

// 3. The Site headers get the names asked for on 2026-12-17 — each Our
//    Header and every marketplace's header under it ("Flipkart_Site Id" →
//    "Flipkart_Deduction Id"); every formula naming one follows
//    (withHeadersRenamed — the NEFT Amount card's [Site Amount]).
export const SITE_RENAMES = [
  { from: 'Site Id', to: 'Deduction Id' },
  { from: 'Site Type', to: 'NEFT Sheet/Id' },
  { from: 'Site Amount', to: 'NEFT Wise Settlement' },
];

// → null, or { tab: { name }, title, done, steps, renames: Map(id → name), problem }
export function siteRenamePlan(config) {
  const headers = config?.headers || [];
  const mpName = new Map((config?.marketplaces || []).map((m) => [m.id, String(m?.name ?? m?.marketplaceName ?? '').trim()]));
  const renames = new Map();
  const steps = [];
  let problem = '';
  for (const { from, to } of SITE_RENAMES) {
    const our = headers.find((h) => !linkOf(h) && norm(h.name) === norm(from));
    if (!our) continue;
    steps.push(`${from} → ${to}`);
    renames.set(our.id, to);
    for (const sub of headers.filter((h) => linkOf(h)?.headerId === our.id)) {
      const name = mpName.get(linkOf(sub).marketplaceId);
      if (name) renames.set(sub.id, finalHeaderName(name, to));
    }
  }
  if (!renames.size) return null;
  for (const [id, to] of renames) {
    const clash = headers.find((h) => h.id !== id && !renames.has(h.id) && norm(h.name) === norm(to));
    if (clash) { problem = `another header is already called “${clash.name}”`; break; }
  }
  return { tab: { name: 'Site headers' }, title: 'Rename: Site headers', done: 'Site headers renamed', steps, renames, problem };
}

export function withSiteRenamed(config, plan = siteRenamePlan(config)) {
  if (!plan || plan.problem) return config;
  let next = withHeadersRenamed(config, plan.renames);
  // The NEFT Amount card's own text still says the old name.
  next = { ...next, titleCards: (next.titleCards || []).map((c) => (typeof c.description === 'string' && c.description.includes('Site Amount')
    ? { ...c, description: c.description.replaceAll('Site Amount', 'NEFT Wise Settlement') }
    : c)) };
  return next;
}
