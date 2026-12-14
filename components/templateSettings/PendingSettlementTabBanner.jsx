'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { pendingSettlementPlan, withPendingSettlementTab } from '@/lib/profitLoss/pendingSettlementTab';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Template Settings › Header — the Pending Settlement tab change
// (lib/profitLoss/pendingSettlementTab.js), offered while there is something
// left to do. "Apply" only puts it in the editor, as an unsaved change like
// any edit: Save New Version keeps it, the Version Page makes it Live.

export default function PendingSettlementTabBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => pendingSettlementPlan(draft.config), [draft.config]);
  if (!plan) return null;

  const apply = () => {
    const result = withPendingSettlementTab(draft.config, plan);
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    addToast(`${plan.tab.name} tab changed — not saved yet: press Save New Version to keep it`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">Tab change: {plan.tab.name}</p>
        <p>Show only the orders not paid yet (no Transaction-Id) and not cancelled.</p>
        {plan.steps.length > 0 && (
          <ul className="list-disc space-y-0.5 pl-5">
            {plan.steps.map((s) => <li key={s}>{s}</li>)}
          </ul>
        )}
        <p className="text-muted">Apply puts it in the editor only — nothing is saved. Press Save New Version to keep it, then switch it Live on the Version Page.</p>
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
