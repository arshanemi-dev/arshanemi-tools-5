'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { lowSettlementAmountPlan, withLowSettlementAmountFix } from '@/lib/profitLoss/lowSettlementAmountFix';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Template Settings › Header — the new Low Settlement Amount formulas
// (lib/profitLoss/lowSettlementAmountFix.js), offered while any marketplace's
// one still has another formula. "Apply" only puts them in the editor, as an
// unsaved change like any edit: Save New Version keeps them, the Version
// Page makes them Live.

export default function LowSettlementAmountFixBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => lowSettlementAmountPlan(draft.config), [draft.config]);
  if (!plan) return null;

  const apply = () => {
    const result = withLowSettlementAmountFix(draft.config, plan);
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    addToast('Low Settlement Amount formulas updated — not saved yet: press Save New Version to keep them');
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">Low Settlement Amount: Min Payout, else Final Product Cost</p>
        <p>
          The old formulas read <code className="font-mono">[Marketplace_Min Payout]</code>, which is always blank (Min Payout is kept on
          the &ldquo;Min Payout&rdquo; header), so Low Settlement Amount showed nothing. The new ones use Min Payout, and when the SKU has
          no Min Payout, its Final Product Cost:
        </p>
        <ul className="space-y-0.5 pl-3">
          {plan.fixes.map((x) => (
            <li key={x.header.id} className="break-all">
              <span className="font-medium">{x.header.name}</span>
              {x.from ? <> — <code className="font-mono text-muted line-through">{x.from}</code></> : null}
              {' '}→ <code className="font-mono">{x.to}</code>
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
