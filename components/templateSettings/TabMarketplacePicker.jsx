'use client';

import { marketplaceList } from '@/lib/profitLoss/tabMarketplace';

// A Tab's / Overview Tab's Marketplace (lib/profitLoss/tabMarketplace.js):
// "All marketplaces", or one — the tab then shows only the rows whose
// Account Name is "<Marketplace>_<Brand>". Shown only where the config
// knows its marketplaces (the global template).
export default function TabMarketplacePicker({ config, value = '', onChange }) {
  const list = marketplaceList(config).filter((m) => m.name);
  if (!list.length) return null;
  const known = !value || list.some((m) => m.id === value);
  return (
    <label className="inline-flex items-center gap-1.5 text-[12px] text-muted" title="Only this marketplace's accounts (Account Name “Marketplace_Brand”) — its cards, graphs, table and totals">
      Marketplace
      <select
        value={known ? value : ''}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-divider bg-background px-2 py-1.5 text-[12.5px] text-foreground focus:border-accent focus:outline-none"
      >
        <option value="">All marketplaces</option>
        {list.map((m) => <option key={m.id} value={m.id}>{m.name} only</option>)}
      </select>
    </label>
  );
}
