'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { flipkartLostExchangePlan, withFlipkartLostExchangeFix } from '@/lib/profitLoss/flipkartLostExchangeFix';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Template Settings › Header — Flipkart's new Lost, Exchange and Net Order
// formulas (lib/profitLoss/flipkartLostExchangeFix.js), offered while there
// is something left to do. "Apply" only puts them in the editor, as an
// unsaved change like any edit: Save New Version keeps them, the Version
// Page makes them Live.

export default function FlipkartLostExchangeFixBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => flipkartLostExchangePlan(draft.config), [draft.config]);
  if (!plan) return null;

  const apply = () => {
    const result = withFlipkartLostExchangeFix(draft.config);
    if (result === draft.config) { addToast('Not applied — the Flipkart column headers could not be made', 'error'); return; }
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    addToast('Flipkart Lost and Exchange updated — not saved yet: press Save New Version to keep them');
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">Flipkart: Lost and Exchange always show 0</p>
        <p>
          The old formulas look for words Flipkart never writes. The new ones count REPLACEMENT_ITEM as an Exchange, and a paid claim whose
          product is not back as Lost. Net Order no longer takes Exchange off.
        </p>
        <ul className="space-y-0.5 pl-3">
          {plan.columns.map((c) => (
            <li key={c}>New header <span className="font-medium">Flipkart_{c}</span>, mapped to Settled Transaction Report › {c}</li>
          ))}
          {plan.fixes.map((x) => (
            <li key={x.header.id} className="break-all">
              <span className="font-medium">{x.header.name}</span>
              {x.from && x.from.trim() !== x.to ? <> — <code className="font-mono text-muted line-through">{x.from}</code></> : null}
              {' '}→ <code className="font-mono">{x.to}</code>
              {x.patch.format === 'int' && x.header.format !== 'int' ? ' (shown as a count, not ₹)' : null}
            </li>
          ))}
        </ul>
        <p className="text-muted">Apply puts them in the editor only — nothing is saved. Press Save New Version to keep them, then switch it Live on the Version Page.</p>
        {plan.problem && <p className="font-medium text-neg">Can&rsquo;t be done yet: {plan.problem}</p>}
      </div>
      <button
        type="button"
        onClick={apply}
        disabled={draft.saving || !!plan.problem}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-action px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-action-hover disabled:opacity-40"
      >
        <Check size={14} /> Apply
      </button>
    </div>
  );
}
