'use client';

import { useMemo } from 'react';
import { Check } from 'lucide-react';
import { useToast } from '@/components/admin/Toast';
import { validateGlobalConfig } from '@/data/templateSchema';
import { PENDING_ORDER_ID, PENDING_ORDER_ID_DESCRIPTION, pendingOrderIdPlan, withPendingOrderId } from '@/lib/profitLoss/pendingOrderId';
import { withMarketplaceHeaderLinks } from '@/lib/profitLoss/marketplaceHeaderLinks';

// Template Settings › Header — the new "Pending Order Id" header
// (lib/profitLoss/pendingOrderId.js), offered while the version open in the
// editor has none. "Apply" only puts it in the editor, as an unsaved change
// like any edit: Save New Version keeps it, the Version Page makes it Live.

export default function PendingOrderIdBanner({ draft }) {
  const { addToast } = useToast();
  const plan = useMemo(() => pendingOrderIdPlan(draft.config), [draft.config]);
  if (!plan) return null;

  const apply = () => {
    const result = withPendingOrderId(draft.config, plan);
    const check = validateGlobalConfig(withMarketplaceHeaderLinks(result));
    if (!check.ok) { addToast(`Not applied — ${check.errors[0]}`, 'error'); return; }
    draft.setConfig(result);
    addToast(`${PENDING_ORDER_ID} added — not saved yet: press Save New Version to keep it`);
  };

  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-3 rounded-lg border border-action/30 bg-action-soft px-3 py-2 text-[12px] text-foreground">
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-semibold">New header: {PENDING_ORDER_ID}</p>
        <p>
          <span className="font-medium">{PENDING_ORDER_ID}</span> (Text) — {PENDING_ORDER_ID_DESCRIPTION}
        </p>
        <ul className="space-y-0.5 pl-3">
          {plan.subs.map((s) => (
            <li key={s.marketplace.id} className="break-all">
              <span className="font-medium">{s.name}</span> → <code className="font-mono">{s.formula}</code>
            </li>
          ))}
        </ul>
        <p className="text-muted">
          Each one works only on its own marketplace&rsquo;s orders (Account Name). Cancelled = Status &ldquo;Cancelled&rdquo; on Meesho and
          Flipkart, &ldquo;F&rdquo; on Myntra — the same rule as Unsettled Order.
          {plan.skip.length > 0 && <> No {plan.skip.map((m) => m.name).join(', ')} one — left out on purpose.</>}
        </p>
        <p>
          {plan.tab
            ? <>Added to the <span className="font-medium">{plan.tab.name}</span> tab{plan.after ? <>, after <span className="font-medium">{plan.after.name}</span></> : ''}.</>
            : <>There is no Pending Settlement tab — add it to a tab yourself.</>}
        </p>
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
