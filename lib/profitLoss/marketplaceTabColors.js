import { headerColorOf, withHeaderColor } from './headerColors';
import { marketplaceList } from './tabMarketplace';

// One-time Apply (asked for on 2026-12-17): on the marketplace Overview tabs
// (Meesho, Flipkart, Myntra, Amazon — set to a marketplace, or named like
// one) the columns get a background by kind — tax yellow, MP fees red,
// shipping orange (text white or dark, whichever reads: headerColors.js).
// A "P&L …" column is never one of them ("P&L Before Tax" is a P&L). Pure.
export const KIND_COLORS = { tax: '#facc15', fees: '#ff6b6b', shipping: '#f97316' };
const KIND_LABEL = { tax: 'Tax → yellow', fees: 'MP fees → red', shipping: 'Shipping → orange' };

export function colorKindOf(name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n || /^p&l\b/.test(n)) return null;
  if (/\bmp fees?\b|\bmarketplace fees?\b|\bcommission\b/.test(n)) return 'fees';
  if (/\bshipping\b/.test(n)) return 'shipping';
  if (/\b(tax|tcs|tds|gst)\b/.test(n)) return 'tax';
  return null;
}

function marketplaceTabs(config) {
  const ids = new Set(marketplaceList(config).map((m) => m.id));
  const names = new Set(marketplaceList(config).map((m) => m.name.toLowerCase()));
  return (config?.overviewTabs || []).filter((t) => ids.has(t.marketplaceId) || names.has(String(t.name || '').trim().toLowerCase()));
}

// Each marketplace tab's columns still to colour — [{ tab, changes: [{ id, name, kind }] }].
function pending(config) {
  const byId = new Map((config?.headers || []).map((h) => [h.id, h]));
  const out = [];
  for (const tab of marketplaceTabs(config)) {
    const changes = [];
    for (const id of tab.headerIds || []) {
      const kind = colorKindOf(byId.get(id)?.name);
      if (kind && headerColorOf(tab.headerColors, id)?.bgColor !== KIND_COLORS[kind]) changes.push({ id, name: byId.get(id).name, kind });
    }
    if (changes.length) out.push({ tab, changes });
  }
  return out;
}

export function marketplaceTabColorsPlan(config) {
  const todo = pending(config);
  if (!todo.length) return null;
  const all = todo.flatMap((t) => t.changes);
  const steps = Object.keys(KIND_COLORS)
    .map((kind) => [kind, [...new Set(all.filter((c) => c.kind === kind).map((c) => c.name))]])
    .filter(([, names]) => names.length)
    .map(([kind, names]) => `${KIND_LABEL[kind]}: ${names.join(', ')}`);
  return {
    tab: { name: todo.map((t) => t.tab.name).join(', ') },
    title: `Header colours: ${todo.map((t) => t.tab.name).join(', ')}`,
    done: 'Tax, MP fees and shipping headers coloured',
    steps,
  };
}

export function withMarketplaceTabColors(config) {
  const todo = new Map(pending(config).map((t) => [t.tab.id, t.changes]));
  if (!todo.size) return config;
  return {
    ...config,
    overviewTabs: config.overviewTabs.map((t) => {
      const changes = todo.get(t.id);
      if (!changes) return t;
      const headerColors = changes.reduce((acc, c) => withHeaderColor(acc, c.id, { bgColor: KIND_COLORS[c.kind], textColor: '' }), t.headerColors || {});
      return { ...t, headerColors };
    }),
  };
}
