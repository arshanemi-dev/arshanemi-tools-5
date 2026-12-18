'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { pendingSettlementPlan, withPendingSettlementTab } from '@/lib/profitLoss/pendingSettlementTab';
import { LOW_SETTLEMENT_TAB_TEXT, lowSettlementTabPlan, withLowSettlementTab } from '@/lib/profitLoss/lowSettlementTab';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';
import { redGreenPlan, withRedGreen } from '@/lib/profitLoss/redGreenColors';
import { copyMeeshoTabPlan, withMeeshoTabCopied } from '@/lib/profitLoss/copyMeeshoTab';
import { totalMpFeesPlan, withTotalMpFees } from '@/lib/profitLoss/totalMpFees';
import { hideSubHeadersPlan, withSubHeadersHidden } from '@/lib/profitLoss/hideSubHeaders';
import { neftLinesPlan, withNeftLinesFixed } from '@/lib/profitLoss/neftLinesFix';

// Template Settings › Header — one-time tab changes, each offered while
// there is something left to do:
//   - Pending Settlement (lib/profitLoss/pendingSettlementTab.js)
//   - Claim & Low Settlement (lib/profitLoss/lowSettlementTab.js)
// "Apply" only puts the change in the editor, as an unsaved change like any
// edit: Save New Version keeps it, the Version Page makes it Live.

const CHANGES = [
  { id: 'pending', planOf: pendingSettlementPlan, apply: withPendingSettlementTab, text: 'Show only the orders not paid yet (no Transaction-Id) and not cancelled.' },
  { id: 'low', planOf: lowSettlementTabPlan, apply: withLowSettlementTab, text: LOW_SETTLEMENT_TAB_TEXT },
  { id: 'redGreen', planOf: redGreenPlan, apply: withRedGreen, text: 'Every red in the template becomes #ff6b6b and every green #16a34a — Title Cards and every tab’s column colours. Orange, yellow, blue and white stay as they are.' },
  { id: 'copyMeesho', planOf: copyMeeshoTabPlan, apply: withMeeshoTabCopied, text: 'The Flipkart, Myntra and Amazon tabs get everything the Meesho tab has — the same columns in the same order, Title Cards, column colours, Total row and hierarchy. Each keeps its own name, icon and marketplace, so it still shows only its own accounts.' },
  { id: 'totalMpFees', planOf: totalMpFeesPlan, apply: withTotalMpFees, text: '“MP Fees Order Wise” becomes “Total MP Fees” — the same formulas for every marketplace, on every tab it was on (same colours and Total row), and in every formula and Title Card. The old Total MP Fees (the sheet’s raw fee, which Flipkart’s formula reads) stays as “MP Fees (Sheet)”, hidden.' },
  { id: 'hideSubs', planOf: hideSubHeadersPlan, apply: withSubHeadersHidden, text: 'Every marketplace sub header (Meesho_…, Flipkart_…, Amazon_…, Myntra_…) is set to Hidden on the dashboard — its Our Header shows the value. Each one can still be switched back to Shown on its row.' },
  { id: 'neftLines', planOf: neftLinesPlan, apply: withNeftLinesFixed, text: 'Meesho’s Ads Cost lines now take the Transaction-Id paid on their Deduction Date. So they count in NEFT: Bank/NEFT Settlement adds NEFT Wise Deductions, the Ads lines get a Deduction Id (their Campaign ID) so the NEFT Wise Deductions tab shows them, and a card that took NEFT Wise Deductions off now adds them (they are already minus).' },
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
