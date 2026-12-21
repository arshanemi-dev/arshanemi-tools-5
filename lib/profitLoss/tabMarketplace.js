import { accountInMarketplace } from './brands';
import { rowMarketplaceOf } from './resolveTemplate';

// A Tab's / Overview Tab's Marketplace (asked for on 2026-12-17): a tab set
// to a marketplace (`tab.marketplaceId`) shows only that marketplace's data —
// the rows whose Account Name is "<Marketplace>_<Brand>" (row.company, tagged
// on at upload). It is the first filter, before anything is worked out: the
// tab's Title Cards, Graphs, table and Total row all see only those rows.
// No marketplace ('' / missing) = every row, as before. A row with no
// Account Name goes by the file slot it came from (rowMarketplaceOf).
// The result's companyOptions still hold every account; the dashboard's
// Account Names filter lists the tab's own ones (accountsMarketplace).

// The marketplaces a config knows — [{ id, name }]: the global config's own
// list (Template Settings), else readingConfig's `marketplaceNames`
// (the dashboard).
export function marketplaceList(config) {
  if (Array.isArray(config?.marketplaces) && config.marketplaces.length) {
    return config.marketplaces.filter((m) => m?.id).map((m) => ({ id: m.id, name: String(m.name ?? m.marketplace?.name ?? '').trim() }));
  }
  return Object.entries(config?.marketplaceNames || {}).map(([id, name]) => ({ id, name: String(name || '').trim() }));
}

const tabOf = (config, tabId) => [...(config?.tabs || []), ...(config?.overviewTabs || [])].find((t) => t.id === tabId) || null;

// The marketplace a tab is set to — { id, name } — or null (every row).
export function tabMarketplace(config, tabId) {
  const id = tabOf(config, tabId)?.marketplaceId;
  if (!id) return null;
  const mp = marketplaceList(config).find((m) => m.id === id);
  return mp?.name ? mp : null;
}

// The marketplace whose accounts the Account Names filter lists on a tab: the
// one it is set to, else the one it is named just like. null = every account.
export function accountsMarketplace(config, tabId) {
  const set = tabMarketplace(config, tabId);
  if (set) return set;
  const name = String(tabOf(config, tabId)?.name ?? '').trim().toLowerCase();
  return (name && marketplaceList(config).find((m) => m.name.toLowerCase() === name)) || null;
}

// The Account Names picked ('all', a name or a list) as they count on a tab of
// `mp`: only its own ones — none of them its own = all of its accounts.
export function accountsOnTab(company, mp) {
  if (!mp || !company || company === 'all') return company;
  const own = [company].flat().filter((c) => accountInMarketplace(c, mp.name));
  return own.length ? own : 'all';
}

// The routing readingConfig puts on headers (prefixes + file slots), for a
// row with no Account Name.
function routingOf(config) {
  for (const h of config?.headers || []) {
    const r = h?.marketplaceReading?.routing || h?.marketplaceRouting;
    if (r) return r;
  }
  return null;
}

// Keeps only `mp`'s rows (see the top). `mp` null → `rows` as they are.
export function rowsOfMarketplace(rows, mp, config) {
  if (!mp?.name || !Array.isArray(rows)) return rows;
  const name = mp.name.toLowerCase();
  const routing = routingOf(config);
  return rows.filter((r) => {
    const account = String(r?.company ?? '').trim().toLowerCase();
    if (account) return account === name || account.startsWith(`${name}_`);
    return routing ? rowMarketplaceOf(r, routing) === mp.id : false;
  });
}

// ── the one-time Apply (Template Settings › Header banner) ────────────────
// Every Tab / Overview Tab named just like a marketplace (Meesho, Flipkart,
// Myntra, Amazon) and not set to one yet gets that marketplace.
const key = (s) => String(s ?? '').trim().toLowerCase();
function matches(config) {
  const byName = new Map(marketplaceList(config).filter((m) => m.name).map((m) => [key(m.name), m]));
  const out = [];
  for (const kind of ['tabs', 'overviewTabs']) {
    for (const t of config?.[kind] || []) {
      const mp = byName.get(key(t.name));
      if (mp && !t.marketplaceId) out.push({ kind, id: t.id, name: t.name, mp });
    }
  }
  return out;
}

export function marketplaceTabsPlan(config) {
  const found = matches(config);
  if (!found.length) return null;
  return {
    tab: { name: found.map((f) => f.name).join(', ') },
    title: 'Marketplace tabs: show only their own accounts',
    done: 'Marketplace tabs now show only their own accounts',
    steps: found.map((f) => `${f.name}: only rows whose Account Name starts with “${f.mp.name}_”`),
  };
}

export function withMarketplaceTabs(config) {
  const found = matches(config);
  if (!found.length) return config;
  const next = { ...config };
  for (const kind of ['tabs', 'overviewTabs']) {
    const mine = new Map(found.filter((f) => f.kind === kind).map((f) => [f.id, f.mp.id]));
    if (mine.size) next[kind] = (config[kind] || []).map((t) => (mine.has(t.id) ? { ...t, marketplaceId: mine.get(t.id) } : t));
  }
  return next;
}
