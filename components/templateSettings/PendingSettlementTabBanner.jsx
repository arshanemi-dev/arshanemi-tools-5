'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { pendingSettlementPlan, withPendingSettlementTab } from '@/lib/profitLoss/pendingSettlementTab';
import { LOW_SETTLEMENT_TAB_TEXT, lowSettlementTabPlan, withLowSettlementTab } from '@/lib/profitLoss/lowSettlementTab';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { cancelAmountPlan, withCancelAmount } from '@/lib/profitLoss/cancelAmountFix';
import { lightCardsPlan, withLightCards } from '@/lib/profitLoss/lightCards';

// Template Settings › Header — one-time tab changes, each offered while
// there is something left to do:
//   - Pending Settlement (lib/profitLoss/pendingSettlementTab.js)
//   - Claim & Low Settlement (lib/profitLoss/lowSettlementTab.js)
//   - Title Cards: light background, black text (lib/profitLoss/lightCards.js)
// "Apply" only puts the change in the editor, as an unsaved change like any
// edit: Save New Version keeps it, the Version Page makes it Live.

const CHANGES = [
  { id: 'lightCards', planOf: lightCardsPlan, apply: withLightCards, text: 'The text of every Title Card becomes black. A coloured background becomes that colour at 45% (cards at 20% or 35% go up to 45%; cards already at 45% keep it). White cards keep their background.' },
  { id: 'pending', planOf: pendingSettlementPlan, apply: withPendingSettlementTab, text: 'Show only the orders not paid yet (no Transaction-Id) and not cancelled.' },
  { id: 'low', planOf: lowSettlementTabPlan, apply: withLowSettlementTab, text: LOW_SETTLEMENT_TAB_TEXT },
  { id: 'cancelAmount', planOf: cancelAmountPlan, apply: withCancelAmount, text: 'Cancel Amount from each marketplace’s own file: Flipkart — the Sale Amount (Rs.) of the lines whose Return Type is “Logistics Return”; Meesho — the Supplier Listed Price (Incl. GST + Commission) of the orders whose Reason for Credit Entry is “Cancelled” (a new hidden header “Supplier Listed Price” reads that column). Each replaces the column its Cancel Amount was mapped to.' },
];

function TabChange({ draft, change }) {
  const { addToast } = useToast();
  const plan = useMemo(() => change.planOf(draft.config), [change, draft.config]);
  if (!plan) return null;

  const apply = () => {
    const result = change.apply(draft.config, plan);
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    addToast(`${plan.done || `${plan.tab.name} tab changed`} — not saved yet: press Save New Version to keep it`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">{plan.title || `Tab change: ${plan.tab.name}`}</p>
        <p>{change.text}</p>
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

export default function PendingSettlementTabBanner({ draft }) {
  return CHANGES.map((change) => <TabChange key={change.id} draft={draft} change={change} />);
}
