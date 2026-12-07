'use client';

import { PackageX } from 'lucide-react';

// One line above the table: orders on screen whose SKU has no Product Cost
// (lib/profitLoss/missingCosts.js), per marketplace — their cost reads 0, so
// the P&L would look better than it is. Hover a marketplace for its SKUs.
// `info` = summarizeMissingCosts' result (null = every order has its cost →
// nothing shown).
const count = (n, one) => `${n.toLocaleString('en-IN')} ${one}${n === 1 ? '' : 's'}`;

export default function MissingCostNotice({ info }) {
  if (!info) return null;
  return (
    <div role="status" className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-lg bg-amber-500/10 px-3 py-1.5 text-[13px] text-amber-700 dark:text-amber-300">
      <PackageX size={14} className="shrink-0" />
      <span className="font-medium">No Product Cost:</span>
      {info.byMarketplace.map((m) => (
        <span
          key={m.name}
          title={`${m.name} SKUs with no Product Cost (orders):\n${m.topSkus.map(([sku, n]) => `${sku} (${n})`).join('\n')}${m.skus > m.topSkus.length ? `\n…and ${m.skus - m.topSkus.length} more` : ''}`}
        >
          {m.name} — {count(m.orders, 'order')} of {m.allOrders.toLocaleString('en-IN')} ({count(m.skus, 'SKU')})
        </span>
      ))}
      <span className="opacity-80">· their profit shows too high — type a Product Cost (or a Master SKU that has one)</span>
    </div>
  );
}
