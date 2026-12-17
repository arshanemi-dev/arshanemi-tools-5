'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { pendingSettlementPlan, withPendingSettlementTab } from '@/lib/profitLoss/pendingSettlementTab';
import { LOW_SETTLEMENT_TAB_TEXT, lowSettlementTabPlan, withLowSettlementTab } from '@/lib/profitLoss/lowSettlementTab';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { neftLinesPlan, withNeftLinesFixed } from '@/lib/profitLoss/neftLinesFix';
import { marketplaceTabColorsPlan, withMarketplaceTabColors } from '@/lib/profitLoss/marketplaceTabColors';

// Template Settings › Header — one-time tab changes, each offered while
// there is something left to do:
//   - Pending Settlement (lib/profitLoss/pendingSettlementTab.js)
//   - Claim & Low Settlement (lib/profitLoss/lowSettlementTab.js)
// "Apply" only puts the change in the editor, as an unsaved change like any
// edit: Save New Version keeps it, the Version Page makes it Live.

const CHANGES = [
  { id: 'pending', planOf: pendingSettlementPlan, apply: withPendingSettlementTab, text: 'Show only the orders not paid yet (no Transaction-Id) and not cancelled.' },
  { id: 'low', planOf: lowSettlementTabPlan, apply: withLowSettlementTab, text: LOW_SETTLEMENT_TAB_TEXT },
  { id: 'neftLines', planOf: neftLinesPlan, apply: withNeftLinesFixed, text: 'Meesho’s Ads Cost lines now take the Transaction-Id paid on their Deduction Date. So they count in NEFT: Bank/NEFT Settlement adds NEFT Wise Deductions, the Ads lines get a Deduction Id (their Campaign ID) so the NEFT Wise Deductions tab shows them, and a card that took NEFT Wise Deductions off now adds them (they are already minus).' },
  { id: 'mpColors', planOf: marketplaceTabColorsPlan, apply: withMarketplaceTabColors, text: 'On the Meesho, Flipkart, Myntra and Amazon tabs: tax headers (Tax Ledger, TCS, TDS, GST) get a yellow background, MP fees headers red, shipping headers orange. Their rows get the same colour, lighter. Change any of them later in the tab’s Header colours.' },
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
