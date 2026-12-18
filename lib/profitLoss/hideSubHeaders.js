import { withHeadersHidden } from './headerGroups';
import { isMarketplaceHeader } from './headerUsage';

// One-time Apply (asked for on 2026-12-18): every marketplace header
// (Meesho_…, Flipkart_…, Amazon_…, Myntra_… — a sub header of an Our
// Header) is Hidden on the dashboard — its Our Header shows its value. A
// new one is made Hidden already (marketplaceHeaderLinks.js
// withMarketplaceHeaderAdded); this hides the ones switched to Shown. Each
// can still be switched back on its row. Pure.
const shownSubs = (config) => (config?.headers || []).filter((h) => isMarketplaceHeader(h) && !h.isHidden);

export function hideSubHeadersPlan(config) {
  const subs = shownSubs(config);
  if (!subs.length) return null;
  const names = subs.map((h) => h.name);
  return {
    tab: { name: 'Sub headers' },
    title: `Hide sub headers (${subs.length})`,
    done: 'Sub headers hidden',
    steps: [`Hidden on the dashboard: ${names.slice(0, 12).join(', ')}${names.length > 12 ? ` … and ${names.length - 12} more` : ''}`],
  };
}

export function withSubHeadersHidden(config) {
  const subs = shownSubs(config);
  return subs.length ? withHeadersHidden(config, subs.map((h) => h.id), true) : config;
}
